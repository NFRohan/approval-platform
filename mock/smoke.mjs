// =====================================================================
// Does the mock work? Opens it, visits every entry in its All screens
// menu, then walks the journeys that change data: submit a request,
// approve one, export the audit trail, download a record.
//
//   node mock/smoke.mjs [dist-mock/ams-mock.html | mock/.dist] [shots-dir]
// =====================================================================
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { extname, join } from 'node:path';

const target = process.argv[2] || 'dist-mock/ams-mock.html';
const SHOTS = process.argv[3];
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let url, srv;
if (target.endsWith('.html')) url = pathToFileURL(target).href;
else {
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
  srv = createServer(async (req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]);
    const p = join(target, u === '/' ? 'index.html' : u);
    try { const b = await readFile(p); res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(b); }
    catch { res.writeHead(404); res.end(); }
  }).listen(0);
  url = `http://127.0.0.1:${srv.address().port}/index.html`;
}

let failures = 0;
const ok = (label, cond, detail = '') => {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${!cond && detail ? '  — ' + String(detail).slice(0, 300) : ''}`);
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
const go = async (p) => { await page.evaluate((p) => { location.hash = '#' + p; }, p); await page.waitForTimeout(1300); };
const main = async () => (await page.innerText('body')).replace(/\s+/g, ' ');

const t0 = Date.now();
await page.goto(url);
const booted = await page.waitForFunction(() => !document.getElementById('mock-boot'), null, { timeout: 60000 }).then(() => true, () => false);
ok(`starts (${Date.now() - t0} ms)`, booted, booted ? '' : await page.textContent('#mock-boot-status'));
await page.waitForTimeout(1500);
ok('signed in as the administrator', /Farhana Sultana/.test(await main()) && /Setup|Administration/i.test(await main()));

// ---- every screen in the menu
const entries = await page.locator('#mock-list a').evaluateAll((as) => as.map((a) => [a.textContent, a.getAttribute('href').slice(1)]));
ok('the All screens menu lists the screens', entries.length > 40, entries.length);
for (const [label, path] of entries) {
  const before = errs.length;
  await go(path);
  const txt = await main();
  // The audit trail's staged API traffic logs a few "500 · internal error" calls on purpose.
  const bad = (path === '/admin/audit' ? /Something went wrong!|not signed in|Not available in the mock|Page not found|could not be loaded/i : /Something went wrong!|internal error|not signed in|Not available in the mock|Page not found|could not be loaded/i).exec(txt);
  ok(`${label}  (${path})`, !bad && errs.length === before, (bad?.[0] ?? '') + ' ' + errs.slice(before).join(' | '));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${label.replace(/\W+/g, '_')}.png` });
}

// ---- submit a request
await go('/forms');
await page.getByRole('link', { name: /Fill form/ }).or(page.getByRole('button', { name: /Fill form/ })).first().click();
await page.waitForTimeout(1500);
await page.locator('main select').first().selectOption('Annual');
for (const [lab, v] of [['From', '2026-12-14'], ['To', '2026-12-16']]) {
  const i = page.locator(`main input[aria-label="${lab}"]`); await i.click(); await i.fill(v); await page.keyboard.press('Tab');
}
await page.locator('main textarea').first().fill('Family wedding in Sylhet');
await page.getByRole('button', { name: /Submit request/ }).click();
await page.waitForTimeout(2500);
const ref = /(?:Reference\s*)?(AMS-\d{4}-\d{5})/.exec(await main())?.[1];
ok('a leave request is submitted and opens on its status page', page.url().includes('#/status/') && !!ref, page.url());
await go('/submissions');
ok('...and is listed under My Submissions', !!ref && (await main()).includes(ref));

// ---- a PDF record
const rec = await page.evaluate(async () => {
  const a = [...document.querySelectorAll('a')].find((x) => /#\/status\//.test(x.getAttribute('href') ?? ''));
  const sid = a?.getAttribute('href').split('/status/')[1];
  const r = await fetch('/records/' + sid);
  return { status: r.status, type: r.headers.get('content-type') };
});
ok('the approval record PDF is made in the page', rec.status === 200 && /pdf/.test(rec.type), JSON.stringify(rec));

// ---- approve
await go('/approvals');
const n0 = await page.getByRole('button', { name: /^Approve$/ }).count();
await page.getByRole('button', { name: /^Approve$/ }).first().click();
await page.waitForTimeout(2500);
const n1 = await page.getByRole('button', { name: /^Approve$/ }).count();
ok('approving takes the request off the queue', n0 > 0 && n1 === n0 - 1, `${n0} -> ${n1}`);

// ---- export
await go('/admin/audit');
const dl = page.waitForEvent('download', { timeout: 15000 }).catch(() => null);
await page.locator('a[href^="/exports/audit"]').first().click();
const file = await dl;
ok('the audit trail exports as a spreadsheet', !!file && /\.xlsx$/.test(file.suggestedFilename()), file?.suggestedFilename());

ok('no page errors along the way', errs.length === 0, errs.slice(0, 3).join(' | '));
await browser.close(); srv?.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL MOCK CHECKS PASSED');
process.exit(failures ? 1 : 0);
