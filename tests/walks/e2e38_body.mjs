// ================================================================ the request panel (design v32)
// A request opened from a list opens as a panel over it, ClickUp-style:
// the list stays underneath, the panel steps through the list's requests,
// and it closes with Escape. The other walks switch it off (harness).
const WHO = 'EMP-0410';
// Runs after the harness's own init script, so the panel is on here.
await ctx.addInitScript(() => { try { localStorage.removeItem('cu-no-taskmodal'); } catch {} });
await page.goto(`${BASE}/approvals?as=${WHO}`); await settle(4000);
const listUrl = page.url();
const first = page.locator('[data-testid="approval-list"] a[href*="/status/"]').first();
const title = (await first.innerText().catch(() => '')).trim();
ok('the queue lists requests to open', !!title, title);
await first.click();
await settle(3000);
const panel = page.locator('[role="dialog"].cu-taskmodal');
ok('a request opens as a panel over the queue, which stays where it was', (await panel.count()) === 1 && page.url() === listUrl, page.url());
const pText = await panel.innerText().catch(() => '');
ok('...showing the request: its title, steps and activity', pText.includes(title.split('\n')[0]) && /Approval steps/.test(pText) && /Activity/.test(pText), pText.slice(0, 300));
const next = panel.getByRole('button', { name: 'Next request' });
if (await next.count() && await next.isEnabled()) {
  const before = pText.slice(0, 200);
  await next.click(); await settle(2500);
  ok('...and steps on to the next request in the list', (await panel.innerText()).slice(0, 200) !== before);
}
await page.keyboard.press('Escape'); await settle(800);
ok('Escape closes it, leaving the queue', (await panel.count()) === 0 && page.url() === listUrl);

// The dashboard's Up next opens the panel too.
await page.goto(`${BASE}/?as=${WHO}`); await settle(4000);
const up = page.locator('section.dash-upnext .cu-click').first();
if (await up.count()) {
  await up.click(); await settle(3000);
  ok('Up next on the dashboard opens the request as a panel', (await panel.count()) === 1 && new URL(page.url()).pathname === '/');
  await page.keyboard.press('Escape'); await settle(500);
}

// A request's own address is still the full page.
const sid = (await one(`select ar.submission_id from public.approval_requests ar join public.form_submissions s on s.id = ar.submission_id
  where ar.tenant_id = $2 and ar.approver_user_id = $1 and ar.status = 'pending' and s.status = 'in_progress' limit 1`, [WHO, tenant]))?.submission_id;
// Already acting as WHO: no ?as= (switching again reissues the session mid-load).
await page.goto(`${BASE}/status/${sid}`); await settle(4000);
const heads = await page.locator('[data-testid="request-header"]').count();
ok('a request\'s address is still its full page', (await panel.count()) === 0 && heads >= 1, JSON.stringify({ sid, panel: await panel.count(), heads, text: (await text()).replace(/\s+/g, ' ').slice(-260) }));

ok('no page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
await browser.close(); await local.stop();
console.log(failures ? `\n${failures} FAILED` : '\nALL REQUEST PANEL CHECKS PASSED');
process.exit(failures ? 1 : 0);
