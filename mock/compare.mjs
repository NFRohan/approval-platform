// =====================================================================
// Ours against the design, screen by screen.
//
// Opens the designer's file (dist-mock/AMS UPDATED.html) and a build of
// our mock made from the same data, takes the same screens in both and
// writes, per screen: design.png, ours.png, diff.png (differing pixels in
// red over a faded copy of ours) and the share of pixels that differ.
//
//   MOCK_OUT=mock/.dist-cmp MOCK_DATA=mock/.cmp/data npx vite build --config mock/vite.config.mjs
//   node mock/compare.mjs <dist dir> <out dir> <path> [<path> ...]
//
// A path is a route ("/approvals", "/status/<id>") or "menu:<label>" for
// an entry of the All screens menu, which resolves to the same record in
// both (they share the data). Add "@full" to a path for the full page,
// "@phone" for a phone-width view. UNCLIP=1 lets inner scrolling panes grow, so
// @full captures the whole page rather than the first 900px. CLICK=<text> clicks a button or link
// with that text first, to compare a dialog or a second tab.
// =====================================================================
import { chromium } from 'playwright';
import sharp from 'sharp';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../', import.meta.url));
const [dist, out, ...paths] = process.argv.slice(2);
if (!dist || !out || !paths.length) { console.error('usage: node mock/compare.mjs <dist dir> <out dir> <path>...'); process.exit(2); }
mkdirSync(out, { recursive: true });
// DESIGN_FILE: another design file to compare against (default: the first redesign).
const DESIGN = pathToFileURL(process.env.DESIGN_FILE ? join(REPO, process.env.DESIGN_FILE) : join(REPO, 'dist-mock', 'AMS UPDATED.html')).href;

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
const srv = createServer(async (req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const p = join(dist, u === '/' ? 'index.html' : u);
  try { const b = await readFile(p); res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
}).listen(0);
const OURS = `http://127.0.0.1:${srv.address().port}/index.html`;

const browser = await chromium.launch();
async function open(url, phone) {
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  // The same clock in both, so "2 days ago" and "overdue" read alike.
  await page.clock.install({ time: new Date('2026-12-03T10:00:00+06:00') }).catch(() => {});
  await page.goto(url);
  await page.waitForFunction(() => !document.getElementById('mock-boot'), null, { timeout: 90000 });
  await page.waitForTimeout(1200);
  return page;
}
async function go(page, path) {
  if (path.startsWith('menu:')) {
    const label = path.slice(5);
    const href = await page.locator('#mock-list a').evaluateAll((as, l) => as.find((a) => a.textContent.trim() === l)?.getAttribute('href'), label);
    if (!href) throw new Error('no menu entry ' + label);
    path = href.slice(1);
  }
  await page.evaluate((p) => { location.hash = '#' + p; }, path);
  await page.waitForTimeout(2200);
  if (process.env.CLICK) {
    await page.getByRole('button', { name: process.env.CLICK }).or(page.getByRole('link', { name: process.env.CLICK })).or(page.getByRole('tab', { name: process.env.CLICK })).first().click().catch(() => {});
    await page.waitForTimeout(1200);
  }
  if (process.env.UNCLIP) await page.evaluate(() => { for (const el of document.querySelectorAll('*')) { const cs = getComputedStyle(el); if (/(auto|scroll|hidden)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 4 && el.clientHeight > 300) { el.style.overflow = 'visible'; el.style.height = 'auto'; el.style.maxHeight = 'none'; } } document.documentElement.style.height = 'auto'; document.body.style.height = 'auto'; for (const el of document.querySelectorAll('.h-screen,[class*=h-dvh],[class*=min-h-screen]')) { el.style.height = 'auto'; } }), await page.waitForTimeout(300);
  // The mock's own menu button is not part of the design.
  await page.evaluate(() => { const b = document.getElementById('mock-bar'); if (b) b.style.display = 'none'; });
}

const pages = {};
for (const raw of paths) {
  const [path, ...flags] = raw.split('@');
  const full = flags.includes('full'), phone = flags.includes('phone');
  const key = phone ? 'phone' : 'desk';
  pages[key] ??= { d: await open(DESIGN, phone), o: await open(OURS, phone) };
  const { d, o } = pages[key];
  const name = (path.replace(/^menu:/, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'home') + (phone ? '_phone' : '') + (full ? '_full' : '') + (process.env.CLICK ? '_' + process.env.CLICK.replace(/\W+/g, '_') : '');
  await go(d, path); await go(o, path);
  const a = await d.screenshot({ fullPage: full });
  const b = await o.screenshot({ fullPage: full });
  writeFileSync(join(out, name + '.design.png'), a);
  writeFileSync(join(out, name + '.ours.png'), b);
  const ma = await sharp(a).metadata(), mb = await sharp(b).metadata();
  const w = Math.min(ma.width, mb.width), h = Math.min(ma.height, mb.height);
  const ra = await sharp(a).extract({ left: 0, top: 0, width: w, height: h }).ensureAlpha().raw().toBuffer();
  const rb = await sharp(b).extract({ left: 0, top: 0, width: w, height: h }).ensureAlpha().raw().toBuffer();
  const diff = Buffer.alloc(w * h * 4);
  let n = 0;
  for (let i = 0; i < w * h; i++) {
    const j = i * 4;
    const dd = Math.abs(ra[j] - rb[j]) + Math.abs(ra[j + 1] - rb[j + 1]) + Math.abs(ra[j + 2] - rb[j + 2]);
    if (dd > 30) { n++; diff[j] = 230; diff[j + 1] = 30; diff[j + 2] = 30; diff[j + 3] = 255; }
    else { diff[j] = 255 - (255 - rb[j]) * 0.25; diff[j + 1] = 255 - (255 - rb[j + 1]) * 0.25; diff[j + 2] = 255 - (255 - rb[j + 2]) * 0.25; diff[j + 3] = 255; }
  }
  await sharp(diff, { raw: { width: w, height: h, channels: 4 } }).png().toFile(join(out, name + '.diff.png'));
  const pct = (100 * n / (w * h)).toFixed(2);
  console.log(`${pct.padStart(6)}% differ  ${name}${ma.height !== mb.height ? `  (heights ${ma.height} vs ${mb.height})` : ''}`);
}
await browser.close(); srv.close();
