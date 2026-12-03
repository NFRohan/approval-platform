// ================================================================ the ABC Portal
// SOW v1.1 §2.1 "ABC Portal". It was built in pieces across five screens
// with nothing to call the portal; this is the one page that is.
await page.goto('about:blank'); await settle(800);
const LUBNA = 'EMP-0830';   // Compliance officer, one of the accessors

await page.goto(`${BASE}/abc?as=${LUBNA}`); await settle(4500);
const portal = page.locator('[data-testid="abc-portal"]');
ok('the ABC Portal opens', (await portal.count()) === 1, (await text()).slice(-400) + ' ' + pageErrors.join(' | '));
ok('...and the sidebar offers it', (await page.getByText('ABC Portal', { exact: true }).count()) >= 1);

// The portal is in tabs: clearance first, the rest a click away.
const tab = async (name) => { await page.getByRole('tab', { name: new RegExp('^' + name) }).click(); await settle(400); };
await tab('Forms and routes');
const forms = await page.locator('[data-testid="abc-forms"]').innerText();
ok('Forms and routes lists the three ABC forms', /Gift & Hospitality Declaration/.test(forms) && /Political & Charitable Donation/.test(forms) && /Advance Adjustment/.test(forms), forms.slice(0, 400));
ok('...each with its route: accessors, any two of three, then Finance by amount', /Compliance review\W+any 2 of 3/.test(forms) && /Finance, by amount/.test(forms), forms.slice(0, 600));

await tab('Declarations');
const decl = await page.locator('[data-testid="abc-declarations"]').innerText().catch(() => '');
const gifts = (await one(`select count(*)::int n from public.form_submissions s join public.form_templates f on f.id = s.form_template_id
  where s.tenant_id = $1 and f.name = 'Gift & Hospitality Declaration' and s.status <> 'draft'`, [tenant])).n;
ok(`the declarations Compliance oversees are listed (${gifts} on record)`, gifts > 0 && /AMS-\d{4}-\d{5}/.test(decl), decl.slice(0, 300));

// Three declarations for one counterparty, spelled three ways, by three
// people; raised the way the form raises them, so the chain is real.
const gift = await formId('Gift & Hospitality Declaration');
const declare = async (who, party, value) => {
  await db.query('begin');
  await db.query(`select set_config('app.tenant_id', $1, true), set_config('app.employee_id', $2, true), set_config('app.role', 'admin', true)`, [tenant, who]);
  const s = (await db.query(`insert into public.form_submissions (tenant_id, form_template_id, submitted_by, status) values ($1, $2, $3, 'submitted') returning id, ref_number`, [tenant, gift, who])).rows[0];
  for (const [k, v] of [['Declaration type', 'Hospitality received'], ['Counterparty', party], ['Event date', '2026-11-20'], ['Value', String(value)], ['Reference number', 'QA-' + value]]) {
    await db.query(`insert into public.submission_values (tenant_id, submission_id, field_name, value) values ($1, $2, $3, $4)`, [tenant, s.id, k, v]);
  }
  await db.query(`select public.build_approval_chain('form_submission', $1, $2)`, [s.id, gift]);
  await db.query('commit');
  return s;
};
const d1 = await declare('EMP-2847', 'Northgate Logistics Ltd.', 12000);
const d2 = await declare('EMP-3120', 'Northgate Logistics', 18500);
const d3 = await declare('EMP-1134', 'NORTHGATE LOGISTICS', 9000);
// Each goes to the line manager first; past that, to the accessors.
for (const d of [d1, d2]) {
  for (let i = 0; i < 3; i++) {
    const r = await one(`select approver_user_id a from public.approval_requests where submission_id = $1 and status = 'pending' order by step_index limit 1`, [d.id]);
    const accessors = await one(`select count(*)::int n from public.approval_requests where submission_id = $1 and status = 'pending' and stage_label = 'Compliance review'`, [d.id]);
    if (!r || accessors.n > 0) break;
    await approveAs(r.a, d.id);
  }
}
// One accessor (Kamal) has already cleared d1.
await approveAs('EMP-0831', d1.id);

await page.goto(`${BASE}/abc?as=${LUBNA}`); await settle(5000);
await shot('s34-abc-portal');
const clr = await page.locator('[data-testid="abc-clearance"]').innerText().catch(() => '');
const row1 = page.locator('[data-testid="abc-clearance"] tr', { hasText: d1.ref_number });
ok('Awaiting clearance lists declarations at the accessors, with what they are about', clr.includes(d1.ref_number) && clr.includes(d2.ref_number) && /Northgate Logistics/.test(clr) && /BDT 12,000/.test(clr), clr.slice(0, 500));
ok('...one accessor cleared: "1/2", with who', /1\/2/.test(await row1.innerText()) && (await row1.innerText()).includes((await one(`select split_part(name, ' ', 1) n from public.employees where tenant_id = $1 and employee_id = 'EMP-0831'`, [tenant])).n), await row1.innerText().catch(() => ''));
ok('...none cleared yet: "0/2"', /0\/2/.test(await page.locator('[data-testid="abc-clearance"] tr', { hasText: d2.ref_number }).innerText()));
ok('...and Lubna can clear it from here', (await row1.getByRole('link', { name: 'Clear it' }).count()) === 1);
ok('...the one still with its line manager is not at clearance yet', !clr.includes(d3.ref_number));
const way = await page.locator('[data-testid="abc-on-the-way"]').innerText().catch(() => '');
ok('...but is listed as on its way to the accessors, with whom it is now', way.includes(d3.ref_number), way);

