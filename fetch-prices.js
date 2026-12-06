// fetch-prices.js
// Runs once a day on GitHub Actions (see .github/workflows/fetch-prices.yml).
// Reads each official price page, checks the numbers look sane, and writes prices.json.
// If a source fails, the last good price is kept and marked stale, so the app never shows a blank.
// Node 20+, no packages needed.

const fs = require('fs');
const { execFileSync } = require('child_process');
const FILE = 'prices.json';
// A normal browser identity: some bank sites drop requests from unknown clients.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const GRAMS_PER_OZ = 31.1034768;

// Where each price comes from. The app shows these links so every number can be checked by hand.
const URL = {
  pg: 'https://publicgold.com.my/',
  maybank: 'https://www.maybank2u.com.my/maybank2u/malaysia/en/personal/rates/gold_and_silver.page',
  luno: 'https://api.luno.com/api/1/tickers',
  fimm: 'https://www.fimm.com.my/report/dailyprice.php',
  spot: 'https://api.gold-api.com/price/XAU',
  fx: 'https://open.er-api.com/v6/latest/USD'
};

// ---------- helpers ----------

// Download a page as text, giving up after 30 seconds.
async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': 'text/html,application/json;q=0.9,*/*;q=0.8', 'Accept-Language': 'en-MY,en;q=0.9' }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// Turn HTML into plain text with single spaces, so prices can be found with simple patterns.
function textOf(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
}

// All numbers (like 554, 1,234.50) in a piece of text, as numbers.
const numbers = s => (s.match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g) || []).map(n => +n.replace(/,/g, ''));

// The text right after a label, to look for that label's prices. Throws if the label is missing.
function after(text, label, len = 300) {
  const i = text.search(label);
  if (i < 0) { console.log(`  [debug] "${label}" missing. Page text (${text.length} chars) starts: ${text.slice(0, 400)}`); throw new Error(`"${label}" not found on the page`); }
  return text.slice(i, i + len);
}

// "04 Dec 2026 05:00 PM" (Malaysia time, as Maybank writes it) -> ISO time, or null if it can't be read.
function myt(s) {
  const m = s.match(/(\d{1,2}) ([A-Za-z]{3}) (\d{4}) (\d{1,2}):(\d{2})(?::\d{2})? ?([AP]M)?/i);
  if (!m) return null;
  const mon = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[2].toLowerCase()) / 3;
  let h = +m[4]; if (m[6]) h = h % 12 + (/p/i.test(m[6]) ? 12 : 0);
  const d = new Date(Date.UTC(+m[3], mon, +m[1], h - 8, +m[5]));
  return isNaN(d) || mon < 0 ? null : d.toISOString();
}

// Stop bad data reaching the app: a price must be a number in the range we expect.
function check(v, lo, hi, what) {
  if (!(typeof v === 'number' && v >= lo && v <= hi)) throw new Error(`${what} looks wrong: ${v}`);
  return v;
}

// ---------- one function per source; each returns { key: price, ... } ----------

// Public Gold homepage: "PG Jewel" table (999 sell, buy), "Non-PG Gold Buyback" table, and the 100 gram silver bar.
// Page text looks like: "Purity PG Sell (RM / g) PG Buy (RM / g) 999 554 504 916 527 458".
async function publicGold() {
  const t = textOf(await get(URL.pg));
  const now = new Date().toISOString();
  const N = '([\\d,]+(?:\\.\\d+)?)';
  const jewel = t.match(new RegExp(`PG Sell \\(RM ?/ ?g\\) PG Buy \\(RM ?/ ?g\\) 999 ${N} ${N}`, 'i'));
  if (!jewel) throw new Error('PG Jewel 999 row not found');
  const sell = check(+jewel[1].replace(/,/g, ''), 200, 2000, 'PG 999 sell');
  const buy = check(+jewel[2].replace(/,/g, ''), 200, sell, 'PG 999 buy');
  const out = { gold: { v: buy, sell, u: 'gram', lbl: 'Public Gold 999 buyback', src: 'publicgold.com.my', url: URL.pg, t: now } };
  // Non-PG gold buyback: the first price after "999" in that table.
  try {
    const m = after(t, /Non-PG Gold Buyback/i, 300).match(new RegExp(`999 ${N}`));
    out.goldNonPg = { v: check(+m[1].replace(/,/g, ''), 200, buy, 'non-PG 999 buy'), u: 'gram', lbl: 'Public Gold buyback for 999 from other dealers', src: 'publicgold.com.my', url: URL.pg, t: now };
  } catch (e) { console.log('PG non-PG:', e.message); }
  // Silver: in the "SILVER BAR" table, the "100 gram" row has sell then buy for the whole bar.
  try {
    const m = after(t, /SILVER BAR/i, 3000).match(new RegExp(`100 gram ${N} ${N}`, 'i'));
    const bs = check(+m[1].replace(/,/g, ''), 100, 5000, 'silver 100g sell'), bb = check(+m[2].replace(/,/g, ''), 100, bs, 'silver 100g buy');
    out.silver = { v: bb / 100, sell: bs / 100, u: 'gram', lbl: 'Public Gold silver buyback (100g bar)', src: 'publicgold.com.my', url: URL.pg, t: now };
  } catch (e) { console.log('PG silver:', e.message); }
  return out;
}

// Maybank rates page. Text looks like:
//   "(MSIA) Date Selling (RM/g) Buying (RM/g) 04 Dec 2026 6.10 5.63 Effective on 04 Dec 2026 05:00 PM"
//   "(MIGA-i) ... For below 100 grams 527.91 497.09 Effective on 04 Dec 2026 09:00:41"
// Prices always have two decimals, which keeps dates and "100 grams" out of the match.
async function maybank() {
  const t = textOf(await get(URL.maybank));
  const row = (label, len = 400) => {
    const part = after(t, label, len), m = part.match(/(\d+\.\d{2}) (\d+\.\d{2})/);
    if (!m) throw new Error(`${label} prices not found`);
    const eff = part.match(/Effective on (\d{1,2} [A-Za-z]{3} \d{4} \d{1,2}:\d{2}(?::\d{2})?(?: ?[AP]M)?)/i);
    return { sell: +m[1], buy: +m[2], asOf: eff ? myt(eff[1]) : null };
  };
  const g = row(/below 100 grams/i, 200), s = row(/\(MSIA\)/);
  check(g.buy, 200, g.sell, 'MIGA-i buy'); check(s.buy, 1, s.sell, 'MSIA buy');
  const now = new Date().toISOString();
  return {
    mbGold:   { v: g.buy, sell: g.sell, u: 'gram', lbl: 'Maybank MIGA-i buying price', src: 'maybank2u.com.my', url: URL.maybank, t: g.asOf || now },
    mbSilver: { v: s.buy, sell: s.sell, u: 'gram', lbl: 'Maybank MSIA buying price', src: 'maybank2u.com.my', url: URL.maybank, t: s.asOf || now }
  };
}

// Luno public tickers (no login). bid = what Luno buyers pay you now, ask = what you pay.
async function luno() {
  const { tickers } = JSON.parse(await get(URL.luno));
  const out = {};
  for (const [pair, coin] of [['XBTMYR', 'XBT'], ['ETHMYR', 'ETH'], ['SOLMYR', 'SOL'], ['XRPMYR', 'XRP']]) {
    const x = tickers.find(k => k.pair === pair);
    if (!x) { console.log('Luno: no', pair); continue; }
    out[coin] = { v: check(+x.bid, 0.0001, 1e8, pair + ' bid'), sell: +x.ask, lbl: `Luno ${coin === 'XBT' ? 'BTC' : coin} bid`, src: 'Luno', url: 'https://www.luno.com/en/price/' + (coin === 'XBT' ? 'BTC' : coin), t: new Date(x.timestamp).toISOString() };
  }
  if (!Object.keys(out).length) throw new Error('no MYR pairs in the response');
  return out;
}

// FIMM daily fund prices. The page is really a PDF, so it is turned into text with pdftotext
// (from poppler-utils, installed by the workflow). The fund is listed as "AHAM ENHANCED DEPOSIT 1.2474";
// it is the fund behind Versa Cash.
async function fimm() {
  const res = await fetch(URL.fimm, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const t = buf.slice(0, 4).toString() === '%PDF'
    ? execFileSync('pdftotext', ['-layout', '-', '-'], { input: buf }).toString().replace(/\s+/g, ' ')
    : textOf(buf.toString());
  const n = numbers(after(t, /AHAM Enhanced Deposit/i, 120)).filter(x => x > 0.5 && x < 5);
  return { versa: { v: check(n[0], 0.5, 5, 'AHAM Enhanced Deposit Fund price'), dp: 4, u: 'unit', lbl: 'AHAM Enhanced Deposit Fund price (Versa Cash)', src: 'FIMM daily prices', url: URL.fimm, t: new Date().toISOString() } };
}

// World spot gold in ringgit per gram. Not used for value; shown for comparison only.
async function spot() {
  const usd = JSON.parse(await get(URL.spot)).price;
  const myr = JSON.parse(await get(URL.fx)).rates.MYR;
  const v = check(usd * myr / GRAMS_PER_OZ, 200, 2000, 'spot gold per gram');
  return { spotGold: { v: +v.toFixed(2), u: 'gram', lbl: 'World spot gold (USD price × USD/MYR)', src: 'gold-api.com + open.er-api.com', url: URL.spot, t: new Date().toISOString(), usdmyr: myr } };
}

// ---------- run every source, keep the last good price for any that fail ----------
(async () => {
  let old = { prices: {} };
  try { old = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
  const prices = { ...old.prices };
  const report = [];
  // Maybank is left out: its site refuses connections from GitHub's servers (tested 6 Dec 2026),
  // so Maybank items use a price you type. The maybank() reader above is kept in case that changes.
  for (const [name, fn] of Object.entries({ publicGold, luno, fimm, spot })) {
    try {
      const got = await fn();
      for (const [k, p] of Object.entries(got)) prices[k] = { ...p, stale: false };
      report.push(`OK   ${name}: ${Object.entries(got).map(([k, p]) => `${k} ${p.v}`).join(', ')}`);
    } catch (e) {
      // Keep the old numbers, flag them so the app can warn, and say why in the log.
      for (const k of Object.keys(prices)) if (sourceOf(k) === name) prices[k] = { ...prices[k], stale: true, err: e.message };
      report.push(`FAIL ${name}: ${e.message}`);
    }
  }
  // Daily history of the gold buyback (Malaysia date -> RM per gram) for the app's chart. Keeps about 3 years.
  const history = { ...(old.history || {}) };
  if (prices.gold && !prices.gold.stale) history[new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)] = prices.gold.v;
  const days = Object.keys(history).sort();
  for (const d of days.slice(0, Math.max(0, days.length - 1100))) delete history[d];
  fs.writeFileSync(FILE, JSON.stringify({ updated: new Date().toISOString(), prices, history }, null, 2) + '\n');
  console.log(report.join('\n'));
})();

// Which fetcher a saved price key belongs to (used to mark the right ones stale).
function sourceOf(k) {
  if (k === 'gold' || k === 'goldNonPg' || k === 'silver') return 'publicGold';
  if (k.startsWith('mb')) return 'maybank';
  if (['XBT', 'ETH', 'SOL', 'XRP'].includes(k)) return 'luno';
  if (k === 'versa') return 'fimm';
  return 'spot';
}
