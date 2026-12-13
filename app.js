{
// Today's date and time, used for "checked 2 hours ago" and stale warnings.
const NOW = new Date();
// Prices come from prices.json, which the daily GitHub Action writes. Each has a value, unit, label, link and time.
let P = {};
// Gold buyback per day (date -> RM per gram), for the value chart.
let HIST = {};
const COINS = { XBT: 'BTC', ETH: 'ETH', SOL: 'SOL', XRP: 'XRP' };
// How many days before a price counts as old, per asset group.
const STALE = { gold: 2, silver: 2, crypto: 1, funds: 4, cash: 30, stocks: 7 };
// Asset types, and the platforms each can sit on. A platform says how the item is valued:
// weight = grams × price per gram, coins = amount × price, units = units × fund price, balance = a typed RM balance.
// The last field is the automatic price it uses; null means you type your own price.
const TYPES = [['gold', 'Gold'], ['silver', 'Silver'], ['crypto', 'Crypto'], ['fund', 'Fund'], ['cash', 'Cash'], ['stock', 'Stock']];
const PLAT = {
  gold:   [['pg', 'Public Gold', 'weight', 'gold'], ['bgd', 'Bursa Gold Dinar', 'weight', 'gold'], ['maybank', 'Maybank', 'weight', null], ['other', 'Other…', 'weight', null]],
  silver: [['pg', 'Public Gold', 'weight', 'silver'], ['maybank', 'Maybank', 'weight', null], ['other', 'Other…', 'weight', null]],
  crypto: [['luno', 'Luno', 'coins', 'coin'], ['hata', 'HATA', 'coins', null], ['other', 'Other…', 'coins', null]],
  fund:   [['versa', 'Versa', 'units', 'versa'], ['wahed', 'Wahed', 'balance', null], ['other', 'Other…', 'balance', null]],
  cash:   [['maybank', 'Maybank', 'balance', null], ['other', 'Other…', 'balance', null]],
  stock:  [['other', 'Other…', 'balance', null]]
};
const plat = it => { const l = PLAT[it.type] || PLAT.fund; const f = l.find(x => x[0] === it.platform) || l[l.length - 1]; return { id: f[0], name: f[0] === 'other' ? (it.pname || 'Other') : f[1], mode: f[2], key: f[3] }; };
// "Other…" lets you name the platform yourself (it.pname), e.g. Tokenize or a broker; that name shows everywhere.
// Your holdings live only on this phone (localStorage). Use Backup to export them.
let items = [];
try { items = JSON.parse(localStorage.getItem('harta-items') || '[]'); } catch {}
const saveItems = () => { try { localStorage.setItem('harta-items', JSON.stringify(items)); } catch {} };
// Today's prices you type, one per platform (and coin) with no automatic price, e.g. "gold:other" or "crypto:other:XBT".
// Set on the Platforms screen, so splitting a purchase into several entries needs the price only once.
let MP = {};
try { MP = JSON.parse(localStorage.getItem('harta-manual') || '{}'); } catch {}
const saveMP = () => { try { localStorage.setItem('harta-manual', JSON.stringify(MP)); } catch {} };
const mpKey = it => it.type + ':' + it.platform + (it.platform === 'other' && it.pname ? ':' + it.pname.toLowerCase() : '') + (plat(it).mode === 'coins' ? ':' + it.coin : '');
const needsTyped = it => !plat(it).key && plat(it).mode !== 'balance';
// Older versions kept the typed price on each piece. Move it to its platform (newest wins), once.
function migrateTyped() {
  items.filter(i => needsTyped(i) && i.override).forEach(i => {
    const k = mpKey(i), cur = MP[k];
    if (!cur || new Date(i.override.t) > new Date(cur.t)) MP[k] = i.override;
    delete i.override;
  });
  saveMP();
}
migrateTyped();
let tab = 'all', hidden = false, nid = Math.max(0, ...items.map(i => i.id || 0)) + 1;
// Which screen is showing: 'home' (balance, charts) or 'pieces' (the list).
let view = 'home';
// Gain display mode: 'pct' or 'rm'. Remembered on this phone when storage is available.
let gainMode = 'pct';
try { gainMode = localStorage.getItem('harta-gain') === 'rm' ? 'rm' : 'pct'; } catch {}

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rm = n => n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = n => (n >= 0 ? '+' : '') + n.toFixed(2) + '%';
const MO = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DAY = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const fd = s => { if (!s) return 'date not set'; const [y, m, d] = s.split('-').map(Number); return MO[m - 1] + ' ' + d + ', ' + y; };
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const ft = t => {
  const days = Math.round((new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate()) - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 864e5);
  const hm = t.toLocaleTimeString('en-MY', { hour: 'numeric', minute: '2-digit' });
  return days === 0 ? 'today at ' + hm : days === 1 ? 'yesterday at ' + hm : DAY[t.getDay()] + ' ' + t.getDate() + ' ' + MO[t.getMonth()] + ' at ' + hm;
};
const group = it => it.type === 'fund' ? 'funds' : it.type === 'stock' ? 'stocks' : it.type;

// The price an item is valued at: its own override, else its source.
function priceOf(it) {
  const pl = plat(it);
  if (pl.mode === 'balance') return { v: it.balance, lbl: 'the balance you typed from ' + pl.name, src: 'you', t: new Date((it.balDate || ymd(NOW)) + 'T09:00'), manual: 1 };
  if (it.override) return { v: it.override.v, lbl: 'today’s price you typed', src: 'you', t: new Date(it.override.t), ov: 1 };
  const live = pl.key === 'coin' ? P[it.coin] : pl.key ? P[pl.key] : null;
  if (live) return live;
  if (pl.key) return { v: 0, lbl: 'a price that has not loaded yet', src: '', t: NOW, ov: 1 };
  const m = MP[mpKey(it)];
  if (m) return { v: m.v, lbl: `today’s price you set for ${pl.name}`, src: 'you', t: new Date(m.t), typed: 1 };
  return { v: 0, lbl: 'no price yet. Set it on the Platforms screen', src: 'you', t: NOW, ov: 1 };
}
// Current value in RM: grams × price, coins × bid, units × fund price, or the typed balance.
function value(it) {
  const p = priceOf(it);
  const m = plat(it).mode;
  if (m === 'weight') return it.grams * p.v;
  if (m === 'coins') return it.amount * p.v;
  if (m === 'units') return it.units * p.v;
  return p.v;
}
function title(it) {
  // head: the amount, badge: purity or provider, sub: the note; n: full name for sheet titles
  const pl = plat(it), sub = it.note || pl.name;
  if (pl.mode === 'weight') return { n: (+it.grams) + 'g ' + sub, head: (+it.grams) + 'g', badge: it.purity, sub };
  if (pl.mode === 'coins') return { n: (+it.amount) + ' ' + COINS[it.coin], head: (+it.amount) + ' ' + COINS[it.coin], badge: pl.name, sub };
  if (pl.mode === 'units') return { n: (+it.units).toLocaleString('en-MY') + ' units ' + pl.name, head: (+it.units).toLocaleString('en-MY') + ' units', badge: pl.name, sub };
  return { n: sub, head: 'RM ' + rm(it.balance), badge: pl.name, sub };
}
// How much of the asset an item holds, and what one unit is called (for "RM x per gram").
const qty = it => { const m = plat(it).mode; return m === 'weight' ? +it.grams : m === 'coins' ? +it.amount : m === 'units' ? +it.units : 0; };
const unitOf = it => { const m = plat(it).mode; return m === 'weight' ? 'gram' : m === 'coins' ? (COINS[it.coin] || 'coin') : 'unit'; };
// Price paid per unit, before the fee. Older entries only have the total, so it is worked out from that.
const ppuOf = it => it.ppu > 0 ? +it.ppu : qty(it) ? (it.paid - (it.fee || 0)) / qty(it) : 0;
function totals(list) { const v = list.reduce((a, i) => a + value(i), 0), c = list.reduce((a, i) => a + i.paid, 0); return { v, c, g: v - c, p: c ? (v - c) / c * 100 : 0 }; }
const TABS = [['all', 'All'], ['gold', 'Gold'], ['silver', 'Silver'], ['crypto', 'Crypto'], ['funds', 'Funds'], ['cash', 'Cash'], ['stocks', 'Stocks']];
const gainTxt = (g, p) => gainMode === 'rm' ? (g >= 0 ? '+' : '−') + 'RM ' + rm(Math.abs(g)) : pct(p);

function render() {
  saveItems();
  document.body.classList.toggle('hide', hidden);
  document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === gainMode)));
  $('flipTxt').textContent = gainMode === 'pct' ? 'RM' : '%';
  $('flipLbl').textContent = gainMode === 'pct' ? 'Gain as RM' : 'Gain as %';
  const vis = tab === 'all' ? items : items.filter(i => group(i) === tab);
  const h = totals(vis);
  $('heroLbl').textContent = tab === 'all' ? 'Total net worth' : TABS.find(t => t[0] === tab)[1] + ' value';
  $('heroVal').textContent = rm(h.v);
  $('heroCost').textContent = 'RM ' + rm(h.c);
  $('heroGain').className = 'gain hero-gain num money ' + (h.g >= 0 ? 'up' : 'dn');
  $('heroGain').textContent = gainTxt(h.g, h.p);
  // Asset cards: each shows its group's value; the selected one filters the list.
  $('cards').innerHTML = TABS.map(([k, l]) => {
    const t = totals(k === 'all' ? items : items.filter(i => group(i) === k));
    return `<button class="card glass" role="tab" aria-selected="${k === tab}" data-tab="${k}"><b>${l}</b><span class="num money">RM ${rm(t.v)}</span></button>`;
  }).join('');
  $('listTitle').textContent = tab === 'gold' || tab === 'silver' ? 'Your pieces' : 'Your holdings';
  if (tab === 'gold' || tab === 'silver') { const g = vis.reduce((a, i) => a + +i.grams, 0); $('subLbl').textContent = vis.length + (vis.length === 1 ? ' piece' : ' pieces') + ', ' + (+g.toFixed(4)) + 'g in total'; }
  else $('subLbl').textContent = vis.length + (vis.length === 1 ? ' holding' : ' holdings');
  // Source banners: one per distinct price behind the visible rows.
  const seen = new Map();
  vis.forEach(i => { const p = priceOf(i); if (!p.ov && !seen.has(p.lbl)) seen.set(p.lbl, { p, g: group(i) }); });
  if (tab === 'silver' && !vis.length && P.silver) seen.set('s', { p: P.silver, g: 'silver' });
  const srcList = [...seen.values()];
  const staleN = srcList.filter(({ p, g }) => p.stale || (NOW - p.t) / 864e5 > STALE[g]).length;
  if (tab === 'all') {
    $('srcs').innerHTML = `<div class="src pane${staleN ? ' stale' : ''}"><b>${srcList.length} price ${srcList.length === 1 ? 'source' : 'sources'}</b>Tap Prices to see every platform and when each price was checked.${staleN ? `<span class="warn">${staleN} of them ${staleN === 1 ? 'is' : 'are'} old.</span>` : ''}</div>`;
  } else {
    $('srcs').innerHTML = srcList.map(({ p, g }) => {
      const old = p.stale || (NOW - p.t) / 864e5 > STALE[g];
      const price = p.manual ? 'Your typed balance' : 'RM ' + (p.dp ? p.v.toFixed(p.dp) : rm(p.v)) + (p.u ? ' per ' + p.u : '');
      const from = p.url ? ` from <a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.src)}</a>` : '';
      return `<div class="src pane${old ? ' stale' : ''}"><b class="num">${esc(price)}</b>${p.manual ? 'Typed from the Wahed app' : 'Valued at ' + esc(p.lbl) + from}, checked ${esc(ft(p.t))}.${old ? '<span class="warn">This price is old. Check the source before you rely on it.</span>' : ''}</div>`;
    }).join('');
  }
  // The ledger rows: amount with purity badge, note, what was paid and when, value and gain.
  $('list').innerHTML = vis.length ? vis.map(i => {
    const t = title(i), v = value(i), g = i.paid ? (v - i.paid) / i.paid * 100 : 0, p = priceOf(i), c = g >= 0 ? 'up' : 'dn';
    const tags = !p.v && !p.manual ? ' <span class="tag">No price yet</span>' : p.ov || p.typed ? ' <span class="tag">Typed price</span>' : '';
    return `<button class="item" data-id="${i.id}"><span class="it-mid"><span class="it-name"><b>${esc(t.head)}</b><span class="hm">${esc(t.badge)}</span>${tags}</span><span class="it-sub">${esc(t.sub)}</span><span class="it-sub num money">Paid RM ${rm(i.paid)}${qty(i) ? ` at RM ${rm(ppuOf(i))}/${esc(unitOf(i) === 'gram' ? 'g' : unitOf(i))}` : ''}, ${esc(fd(i.date))}</span></span><span class="it-val num"><span class="money ${c}">${rm(v)}</span><br><span class="gain ${c} money">${gainTxt(v - i.paid, g)}</span></span></button>`;
  }).join('') : `<div class="empty"><p>${tab === 'all' ? 'Your diary is empty. Add a holding, or import a backup from the Backup tab.' : 'No ' + esc(tab) + ' in your diary yet.'}</p><button class="btn btn-primary btn-auto" id="emptyAdd">Add ${esc(tab === 'all' ? 'a holding' : tab === 'funds' ? 'a fund' : tab)}</button></div>`;
  const ea = $('emptyAdd'); if (ea) ea.onclick = openAdd;
  renderAlloc(); renderStrip(vis);
  // Show only the current screen's sections.
  const home = view === 'home', plat = view === 'plat';
  $('platView').hidden = !plat;
  if (plat) renderPlat();
  // The balance and asset cards stay on Home and Pieces; the Platforms screen stands alone.
  document.querySelector('section[aria-live]').hidden = plat;
  $('cards').hidden = plat;
  document.querySelector('.acts').hidden = !home;
  $('srcs').hidden = !home;
  $('alloc').hidden = !home;
  $('hist').hidden = !home;
  drawHist();
  if (!home) $('strip').hidden = true;
  $('piecesView').hidden = view !== 'pieces';
}