await tab('Repeat counterparties');
const rep = await page.locator('[data-testid="abc-repeats"]').innerText().catch(() => '');
const northgate = (await one(`select count(*)::int n from public.submission_values v join public.form_submissions s on s.id = v.submission_id
  where s.tenant_id = $1 and s.status <> 'draft' and v.field_name = 'Counterparty' and lower(v.value) like 'northgate logistics%'`, [tenant])).n;
ok(`Repeat counterparties finds one party spelled three ways (${northgate} declarations), named as most spell it`, /Northgate Logistics/.test(rep) && !/NORTHGATE/.test(rep) && new RegExp(`${northgate} declarations`).test(rep) && northgate >= 3, rep.slice(0, 400));
await page.locator('[data-testid="abc-repeats"] a', { hasText: 'Northgate' }).first().click();
await settle(4000);
const trk = await text();
ok('...and opens the ABC tracker searched for it', /open=/.test(page.url()) && /q=/.test(page.url()) && trk.includes(d1.ref_number) && trk.includes(d2.ref_number), page.url());

// "Track the time taken at each approval stage": the request page says
// how long each step took, and how long the open ones have been waiting.
await page.goto(`${BASE}/status/${d1.id}?as=${LUBNA}`); await settle(4500);
const took = await page.locator('[data-testid="step-took"]').allInnerTexts();
ok('the request page shows the time each stage took, and how long the open ones have waited',
  took.some((t) => /^Took /.test(t)) && took.some((t) => /^With them /.test(t)), JSON.stringify(took));

// The donation form can be found by its own reference number too.
ok('the donation form asks for a reference number, after its date', (await one(`select string_agg(field_name, ' | ' order by order_index) f from public.form_fields
  where form_template_id = $1`, [await formId('Political & Charitable Donation')])).f.includes('Date of donation | Reference number'));

// Find a declaration: by reference, then by date raised.
await page.goto(`${BASE}/abc?as=${LUBNA}`); await settle(5000);
await page.getByLabel('Find a declaration').fill(d2.ref_number);
await page.getByLabel('Find a declaration').press('Enter');
await settle(4000);
const found = await text();
ok('Find a declaration by reference opens the tracker on it', /q=/.test(page.url()) && found.includes(d2.ref_number) && !found.includes(d1.ref_number), page.url());
await page.goto(`${BASE}/abc?as=${LUBNA}`); await settle(5000);
// Dhaka's day, as the app files them: between midnight and 6 AM there, UTC is still yesterday.
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
await page.getByRole('button', { name: 'Date filters' }).click();
await page.getByLabel('From date').fill(today);
await page.getByLabel('To date').fill(today);
await page.getByRole('button', { name: 'Find', exact: true }).click();
await settle(4000);
ok('...or by the dates it was raised', /from=/.test(page.url()) && /to=/.test(page.url()) && (await text()).includes(d3.ref_number), page.url());

// The tracker link opens the ABC tracker itself, not the main one.
await page.goto(`${BASE}/abc?as=${LUBNA}`); await settle(4500);
await tab('Declarations');
// The redesign keeps the portal's links in the "ABC tools" menu.
await page.getByRole('button', { name: 'ABC tools' }).click();
await settle(400);
await page.getByRole('link', { name: 'Open tracker' }).click();
await settle(3500);
ok('the tracker link opens the ABC declarations tracker', /open=/.test(page.url()) && /ABC declarations/.test(await text()), page.url());

// It is Compliance's desk and the administrators': a requester declares
// from Available Forms and is not offered it.
await page.goto(`${BASE}/abc?as=EMP-2847`); await settle(4500);
ok('a requester is not offered the portal, and is pointed to Available Forms',
  (await page.locator('[data-testid="abc-portal"]').count()) === 0 && /is for Compliance and administrators/.test(await text()));
await page.goto(`${BASE}/forms?as=EMP-2847`); await settle(3500);
ok('...nor is it in their sidebar', (await page.getByText('ABC Portal', { exact: true }).count()) === 0);
// The system administrator is.
await page.goto(`${BASE}/abc?as=EMP-0445`); await settle(4500);
ok('the system administrator has it', (await page.locator('[data-testid="abc-portal"]').count()) === 1);

ok('no page errors', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await browser.close(); await local.stop(); process.exit(failures ? 1 : 0);
