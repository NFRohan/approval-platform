// ================================================================ a demonstration cast
// A focused demonstration (SOW v1.1's additions) needs a dozen of the
// twenty-odd people; the switcher offers that cast, the Roles page leaves
// out roles set aside. Nobody is removed.
await page.goto('about:blank'); await settle(800);
const CAST = ['EMP-0445', 'EMP-0800', 'EMP-0416', 'EMP-0415', 'EMP-0410', 'EMP-0312', 'EMP-0600', 'EMP-0830', 'EMP-0831', 'EMP-0832', 'EMP-0520'];
await db.query(`update public.tenants set persona_cast = $2 where id = $1`, [tenant, CAST]);
const everyone = (await one(`select count(*)::int n from public.employees where tenant_id = $1 and active`, [tenant])).n;

await page.goto(`${BASE}/abc?as=EMP-0830`); await settle(4000);
await page.getByRole('button', { name: 'Switch persona' }).click(); await settle(1200);
const offered = async () => (await page.locator('[role="menuitem"]').allInnerTexts()).filter((t) => !/Account and two-step/.test(t)).length;
ok(`the switcher offers the cast of ${CAST.length}, not all ${everyone}`, (await offered()) === CAST.length, String(await offered()));
const label = await page.locator('[data-testid="persona-everyone"]').innerText();
ok('...with a way to everyone else', label === `Show everyone (${everyone})`, label);
await page.locator('[data-testid="persona-everyone"]').click(); await settle(600);
ok('...which lists them all', (await offered()) === everyone, String(await offered()));
await page.keyboard.press('Escape'); await settle(400);

// Somebody outside the cast still acts in routes and can still be reached.
await page.goto(`${BASE}/approvals?as=EMP-1134`); await settle(3500);
ok('a person outside the cast is still there to act as', /Pending Approvals|Approvals/.test(await text()) && !/could not/i.test(await text()));

// Roles set aside are not listed, and grant nothing.
const role = (await one(`insert into public.roles (tenant_id, name, permissions, status) values ($1, 'QA set-aside role', array['audit.view'], 'archived') returning id`, [tenant])).id;
await db.query(`insert into public.employee_roles (tenant_id, employee_id, role_id) values ($1, 'EMP-2847', $2)`, [tenant, role]);
await page.goto(`${BASE}/admin/roles?as=EMP-0445`); await settle(4000);
ok('the Roles page leaves out an archived role', !(await text()).includes('QA set-aside role') && /System administrator/.test(await text()));
await page.goto(`${BASE}/activity?as=EMP-2847`); await settle(3000);
ok('...and holding it grants nothing', !/Activity Log/.test((await page.locator('aside, nav').first().innerText().catch(() => ''))));

await db.query(`update public.tenants set persona_cast = null where id = $1`, [tenant]);
ok('no page errors', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await browser.close(); await local.stop(); process.exit(failures ? 1 : 0);
