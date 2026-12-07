// ================================================================ areas switched off (src/lib/features.ts)
// The Notice Board and Movement Orders were SOW v1.0's; v1.1 drops them. Without the
// walks' cookie nobody can reach them: not in the sidebar, their pages go to the dashboard,
// and a notice's approval steps are out of the queue and its counts.
await ctx.addCookies([{ name: 'ams_show_hidden', value: '0', url: BASE }]);
await page.goto(`${BASE}/?as=EMP-0445`); await settle(3500);
const nav = await page.locator('nav[aria-label="Main"]').first().innerText();
ok('the sidebar offers neither the Notice Board nor Movement Orders', !/Notice Board|Movement Orders/.test(nav), nav.replace(/\s+/g, ' ').slice(0, 300));
for (const p of ['/notices', '/movement-orders']) {
  await page.goto(`${BASE}${p}?as=EMP-0445`); await settle(3500);
  ok(`${p} goes to the dashboard`, new URL(page.url()).pathname === '/', page.url());
}
await page.goto(`${BASE}/approvals?as=EMP-0445`); await settle(4000);
const noticeLinks = await page.locator('a[href*="/notices/"]').count();
ok('the queue lists no notice', noticeLinks === 0, String(noticeLinks));
ok('no page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
await browser.close(); await local.stop();
console.log(failures ? `\n${failures} FAILED` : '\nALL HIDDEN-AREA CHECKS PASSED');
process.exit(failures ? 1 : 0);
