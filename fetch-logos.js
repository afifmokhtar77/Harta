// fetch-logos.js
// Downloads each platform's official logo (the icon its own website publishes) into logos/.
// Run by hand from the Actions tab ("Fetch logos"); logos rarely change.
// Order tried: the site's apple-touch-icon / icon links, then /favicon.ico, then Google's copy of the site icon
// (used for sites that block GitHub's servers, like Maybank).

const fs = require('fs');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

// Platform id in the app -> its official website.
const SITES = {
  pg: 'https://publicgold.com.my/',
  bgd: 'https://www.bursamalaysia.com/',
  maybank: 'https://www.maybank2u.com.my/',
  luno: 'https://www.luno.com/',
  hata: 'https://www.hata.io/',
  versa: 'https://www.versa.com.my/',
  wahed: 'https://www.wahed.com/my'
};

const get = (url, ms = 20000) => fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(ms), redirect: 'follow' });

// Icon links on a page, biggest first (apple-touch-icon is usually 180px, the best for a list).
function iconLinks(html, base) {
  const out = [];
  for (const tag of html.match(/<link[^>]+>/gi) || []) {
    const rel = (tag.match(/rel=["']([^"']+)/i) || [])[1] || '';
    const href = (tag.match(/href=["']([^"']+)/i) || [])[1];
    if (!href || !/icon/i.test(rel)) continue;
    const size = +((tag.match(/sizes=["'](\d+)/i) || [])[1] || (/apple/i.test(rel) ? 180 : 32));
    out.push({ url: new URL(href, base).href, size });
  }
  return out.sort((a, b) => b.size - a.size);
}

// Pixel width of a PNG or ICO (largest icon inside), so the sharpest candidate wins. SVG counts as large.
function width(buf, ext) {
  if (ext === 'svg') return 1024;
  if (ext === 'png' && buf.length > 24) return buf.readUInt32BE(16);
  if (ext === 'ico' && buf.length > 6) { let w = 0; for (let k = 0; k < buf.readUInt16LE(4); k++) w = Math.max(w, buf[6 + 16 * k] || 256); return w; }
  return 64;
}
// Download one image; returns { buf, ext } or null if it is not a usable image.
async function image(url) {
  try {
    const r = await get(url);
    const type = r.headers.get('content-type') || '';
    if (!r.ok || !/image|octet-stream/.test(type)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 100) return null;
    // Trust the file's own bytes over its name: some sites serve a PNG as favicon.ico.
    if (buf.slice(1, 4).toString() === 'PNG') return { buf, ext: 'png' };
    const ext = /svg/.test(type) || url.endsWith('.svg') ? 'svg' : /png/.test(type) || url.endsWith('.png') ? 'png' : /jpe?g/.test(type) ? 'jpg' : /webp/.test(type) ? 'webp' : 'ico';
    return { buf, ext };
  } catch { return null; }
}

(async () => {
  fs.mkdirSync('logos', { recursive: true });
  const index = {};
  for (const [id, site] of Object.entries(SITES)) {
    for (const old of fs.readdirSync('logos').filter(f => f.startsWith(id + '.'))) fs.unlinkSync('logos/' + old);
    let tries = [], logoImgs = [];
    try {
      const r = await get(site);
      if (r.ok) {
        const html = await r.text();
        tries = iconLinks(html, r.url).map(x => x.url);
        // The site's own logo image(s): often a wide wordmark, so only used when the icon is tiny.
        for (const m of (html.match(/<img[^>]+src=["'][^"']*logo[^"']*["']/gi) || []).slice(0, 3)) logoImgs.push(new URL(m.match(/src=["']([^"']+)/i)[1], r.url).href);
      }
    } catch (e) { console.log(id, 'page:', e.message); }
    tries.push(new URL('/favicon.ico', site).href);
    tries.push(`https://www.google.com/s2/favicons?domain=${new URL(site).hostname}&sz=128`);
    let got = null, from = '';
    // Try every candidate and keep the sharpest (a tiny 16px favicon looks blurry in the list).
    const pick = async list => { for (const u of list) { const g = await image(u); if (g && (!got || width(g.buf, g.ext) > width(got.buf, got.ext))) { got = g; from = u; } } };
    await pick(tries);
    if (!got || width(got.buf, got.ext) < 48) await pick(logoImgs);
    if (!got) { console.log('FAIL', id); continue; }
    const file = `logos/${id}.${got.ext}`;
    fs.writeFileSync(file, got.buf);
    index[id] = { file, from };
    console.log('OK  ', id, file, width(got.buf, got.ext) + 'px', 'from', from);
  }
  fs.writeFileSync('logos/index.json', JSON.stringify(index, null, 2) + '\n');
})();
