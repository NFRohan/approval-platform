// ================================================================ the ABC Portal
// SOW v1.1 §2.1 "ABC Portal". It was built in pieces across five screens
// with nothing to call the portal; this is the one page that is.
await page.goto('about:blank'); await settle(800);
const LUBNA = 'EMP-0830';   // Compliance officer, one of the accessors

await page.goto(`${BASE}/abc?as=${LUBNA}`); await settle(4500);
const portal = page.locator('[data-testid="abc-portal"]');
ok('the ABC Portal opens', (await portal.count()) === 1, (await text()).slice(-400) + ' ' + pageErrors.join(' | '));
ok('...and the sidebar offers it', (await page.getByText('ABC Portal', { exact: true }).count()) >= 1);

const forms = await page.locator('[data-testid="abc-forms"]').innerText();
ok('it offers the three ABC forms', /Gift & Hospitality Declaration/.test(forms) && /Political & Charitable Donation/.test(forms) && /Advance Adjustment/.test(forms), forms.slice(0, 400));
ok('...each with its route: accessors, any two of three, then Finance by amount', /Compliance review \(any 2 of 3/.test(forms) && /Finance, by amount/.test(forms), forms.slice(0, 600));

const decl = await page.locator('[data-testid="abc-declarations"]').innerText().catch(() => '');
const gifts = (await one(`select count(*)::int n from public.form_submissions s join public.form_templates f on f.id = s.form_template_id
  where s.tenant_id = $1 and f.name = 'Gift & Hospitality Declaration' and s.status <> 'draft'`, [tenant])).n;
ok(`the declarations Compliance oversees are listed (${gifts} on record)`, gifts > 0 && /AMS-\d{4}-\d{5}/.test(decl), decl.slice(0, 300));

// What is waiting on Lubna as an accessor shows, or says there is none.
const waiting = (await one(`select count(*)::int n from public.approval_requests ar join public.form_submissions s on s.id = ar.submission_id
  join public.form_templates f on f.id = s.form_template_id where ar.tenant_id = $1 and ar.approver_user_id = $2 and ar.status in ('pending','clarification')
  and 'abc' = any(f.keywords)`, [tenant, LUBNA])).n;
ok(`what waits on her is shown (${waiting})`, waiting > 0
  ? (await page.locator('[data-testid="abc-mine"] a').count()) === waiting
  : (await page.locator('[data-testid="abc-mine-empty"]').count()) === 1);

// Raise goes to the form.
const gift = await formId('Gift & Hospitality Declaration');
await page.locator('[data-testid="abc-forms"] > div', { hasText: 'Gift & Hospitality Declaration' }).getByRole('link', { name: /Raise/ }).click();
await settle(3000);
ok('Raise opens the declaration form', page.url().includes(`/forms/${gift}`), page.url());

// The tracker link opens the ABC tracker itself, not the main one.
await page.goto(`${BASE}/abc?as=${LUBNA}`); await settle(4500);
await page.getByRole('link', { name: 'Open the ABC tracker →' }).click();
await settle(3500);
ok('the tracker link opens the ABC declarations tracker', /open=/.test(page.url()) && /ABC declarations/.test(await text()), page.url());

// It is Compliance's desk and the administrators': a requester declares
// from Available Forms and is not offered it.
await page.goto(`${BASE}/abc?as=EMP-2847`); await settle(4500);
ok('a requester is not offered the portal, and is pointed to Available Forms',
  (await page.getByText('ABC Portal', { exact: true }).count()) <= 1 // the page title only
  && (await page.locator('[data-testid="abc-portal"]').count()) === 0 && /is for Compliance and administrators/.test(await text()));
await page.goto(`${BASE}/forms?as=EMP-2847`); await settle(3500);
ok('...nor is it in their sidebar', (await page.getByText('ABC Portal', { exact: true }).count()) === 0);
// The system administrator is.
await page.goto(`${BASE}/abc?as=EMP-0445`); await settle(4500);
ok('the system administrator has it', (await page.locator('[data-testid="abc-portal"]').count()) === 1);

ok('no page errors', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await browser.close(); await local.stop(); process.exit(failures ? 1 : 0);