// Allocation by asset group: shares of current value, in fixed series order.
const GROUPS = [['gold', 'Gold', '--series-gold'], ['silver', 'Silver', '--series-silver'], ['crypto', 'Crypto', '--series-crypto'], ['funds', 'Funds', '--series-funds'], ['stocks', 'Stocks', '--series-stocks'], ['cash', 'Cash', '--series-cash']];
function renderAlloc() {
  const all = totals(items).v;
  if (!all) { $('alloc').innerHTML = '<h2 id="allocT">Where your money is</h2><p class="lbl">Add a holding, or import a backup, to see this.</p>'; return; }
  const parts = GROUPS.map(([k, l, c]) => ({ k, l, c, v: totals(items.filter(i => group(i) === k)).v })).filter(x => x.v > 0);
  $('alloc').innerHTML = `<h2 id="allocT">Where your money is</h2>
    <div class="abar" role="img" aria-label="${esc(parts.map(x => x.l + ' ' + (x.v / all * 100).toFixed(0) + '%').join(', '))}">${parts.map(x => `<span tabindex="0" data-tip="${esc(x.l + ': RM ' + rm(x.v) + ', ' + (x.v / all * 100).toFixed(1) + '%')}" style="flex:${x.v.toFixed(2)};background:var(${x.c})"></span>`).join('')}</div>
    <ul class="legend">${parts.map(x => `<li><i style="background:var(${x.c})"></i><span>${x.l}</span><b class="num money">${(x.v / all * 100).toFixed(0)}%</b></li>`).join('')}</ul>
`;
}
// Paid per gram for each metal piece, against today's buyback line.
function renderStrip(vis) {
  const el = $('strip');
  const metal = vis.filter(i => (i.type === 'gold' || i.type === 'silver') && i.grams > 0 && i.paid > 0);
  if (!(tab === 'gold' || tab === 'silver') || metal.length < 2 || !P[tab]) { el.hidden = true; return; }
  el.hidden = false;
  const buy = P[tab].v, per = metal.map(i => i.paid / i.grams);
  const lo = Math.min(buy, ...per), hi = Math.max(buy, ...per), pad = (hi - lo) * 0.12 || buy * 0.1;
  const a = lo - pad, b = hi + pad, x = v => ((v - a) / (b - a) * 100).toFixed(2) + '%';
  const below = per.filter(v => v <= buy).length;
  const ticks = [lo, hi].map(v => Math.round(v));
  el.innerHTML = `<h2 id="stripT">You paid less than today’s buyback on ${below} of ${metal.length} pieces</h2>
    <p class="lbl">What each piece cost per gram. The dashed line is today’s buyback, RM ${rm(buy)}.</p>
    <div role="list" style="margin-top:var(--space-sm)">${metal.map((i, n) => `<div class="srow" role="listitem"><span>${esc((+i.grams) + 'g ' + (i.note || ''))}</span><div class="track"><span class="ref" style="left:${x(buy)}"></span><button class="dot ${per[n] <= buy ? 'up' : 'dn'}" style="left:${x(per[n])}" data-id="${i.id}" data-tip="${esc('RM ' + rm(per[n]) + ' per gram, ' + fd(i.date))}" aria-label="${esc((+i.grams) + 'g ' + (i.note || '') + ': paid RM ' + rm(per[n]) + ' per gram')}"></button></div></div>`).join('')}</div>
    <div class="axis"><i></i><div>${ticks.map(t => `<span style="left:${x(t)}">RM ${t}</span>`).join('')}<span class="r" style="left:${x(buy)};top:var(--space-md)">today ${Math.round(buy)}</span></div></div>`;
}
// Gold value over time: your grams held on each day × that day's saved buyback price (from prices.json history).
// Days before the first saved price are left out, so the chart grows as the daily job runs.
let range = 'y';
function goldSeries() {
  const days = range === 'm' ? 30 : 365, out = [];
  const gold = items.filter(i => i.type === 'gold' && i.grams > 0);
  const dates = Object.keys(HIST).sort();
  let price = null;
  for (let d = days; d >= 0; d--) {
    const day = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - d), key = ymd(day);
    // Use the latest saved price on or before this day (weekends and failed days carry the last one).
    while (dates.length && dates[0] <= key) price = HIST[dates.shift()];
    if (price == null) continue;
    const held = gold.filter(i => !i.date || new Date(i.date + 'T00:00') <= day);
    const grams = held.reduce((a, i) => a + +i.grams, 0), paid = held.reduce((a, i) => a + i.paid, 0);
    out.push({ day, bal: grams * price, dep: paid });
  }
  return out;
}
function drawHist() {
  const svg = $('histSvg'), fig = $('fig');
  if ($('hist').hidden || !fig.clientWidth) return;
  const W = fig.clientWidth, H = fig.clientHeight, data = goldSeries();
  // Need two saved days to draw a line.
  $('histEmpty').hidden = data.length >= 2;
  if (data.length < 2) { svg.innerHTML = ''; $('histEarn').textContent = ''; $('axL').textContent = ''; return; }
  const vals = data.flatMap(d => [d.bal, d.dep]), lo = Math.min(...vals) * 0.96, hi = Math.max(...vals) * 1.02;
  const x = i => (i / (data.length - 1)) * W, y = v => H - ((v - lo) / (hi - lo)) * H;
  const line = k => data.map((d, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(d[k]).toFixed(1)).join('');
  const step = data.map((d, i) => (i ? 'H' + x(i).toFixed(1) + 'V' : 'M0 ') + y(d.dep).toFixed(1)).join('');
  const last = data[data.length - 1];
  svg.innerHTML = `<path d="${step}" fill="none" stroke="var(--color-muted)" stroke-width="2" stroke-dasharray="5 4"/><path d="${line('bal')}" fill="none" stroke="var(--color-ink)" stroke-width="2" stroke-linejoin="round"/><line id="hx" y1="0" y2="${H}" stroke="var(--color-rule-strong)" stroke-width="1" visibility="hidden"/><circle id="hb" r="5" fill="var(--color-paper)" stroke="var(--color-ink)" stroke-width="2" cx="${x(data.length - 1)}" cy="${y(last.bal)}"/><circle id="hd" r="4" fill="var(--color-paper)" stroke="var(--color-muted)" stroke-width="2" cx="${x(data.length - 1)}" cy="${y(last.dep)}"/>`;
  $('axL').textContent = MO[data[0].day.getMonth()] + ' ' + data[0].day.getDate() + (range === 'y' ? ', ' + data[0].day.getFullYear() : '');
  const show = (i, active) => {
    const d = data[i], e = d.bal - d.dep, cx = x(i);
    $('hb').setAttribute('cx', cx); $('hb').setAttribute('cy', y(d.bal)); $('hd').setAttribute('cx', cx); $('hd').setAttribute('cy', y(d.dep));
    $('hx').setAttribute('x1', cx); $('hx').setAttribute('x2', cx); $('hx').setAttribute('visibility', active ? 'visible' : 'hidden');
    $('histWhen').textContent = active ? 'Earnings on ' + MO[d.day.getMonth()] + ' ' + d.day.getDate() + ', ' + d.day.getFullYear() : 'Earnings today';
    $('histEarn').className = 'hist-earn num money ' + (e >= 0 ? 'up' : 'dn');
    $('histEarn').textContent = (e >= 0 ? '+' : '−') + 'RM ' + rm(Math.abs(e));
    const t = $('htip');
    if (!active) { t.style.display = 'none'; return; }
    t.innerHTML = `<b>${MO[d.day.getMonth()]} ${d.day.getDate()}, ${d.day.getFullYear()}</b><span>Value <em>RM ${rm(d.bal)}</em></span><span>Paid in <em>RM ${rm(d.dep)}</em></span><span>Earnings <em>${e >= 0 ? '+' : '−'}RM ${rm(Math.abs(e))}</em></span>`;
    t.style.display = 'block';
    const w = t.offsetWidth; t.style.left = Math.max(0, Math.min(W - w, cx - w / 2)) + 'px'; t.style.top = '-8px'; t.style.transform = 'translateY(-100%)';
  };
  show(data.length - 1, false);
  const pick = e => { const r = fig.getBoundingClientRect(); show(Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (data.length - 1)), true); };
  fig.onpointermove = pick; fig.onpointerdown = pick;
  fig.onpointerleave = () => show(data.length - 1, false);
}
const histRO = new ResizeObserver(drawHist); histRO.observe($('fig'));
document.querySelector('[data-range]').parentElement.onclick = e => { const b = e.target.closest('[data-range]'); if (!b) return; range = b.dataset.range; document.querySelectorAll('[data-range]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); drawHist(); };

// One tooltip for every chart mark: hover, focus or tap shows its exact value.
function showTip(t) { const d = t.closest('[data-tip]'); const tip = $('tip'); if (!d) { tip.classList.remove('on'); return; } tip.textContent = d.dataset.tip; const r = d.getBoundingClientRect(); tip.classList.add('on'); const w = tip.offsetWidth; tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px'; tip.style.top = (r.top - tip.offsetHeight - 8) + 'px'; }
['pointerover', 'focusin'].forEach(ev => document.addEventListener(ev, e => showTip(e.target)));
document.addEventListener('pointerout', e => { if (e.target.closest('[data-tip]')) $('tip').classList.remove('on'); });
window.addEventListener('scroll', () => $('tip').classList.remove('on'), { passive: true });

function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 1800); }
function open(html) { $('sheetBody').innerHTML = html; $('sheet').classList.add('on'); $('scrim').classList.add('on'); const f = $('sheetBody').querySelector('input,button'); if (f) f.focus({ preventScroll: true }); }
function close() { $('sheet').classList.remove('on'); $('scrim').classList.remove('on'); }

// Form fields: only what this type on this platform needs.
function fields(type, pid, i) {
  const today = ymd(NOW);
  const pl = plat({ type, platform: pid });
  const bal = pl.mode === 'balance';
  // What you paid. Balance types (Wahed, cash) just take the total put in.
  // Everything else takes price per unit and fee; the total fills itself in (or type the total and the price fills in).
  const per = pl.mode === 'weight' ? 'gram' : pl.mode === 'coins' ? 'coin' : 'unit';
  const ppuNow = i.paid != null && !bal ? ppuOf(i) : '';
  const cost = bal ? '' : `<div class="two"><div><label for="f_ppu">Buying price (RM/${per})</label><input id="f_ppu" inputmode="decimal" value="${esc(ppuNow ? +ppuNow.toFixed(4) : '')}"></div><div><label for="f_fee">Fee (RM)</label><input id="f_fee" inputmode="decimal" placeholder="0" value="${esc(i.fee || '')}"></div></div>`;
  const paid = cost + `<div class="two"><div><label for="f_paid">${bal ? 'Total put in (RM)' : 'Total paid (RM)'}</label><input id="f_paid" inputmode="decimal" value="${esc(i.paid ?? '')}"></div><div><label for="f_date">${bal ? 'First deposit' : 'Date bought'}</label><input id="f_date" type="date" value="${esc(i.date ?? today)}"></div></div>`;
  const note = `<label for="f_note">Note</label><input id="f_note" value="${esc(i.note ?? '')}" placeholder="${esc(type === 'gold' ? 'PG bar, GAP, dinar' : pl.name)}">`;
  const auto = pl.key && pl.key !== 'coin' ? P[pl.key] : null;
  let body, hint, tail = '';
  if (pl.mode === 'weight') {
    body = `<div class="two"><div><label for="f_g">Grams</label><input id="f_g" inputmode="decimal" value="${esc(i.grams ?? '')}"></div><div><label for="f_pur">Purity</label><select id="f_pur">${['999', '916', '925', '835', '750'].map(p => `<option${(i.purity || '999') === p ? ' selected' : ''}>${p}</option>`).join('')}</select></div></div>`;
    tail = '';
    hint = auto ? `Priced automatically at ${auto.lbl}, RM ${rm(auto.v)} per gram.` : `No automatic price for ${esc(pl.name)}. Set today’s price once on the Platforms screen.`;
  } else if (pl.mode === 'coins') {
    body = `<div class="two"><div><label for="f_coin">Coin</label><select id="f_coin">${Object.entries(COINS).map(([p, c]) => `<option value="${p}"${i.coin === p ? ' selected' : ''}>${c}</option>`).join('')}</select></div><div><label for="f_amt">Amount</label><input id="f_amt" inputmode="decimal" value="${esc(i.amount ?? '')}"></div></div>`;
    tail = '';
    hint = pl.key ? 'Priced automatically at Luno’s bid, what you would get if you sold now.' : `No automatic price for ${esc(pl.name)}. Set today’s price once on the Platforms screen.`;
  } else if (pl.mode === 'units') {
    body = `<label for="f_u">Units, as shown in the ${esc(pl.name)} app</label><input id="f_u" inputmode="decimal" value="${esc(i.units ?? '')}">`;
    hint = 'Priced automatically at the fund’s daily price from FIMM.';
  } else {
    body = `<div class="two"><div><label for="f_bal">Balance now (RM)</label><input id="f_bal" inputmode="decimal" value="${esc(i.balance ?? '')}"></div><div><label for="f_bd">Balance as of</label><input id="f_bd" type="date" value="${esc(i.balDate ?? today)}"></div></div>`;
    hint = `${esc(pl.name)} has no automatic price, so you type the balance from its app.`;
  }
  const pname = pid === 'other' ? `<label for="f_pname">Platform name</label><input id="f_pname" value="${esc(i.pname ?? '')}" placeholder="${type === 'stock' ? 'Your broker, e.g. Rakuten Trade' : type === 'cash' ? 'Your bank' : 'Where you hold it'}">` : '';
  return pname + body + paid + tail + note + `<p class="hint">${hint}</p>`;
}
const typeOfTab = { gold: 'gold', silver: 'silver', crypto: 'crypto', funds: 'fund', cash: 'cash', stocks: 'stock' };
function openAdd() { const t = typeOfTab[tab] || 'gold'; addSheet(t, PLAT[t][0][0]); }
function addSheet(type, pid, edit) {
  const it = edit || {};
  const pills = (list, cur, attr, label) => `<p class="lbl pick-l">${label}</p><div class="pills" role="group" aria-label="${label}">${list.map(([v, l]) => `<button type="button" ${attr}="${v}" aria-pressed="${v === cur}">${l}</button>`).join('')}</div>`;
  open(`<h2 id="sheetTitle">${edit ? 'Edit details' : 'Add to your diary'}</h2>${edit ? '' : pills(TYPES, type, 'data-t', 'Type')}${pills(PLAT[type].map(x => [x[0], x[1]]), pid, 'data-p', 'Platform')}<form id="frm" novalidate>${fields(type, pid, it)}<button class="btn btn-primary" type="submit">${edit ? 'Save changes' : 'Add to diary'}</button></form>`);
  $('sheetBody').querySelectorAll('[data-t]').forEach(b => b.onclick = () => addSheet(b.dataset.t, PLAT[b.dataset.t][0][0]));
  $('sheetBody').querySelectorAll('[data-p]').forEach(b => b.onclick = () => addSheet(type, b.dataset.p, edit));
  linkCost();
  $('frm').onsubmit = e => {
    e.preventDefault();
    const n = id => parseFloat(($(id)?.value || '').replace(/,/g, ''));
    const s = id => $(id)?.value || '';
    const o = edit ? { ...edit } : { id: nid++ };
    const pl = plat({ type, platform: pid });
    Object.assign(o, { type, platform: pid });
    delete o.pname;
    if (pid === 'other') { const nm = s('f_pname').trim(); if (!nm) { toast('Type the platform name'); return; } o.pname = nm; }
    ['grams', 'purity', 'coin', 'amount', 'units', 'balance', 'balDate'].forEach(f => delete o[f]);
    if (pl.mode === 'weight') Object.assign(o, { grams: n('f_g'), purity: s('f_pur') });
    else if (pl.mode === 'coins') Object.assign(o, { coin: s('f_coin'), amount: n('f_amt') });
    else if (pl.mode === 'units') o.units = n('f_u');
    else Object.assign(o, { balance: n('f_bal'), balDate: s('f_bd') });
    Object.assign(o, { paid: n('f_paid') || 0, date: s('f_date'), note: s('f_note') });
    delete o.ppu; delete o.fee;
    if ($('f_ppu')) { o.fee = n('f_fee') || 0; const x = n('f_ppu'); if (x > 0) o.ppu = x; }
    if (['grams', 'amount', 'units', 'balance'].some(f => f in o && !(o[f] > 0))) { toast('Enter an amount above zero'); return; }
    if (edit) items = items.map(x => x.id === o.id ? o : x); else items.push(o);
    if (tab !== 'all') tab = group(o);
    close(); render(); toast(edit ? 'Saved' : 'Added');
  };
}
// Keep price per unit, fee and total in step while typing:
// change quantity, price or fee -> total = quantity × price + fee; change the total -> price = (total − fee) ÷ quantity.
function linkCost() {
  const q = $('f_g') || $('f_amt') || $('f_u'), ppu = $('f_ppu'), fee = $('f_fee'), tot = $('f_paid');
  if (!q || !ppu) return;
  const n = el => parseFloat((el.value || '').replace(/,/g, ''));
  const fill = () => { const x = n(q) * n(ppu) + (n(fee) || 0); if (Number.isFinite(x) && n(ppu) > 0) tot.value = +x.toFixed(2); };
  const back = () => { const x = (n(tot) - (n(fee) || 0)) / n(q); if (Number.isFinite(x) && n(q) > 0 && n(tot) > 0) ppu.value = +x.toFixed(4); };
  [q, ppu, fee].forEach(el => el.addEventListener('input', () => (ppu.value ? fill() : back())));
  tot.addEventListener('input', back);
}
// Item sheet: the sum behind the value, an own-price override, edit and delete.
function itemSheet(i) {
  const p = priceOf(i), v = value(i), t = title(i);
  const pl = plat(i);
  const how = pl.mode === 'weight' ? `${i.grams}g × RM ${rm(p.v)} per gram = <b>RM ${rm(v)}</b>`
    : pl.mode === 'coins' ? `${i.amount} ${COINS[i.coin]} × RM ${rm(p.v)} = <b>RM ${rm(v)}</b>`
    : pl.mode === 'units' ? `${i.units} units × RM ${p.v.toFixed(4)} = <b>RM ${rm(v)}</b>`
    : `Balance you typed = <b>RM ${rm(v)}</b>`;
  const canOv = pl.mode !== 'balance';
  const base = pl.key === 'coin' ? P[i.coin] : pl.key ? P[pl.key] : { lbl: `the price set on Platforms` };
  const unit = pl.mode === 'weight' ? 'per gram' : pl.mode === 'coins' ? 'per coin' : 'per unit';
  open(`<h2 id="sheetTitle">${esc(t.n)}</h2>
    <div class="calc num"><p>${how}</p><p>Price: ${esc(p.lbl)}, checked ${esc(ft(p.t))}.</p><p>${pl.mode === 'balance' ? `You put in RM ${rm(i.paid)}` : `You paid ${+qty(i).toFixed(4)} × RM ${rm(ppuOf(i))}${i.fee ? ` + RM ${rm(i.fee)} fee` : ''} = <b>RM ${rm(i.paid)}</b>`} on ${esc(fd(i.date))}.</p></div>
    ${canOv ? `<label for="ov">Price for this piece only (RM ${unit})</label><input id="ov" inputmode="decimal" placeholder="Empty uses ${esc(base.lbl)}" value="${i.override ? esc(i.override.v) : ''}"><p class="hint">For a piece a dealer quotes differently, like a price you saw in its app.</p><button class="btn btn-primary" id="ovSave">Save price</button>` : ''}
    <button class="btn btn-ghost" id="edit">Edit details</button>
    <button class="btn btn-danger" id="del">Delete</button>`);
  if (canOv) $('ovSave').onclick = () => {
    const raw = $('ov').value.trim(), x = parseFloat(raw.replace(/,/g, ''));
    if (raw === '') { delete i.override; toast(pl.key ? 'Back to the automatic price' : 'Back to the Platforms price'); }
    else if (x > 0) { i.override = { v: x, t: NOW.toISOString() }; toast('Price saved for this piece'); }
    else { toast('Enter a price above zero'); return; }
    close(); render();
  };
  $('edit').onclick = () => addSheet(i.type, plat(i).id, i);
  $('del').onclick = e => {
    const b = e.currentTarget;
    if (b.dataset.c) { items = items.filter(x => x !== i); close(); render(); toast('Deleted'); }
    else { b.dataset.c = '1'; b.textContent = 'Tap again to delete'; }
  };
}
// ---------- Backup: export and import as JSON (full copy) or CSV (one row per holding, for Excel / Sheets) ----------
// CSV columns, in this order. Only the quantity column that fits the platform needs a value:
// grams (gold, silver), coin + amount (crypto), units (Versa), balance + balance_date (Wahed, cash, stocks, Other).
const CSV_COLS = ['type', 'platform', 'platform_name', 'note', 'grams', 'purity', 'coin', 'amount', 'units', 'balance', 'balance_date', 'buying_price', 'fee_rm', 'paid_rm', 'date', 'todays_price'];
const stamp = () => ymd(NOW);
// Save a text file to the phone. Inside Claude the page has no direct download rights, so it asks the
// viewer through the platform's downloads capability; elsewhere (a real PWA) a normal link download works.
const dlCap = window.claude?.use ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
async function download(name, text, mime) {
  const cap = await dlCap;
  if (cap) {
    try { await cap.save({ filename: name, data: text }); toast('Saved ' + name); return; }
    catch (e) { if (e && e.code === 'declined') return; }
  }
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Saved ' + name);
  } catch {
    try { await navigator.clipboard.writeText(text); toast('Download blocked, copied instead'); } catch { toast('Download blocked'); }
  }
}
// Items -> CSV. Quotes any cell holding a comma, quote or line break.
const cell = v => { v = v == null ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
function toCSV(list) {
  const rows = list.map(i => [i.type, i.platform, i.platform === 'other' ? i.pname : '', i.note, i.grams, i.purity, i.coin ? (COINS[i.coin] || i.coin) : '', i.amount, i.units, i.balance, i.balDate, qty(i) ? +ppuOf(i).toFixed(4) : '', i.fee || '', i.paid, i.date, i.override?.v ?? (needsTyped(i) ? MP[mpKey(i)]?.v : '')]);
  return [CSV_COLS, ...rows].map(r => r.map(cell).join(',')).join('\r\n');
}
// CSV text -> array of rows (handles quoted cells, Excel's BOM, and \r\n).
function parseCSV(text) {
  const out = []; let row = [], cur = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let k = 0; k < text.length; k++) {
    const c = text[k];
    if (q) { if (c === '"' && text[k + 1] === '"') { cur += '"'; k++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[k + 1] === '\n') k++; row.push(cur); out.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); out.push(row); }
  return out.filter(r => r.some(x => x.trim() !== ''));
}
// Accepts 2026-12-06, 6/12/2026 or 06-12-2026 (day first, as Malaysian Excel writes it). Returns ISO or null.
function isoDate(v) {
  v = (v || '').trim(); if (!v) return '';
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); if (m) return toYMD(+m[1], +m[2], +m[3]);
  m = v.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/); if (m) return toYMD(+m[3], +m[2], +m[1]);
  return null;
}
function toYMD(y, mo, d) { const t = new Date(y, mo - 1, d); return t.getMonth() === mo - 1 && t.getDate() === d ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null; }
// One CSV row -> { item } or { err }. Row numbers in errors match the spreadsheet (header is row 1).
function rowToItem(r, n) {
  const g = k => (r[k] ?? '').trim();
  const num = (k, need) => { const v = g(k).replace(/,/g, ''); if (v === '') return need ? NaN : undefined; const x = Number(v); return Number.isFinite(x) && x >= 0 ? x : NaN; };
  const fail = m => ({ err: `Row ${n}: ${m}` });
  const type = g('type').toLowerCase();
  if (!PLAT[type]) return fail(`type "${g('type')}" is not one of ${Object.keys(PLAT).join(', ')}`);
  const pid = g('platform').toLowerCase() || 'other';
  if (!PLAT[type].some(x => x[0] === pid)) return fail(`platform "${pid}" does not fit ${type}. Use ${PLAT[type].map(x => x[0]).join(', ')}`);
  const it = { type, platform: pid, note: g('note') };
  if (pid === 'other' && g('platform_name')) it.pname = g('platform_name');
  const mode = plat(it).mode;
  if (mode === 'weight') { it.grams = num('grams', true); if (!(it.grams > 0)) return fail('grams must be a number above 0'); it.purity = g('purity') || '999'; }
  if (mode === 'coins') {
    const c = g('coin').toUpperCase(), key = c === 'BTC' ? 'XBT' : c;
    if (!key) return fail('coin is empty (BTC, ETH, SOL or XRP)');
    it.coin = key; it.amount = num('amount', true); if (!(it.amount > 0)) return fail('amount must be a number above 0');
  }
  if (mode === 'units') { it.units = num('units', true); if (!(it.units > 0)) return fail('units must be a number above 0'); }
  if (mode === 'balance') {
    it.balance = num('balance', true); if (Number.isNaN(it.balance)) return fail('balance must be a number');
    const bd = isoDate(g('balance_date')); if (bd === null) return fail(`balance_date "${g('balance_date')}" is not a date`); it.balDate = bd || stamp();
  }
  // Cost: buying_price (older files: price_per_unit) and fee_rm, or just paid_rm (oldest files). Either fills in the other.
  const ppu = num(r.buying_price != null ? 'buying_price' : 'price_per_unit'), fee = num('fee_rm'), paid = num('paid_rm');
  if ([ppu, fee, paid].some(Number.isNaN)) return fail('buying_price, fee_rm and paid_rm must be numbers or empty');
  if (fee) it.fee = fee;
  if (ppu > 0 && qty(it)) it.ppu = ppu;
  it.paid = paid != null ? paid : ppu > 0 && qty(it) ? +(qty(it) * ppu + (fee || 0)).toFixed(2) : NaN;
  if (Number.isNaN(it.paid)) return fail('give paid_rm, or buying_price and the amount');
  const d = isoDate(g('date')); if (d === null) return fail(`date "${g('date')}" is not a date. Use 2026-12-06 or 6/12/2026`); it.date = d;
  const ov = num(r.todays_price != null ? 'todays_price' : 'your_price'); if (Number.isNaN(ov)) return fail('todays_price must be a number or empty');
  // For platforms without an automatic price, todays_price sets that platform's price; otherwise it is a one-piece price.
  if (ov > 0) { if (needsTyped(it)) pendingMP[mpKey(it)] = { v: ov, t: NOW.toISOString() }; else it.override = { v: ov, t: NOW.toISOString() }; }
  return { item: it };
}
// File text -> { list, errors }. JSON must be an array of items; CSV must start with the header row.
// Typed platform prices found in the file; applied only when you press Replace or Merge.
let pendingMP = {};
function readBackup(name, text) {
  pendingMP = {};
  if (/\.json$/i.test(name) || /^\s*\[/.test(text)) {
    let a; try { a = JSON.parse(text); } catch { return { list: [], errors: ['This JSON file could not be read.'] }; }
    if (a && Array.isArray(a.items)) { pendingMP = { ...(a.typedPrices || {}) }; a = a.items; }
    if (!Array.isArray(a)) return { list: [], errors: ['This JSON file is not a backup from this app.'] };
    const errors = [], list = [];
    a.forEach((x, k) => (x && PLAT[x.type] ? list.push(x) : errors.push(`Item ${k + 1}: unknown type "${x && x.type}"`)));
    return { list, errors };
  }
  const rows = parseCSV(text);
  if (!rows.length) return { list: [], errors: ['The file is empty.'] };
  const head = rows[0].map(h => h.trim().toLowerCase());
  const miss = ['type', 'platform'].filter(c => !head.includes(c));
  if (!['paid_rm', 'buying_price', 'price_per_unit'].some(c => head.includes(c))) miss.push('paid_rm or buying_price');
  if (miss.length) return { list: [], errors: ['The first row must be the column names. Missing: ' + miss.join(', ')] };
  const list = [], errors = [];
  rows.slice(1).forEach((r, k) => { const o = rowToItem(Object.fromEntries(head.map((h, c) => [h, r[c]])), k + 2); o.err ? errors.push(o.err) : list.push(o.item); });
  return { list, errors };
}
// Two items count as the same holding if these match; Merge skips them.
const sameKey = i => [i.type, i.platform, i.pname, i.note, i.grams, i.coin, i.amount, i.units, i.balance, i.paid, i.date].join('|');
function backup() {
  open(`<h2 id="sheetTitle">Backup</h2>
    <p class="pick-l lbl">Export ${items.length} ${items.length === 1 ? 'holding' : 'holdings'}</p>
    <div class="two"><button class="btn btn-ghost" id="exJ">Save JSON</button><button class="btn btn-ghost" id="exC">Save CSV</button></div>
    <p class="hint">JSON brings everything back exactly. CSV is one row per holding; edit it in Excel or Sheets and import it again.</p>
    <p class="pick-l lbl" style="margin-top:var(--space-lg)">Import</p>
    <label class="btn btn-ghost" for="imF" style="margin-top:0">Choose a .json or .csv file</label>
    <input type="file" id="imF" accept=".json,.csv,application/json,text/csv" hidden>
    <div id="imOut"></div>`);
  $('exJ').onclick = () => download(`harta-backup-${stamp()}.json`, JSON.stringify({ items, typedPrices: MP }, null, 2), 'application/json');
  $('exC').onclick = () => download(`harta-backup-${stamp()}.csv`, '﻿' + toCSV(items), 'text/csv');
  $('imF').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const { list, errors } = readBackup(f.name, await f.text());
    const dup = list.filter(x => items.some(i => sameKey(i) === sameKey(x))).length;
    const errHtml = errors.length ? `<div class="src pane stale"><b>${errors.length} ${errors.length === 1 ? 'row has' : 'rows have'} a problem and will be skipped</b>${errors.slice(0, 6).map(m => `<span style="display:block">${esc(m)}</span>`).join('')}${errors.length > 6 ? `<span style="display:block">and ${errors.length - 6} more</span>` : ''}</div>` : '';
    if (!list.length) { $('imOut').innerHTML = errHtml || '<p class="hint">Nothing to import.</p>'; return; }
    $('imOut').innerHTML = `<div class="src pane"><b>${list.length} ${list.length === 1 ? 'holding' : 'holdings'} ready from ${esc(f.name)}</b>Replace swaps your diary for this file. Merge adds them to your ${items.length} current holdings${dup ? `, skipping ${dup} already in your diary` : ''}.</div>${errHtml}
      <div class="two"><button class="btn btn-ghost" id="imR">Replace</button><button class="btn btn-primary" id="imM" style="margin-top:var(--space-sm)">Merge</button></div>`;
    const done = (a, msg) => { items = a.map((x, k) => ({ ...x, id: k + 1 })); nid = items.length + 1; Object.assign(MP, pendingMP); migrateTyped(); close(); render(); toast(msg); };
    $('imR').onclick = e2 => { const b = e2.currentTarget; if (!b.dataset.c) { b.dataset.c = '1'; b.textContent = 'Tap again to replace'; return; } done(list, 'Replaced with ' + list.length + ' holdings'); };
    $('imM').onclick = () => { const add = list.filter(x => !items.some(i => sameKey(i) === sameKey(x))); done([...items, ...add], 'Added ' + add.length + ' holdings'); };
  };
}
// Platforms board. sell = what the platform sells to you, buy = what it pays you (buyback / bid / fund price).
// auto: true means the app fetches it from the official page; false means you type it.
// uses: which of your items take their value from this row.
const pv = (k, f = 'v') => P[k] ? P[k][f] ?? null : null;
const pt = k => P[k] ? P[k].t : null;
const MAYBANK = 'https://www.maybank2u.com.my/maybank2u/malaysia/en/personal/rates/gold_and_silver.page';
// Built each time the screen opens, so it shows the latest prices. Rows whose price failed to load are hidden;
// manual rows (no public price) always show.
const PG = 'https://publicgold.com.my/';
const auto = (id, g, name, sub, k, extra = {}) => ({ id, g, name, sub, sell: pv(k, 'sell'), buy: pv(k), t: pt(k), stale: pv(k, 'stale'), auto: true, url: pv(k, 'url'), dp: pv(k, 'dp'), ...extra });
const manual = (id, g, name, sub, url) => ({ id, g, name, sub, sell: null, buy: null, t: null, auto: false, manual: true, url });
const merch = () => [
  auto('pg', 'gold', 'Public Gold', '999 gold and GAP', 'gold', { uses: 'Values your PG, GAP and BGD' }),
  auto('pgx', 'gold', 'Public Gold', '999 from other dealers', 'goldNonPg'),
  manual('miga', 'gold', 'Maybank MIGA-i', 'Maybank blocks automatic reading; type your price', 'https://www.maybank2u.com.my/maybank2u/malaysia/en/personal/rates/gold_and_silver.page'),
  auto('spot', 'gold', 'World spot', 'For comparison only', 'spotGold'),
  { ...manual('bgd', 'gold', 'Bursa Gold Dinar', 'No public price; valued at Public Gold buyback', 'https://bgd.bursamalaysia.com/'), badge: 'Uses PG price' },
  auto('pgs', 'silver', 'Public Gold', 'Silver, 100g bar', 'silver', { uses: 'Values your silver' }),
  manual('msia', 'silver', 'Maybank MSIA', 'Maybank blocks automatic reading; type your price', 'https://www.maybank2u.com.my/maybank2u/malaysia/en/personal/rates/gold_and_silver.page'),
  auto('luno-btc', 'crypto', 'Luno', 'Bitcoin', 'XBT'),
  auto('luno-eth', 'crypto', 'Luno', 'Ether', 'ETH'),
  auto('luno-sol', 'crypto', 'Luno', 'Solana', 'SOL'),
  auto('luno-xrp', 'crypto', 'Luno', 'XRP', 'XRP', { dp: 4 }),
  manual('hata', 'crypto', 'HATA', 'Set today’s price under Prices you set', 'https://www.hata.io/'),
  auto('versa', 'funds', 'Versa Cash', 'AHAM Enhanced Deposit Fund', 'versa', { uses: 'Units × fund price' }),
  manual('wahed', 'funds', 'Wahed', 'Balance you type in', 'https://www.wahed.com/my'),
  manual('bank', 'other', 'Cash at a bank', 'Balance you type in'),
  manual('stock', 'other', 'Stocks, any broker', 'Value you type in')
].filter(m => m.manual || m.buy != null);
const PLAT_F = [['gold', 'Gold', '999 gold, per gram'], ['silver', 'Silver', 'Silver, per gram'], ['crypto', 'Crypto', 'Per coin'], ['funds', 'Funds', 'Per unit'], ['other', 'Other', 'Manual only']];
const PLAT_NOTE = {
  gold: 'Spread is how much less they pay you than they charge: (sell − buy) ÷ sell. Bursa Gold Dinar has no public price page, so BGD is valued at Public Gold’s buyback. World spot is shown only to compare.',
  silver: 'The app values silver at the buy price.',
  crypto: 'Luno is read automatically every day from its public price feed. HATA has no automatic price yet, so set today’s price under Prices you set. Pick Other… to name any other exchange.',
  funds: 'Versa shows your units; the app multiplies them by the daily fund price published on FIMM.',
  other: 'These have no public price. Type the balance from the app or statement.'
};
let platF = 'gold', platSort = 'fav';
let favs = new Set(); try { favs = new Set(JSON.parse(localStorage.getItem('harta-favs') || '["pg"]')); } catch {}
const spread = m => m.sell && m.buy ? (m.sell - m.buy) / m.sell * 100 : null;
const mnum = (v, dp) => v == null ? '<span class="none">–</span>' : (dp ? v.toFixed(dp) : v >= 10000 ? Math.round(v).toLocaleString('en-MY') : rm(v));
const ICON_OK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M5 12.5 10 17 19 7"/></svg>';
const ICON_OLD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
const ICON_STAR = '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/></svg>';
function whenTxt(t) {
  if (!t) return '';
  const today = t.toDateString() === NOW.toDateString();
  const hm = t.toLocaleTimeString('en-MY', { hour: 'numeric', minute: '2-digit' });
  return today ? 'Today ' + hm : t.toLocaleDateString('en-MY', { day: 'numeric', month: 'short' }) + ' ' + hm;
}
// Today's prices you set, for each platform (and coin) you hold that has no automatic price.
const filterOf = it => it.type === 'fund' ? 'funds' : it.type === 'stock' || it.type === 'cash' ? 'other' : it.type;
// Official logos, downloaded from each platform's own website into logos/ by the "Fetch logos" workflow.
// A platform without one (world spot, a bank or broker you named) gets its first letter in a small tile.
let LOGOS = {};
fetch('logos/index.json', { cache: 'no-cache' }).then(r => r.json()).then(d => { LOGOS = d; if (view === 'plat') renderPlat(); }).catch(() => {});
const LOGO_OF = { pg: 'pg', pgx: 'pg', pgs: 'pg', bgd: 'bgd', miga: 'maybank', msia: 'maybank', maybank: 'maybank', hata: 'hata', luno: 'luno', versa: 'versa', wahed: 'wahed' };
function logo(id, name) {
  const f = LOGOS[LOGO_OF[id] || LOGO_OF[String(id).split('-')[0]]];
  return f ? `<img class="logo" src="${esc(f.file)}" alt="" width="24" height="24">` : `<span class="logo logo-mono" aria-hidden="true">${esc((name || '?').trim().charAt(0).toUpperCase())}</span>`;
}
function renderTyped() {
  const seen = new Map();
  items.filter(i => needsTyped(i) && filterOf(i) === platF).forEach(i => { if (!seen.has(mpKey(i))) seen.set(mpKey(i), i); });
  if (!seen.size) { $('myPrices').innerHTML = ''; return; }
  $('myPrices').innerHTML = `<h3 class="mp-h">Prices you set</h3>` + [...seen.entries()].map(([k, i]) => {
    const m = MP[k], pl = plat(i), what = pl.mode === 'coins' ? COINS[i.coin] + ' on ' + pl.name : pl.name + ' ' + (i.type === 'silver' ? 'silver' : 'gold');
    const n = items.filter(x => mpKey(x) === k).length;
    return `<div class="mp-row"><label for="mp_${esc(k)}"><b class="m-title">${logo(i.platform === 'other' ? 'x' : i.platform, pl.name)}${esc(what)}</b><small>${n} ${n === 1 ? 'piece' : 'pieces'}${m ? ', set ' + esc(whenTxt(new Date(m.t))) : ', not set yet'}</small></label>
      <input id="mp_${esc(k)}" data-mp="${esc(k)}" inputmode="decimal" placeholder="RM/${pl.mode === 'coins' ? 'coin' : 'gram'}" value="${m ? esc(m.v) : ''}"></div>`;
  }).join('') + `<button class="btn btn-primary" id="mpSave">Save prices</button>`;
  $('mpSave').onclick = () => {
    let bad = false;
    document.querySelectorAll('[data-mp]').forEach(el => {
      const raw = el.value.trim(), x = parseFloat(raw.replace(/,/g, ''));
      if (raw === '') return;
      if (!(x > 0)) { bad = true; return; }
      if (!MP[el.dataset.mp] || MP[el.dataset.mp].v !== x) MP[el.dataset.mp] = { v: x, t: new Date().toISOString() };
    });
    if (bad) { toast('Enter prices above zero'); return; }
    saveMP(); render(); toast('Prices saved');
  };
}
function renderPlat() {
  renderTyped();
  $('platF').innerHTML = PLAT_F.map(([k, l]) => `<button type="button" data-f="${k}" aria-pressed="${k === platF}">${l}</button>`).join('');
  $('platHead').textContent = PLAT_F.find(f => f[0] === platF)[2];
  $('platSort').value = platSort;
  const rows = merch().filter(m => m.g === platF).slice();
  const by = { buy: (a, b) => (b.buy ?? -1) - (a.buy ?? -1), spread: (a, b) => (spread(a) ?? 99) - (spread(b) ?? 99), name: (a, b) => a.name.localeCompare(b.name) };
  rows.sort(platSort === 'fav' ? (a, b) => favs.has(b.id) - favs.has(a.id) : by[platSort]);
  $('platList').innerHTML = rows.map(m => {
    const sp = spread(m), today = m.t && m.t.toDateString() === NOW.toDateString();
    const old = m.stale || (m.t && (NOW - m.t) / 864e5 > (STALE[m.g] || 30));
    const when = m.t ? `<span class="m-when${old ? ' old' : ''}">${today ? ICON_OK : ICON_OLD}${esc(whenTxt(m.t))}</span>` : '';
    const badge = `<span class="m-badge${m.auto ? ' auto' : ''}">${esc(m.badge || (m.auto ? 'Automatic' : 'You type it'))}</span>`;
    const name = m.url ? `<a href="${esc(m.url)}" target="_blank" rel="noopener" style="color:inherit;text-decoration:none">${esc(m.name)}</a>` : esc(m.name);
    return `<div class="mrow" role="listitem"><div class="m-name"><b class="m-title">${logo(m.id, m.name)}<span>${name}</span></b><small>${esc(m.sub)}</small><span class="m-meta">${when}${badge}</span>${m.uses ? `<small>${esc(m.uses)}</small>` : ''}</div>
      <div class="m-num num">${mnum(m.sell, m.dp)}</div>
      <div class="m-num num">${mnum(m.buy, m.dp)}${sp != null ? `<small>${sp.toFixed(1)}%</small>` : ''}</div>
      <button class="star" data-fav="${m.id}" aria-pressed="${favs.has(m.id)}" aria-label="Star ${esc(m.name + ' ' + m.sub)}">${ICON_STAR.replace('<svg', `<svg fill="${favs.has(m.id) ? 'currentColor' : 'none'}"`)}</button></div>`;
  }).join('');
  $('platNote').textContent = PLAT_NOTE[platF];
}
$('platF').onclick = e => { const b = e.target.closest('[data-f]'); if (b) { platF = b.dataset.f; renderPlat(); } };
$('platSort').onchange = e => { platSort = e.target.value; renderPlat(); };
$('platList').onclick = e => { const b = e.target.closest('[data-fav]'); if (!b) return; const id = b.dataset.fav; favs.has(id) ? favs.delete(id) : favs.add(id); try { localStorage.setItem('harta-favs', JSON.stringify([...favs])); } catch {} renderPlat(); };
function setGain(m) { gainMode = m; try { localStorage.setItem('harta-gain', m); } catch {} render(); }

