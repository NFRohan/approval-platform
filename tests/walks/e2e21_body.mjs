// ================================================================ builder steps opened with no form
for (const p of ['/builder/approvers', '/builder/notifications']) {
  await page.goto(`${BASE}${p}?as=EMP-0445`);
  await settle(3000);
  const t = await text();
  ok(`${p} with no form says to choose one`, /Choose a form first/.test(t) && !/Something went wrong/.test(t), t.slice(0, 200));
  await shot(p.replace(/\//g, '_'));
}
await page.getByRole('link', { name: /Go to the form builder/ }).click();
await settle(2500);
ok('...and its link leads to the builder', new URL(page.url()).pathname === '/builder');
const f = await one(`select id from public.form_templates where tenant_id = $1 and status = 'published' order by name limit 1`, [tenant]);
for (const p of ['/builder/approvers', '/builder/notifications']) {
  await page.goto(`${BASE}${p}?templateId=${f.id}&as=EMP-0445`);
  await settle(3500);
  const t = await text();
  ok(`${p} with a form still opens it`, !/Choose a form first|Something went wrong/.test(t) && /Approver|Notif/i.test(t), t.slice(0, 200));
}
// A new form's settings (6 Dec: the panel was blank until Next and Back).
// Nothing is saved on opening, so the panel says why and offers the save.
await page.goto(`${BASE}/builder?as=EMP-0445`);
await settle(3000);
const cfg = page.getByRole('complementary', { name: 'Configuration' });
ok('a new form\'s settings say to save the draft first', /Save the draft to set up this form/.test(await cfg.innerText()), (await cfg.innerText()).slice(0, 200));
const before = (await one(`select count(*)::int n from public.form_templates where tenant_id = $1`, [tenant])).n;
await cfg.getByRole('button', { name: 'Save draft' }).click();
await page.waitForURL(/templateId=/, { timeout: 10000 }).catch(() => {});
await settle(2500);
ok('...and saving it opens them in place', /Who can raise it/.test(await cfg.innerText()), (await cfg.innerText()).slice(0, 200));
ok('...with one draft saved', (await one(`select count(*)::int n from public.form_templates where tenant_id = $1`, [tenant])).n === before + 1);

ok('no page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
await browser.close(); await local.stop();
console.log(failures ? `${failures} FAILED` : 'ALL BUILDER-STEP CHECKS PASSED');
process.exit(failures ? 1 : 0);