$('cards').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; render(); } };
$('strip').onclick = e => { const b = e.target.closest('.dot'); if (b) itemSheet(items.find(i => i.id == b.dataset.id)); };
$('list').onclick = e => { const b = e.target.closest('[data-id]'); if (b) itemSheet(items.find(i => i.id == b.dataset.id)); };
document.querySelector('.panel-head .seg').onclick = e => { const b = e.target.closest('[data-mode]'); if (b) setGain(b.dataset.mode); };
$('heroGain').onclick = () => setGain(gainMode === 'pct' ? 'rm' : 'pct');
$('flip').onclick = () => setGain(gainMode === 'pct' ? 'rm' : 'pct');
$('fab').onclick = openAdd; $('navAdd').onclick = openAdd;
$('gear').onclick = () => { close(); setView('plat'); };
// Tab bar: Home shows the balance, price banner and charts; Pieces shows the list.
function setView(v) {
  view = v;
  [['navDiary', 'home'], ['navPieces', 'pieces'], ['navPlat', 'plat']].forEach(([id, w]) => { if (w === v) $(id).setAttribute('aria-current', 'page'); else $(id).removeAttribute('aria-current'); });
  render(); window.scrollTo({ top: 0 });
}
$('navPlat').onclick = () => { close(); setView('plat'); };
$('navPieces').onclick = () => { close(); setView('pieces'); };
$('navBk').onclick = backup;
$('navDiary').onclick = () => { close(); setView('home'); };
$('eye').onclick = () => { hidden = !hidden; $('eye').setAttribute('aria-pressed', String(hidden)); $('eye').setAttribute('aria-label', hidden ? 'Show amounts' : 'Hide amounts'); render(); };
$('scrim').onclick = close;
document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
render();
// Check for a newer version of the app (GitHub Pages and home-screen apps can hold an old copy for a while).
// If index.html on the server points at a different app.js version, reload once to pick it up.
fetch('index.html', { cache: 'reload' }).then(r => r.text()).then(html => {
  const live = (html.match(/app\.js\?v=(\w+)/) || [])[1];
  const mine = (document.querySelector('script[src*="app.js"]').getAttribute('src').match(/v=(\w+)/) || [])[1];
  if (live && mine && live !== mine && !sessionStorage.getItem('harta-reloaded-' + live)) {
    sessionStorage.setItem('harta-reloaded-' + live, '1');
    location.reload();
  }
}).catch(() => {});
// Load today's prices (written by the daily GitHub Action) and draw again.
fetch('prices.json', { cache: 'no-cache' })
  .then(r => r.json())
  .then(d => {
    for (const [k, p] of Object.entries(d.prices || {})) P[k] = { ...p, t: new Date(p.t) };
    HIST = d.history || {};
    render();
  })
  .catch(() => toast('Prices could not load. Check your connection.'));
}
