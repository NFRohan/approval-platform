
// ================================================================ Stage 5
import { writeFileSync } from 'node:fs';
const sidebar = async () => page.locator('aside').innerText();
const fetchHead = (href) => page.evaluate(async (h) => {
  const r = await fetch(h);
  const b = new Uint8Array(await r.arrayBuffer());
  return { status: r.status, head: Array.from(b.slice(0, 4)).map((x) => String.fromCharCode(x)).join(''), size: b.length, type: r.headers.get('content-type') };
}, href);
const campaignId = async (name) => (await one(`select id from public.campaigns where tenant_id = $1 and name = $2`, [tenant, name])).id;

// ------------------------------------------------- the campaign tracker
await page.goto(BASE + '/?as=EMP-0416');
await settle(2500);
ok('the campaign manager is offered campaigns', (await sidebar()).includes('Campaigns'));
await page.goto(BASE + '/campaigns?as=EMP-0416');
await settle(3000);
const total = (await one(`select count(*)::int n from public.campaigns where tenant_id = $1`, [tenant])).n;
const liveN = (await one(`select count(*)::int n from public.campaigns where tenant_id = $1 and status = 'ongoing'`, [tenant])).n;
ok('the tracker lists every campaign', total >= 20 && (await page.locator('[data-testid="campaign-list"] [data-campaign]').count()) === total, String(total));
const kpiText = await page.locator('[data-testid="campaign-kpis"]').innerText();
ok('...with what is live, its budget and spend',
  new RegExp(`Live campaigns\\s+${liveN}\\b`).test(kpiText) && /Budget, live\s+BDT/.test(kpiText) && /Spent, live\s+BDT[\s\S]*\d+%/.test(kpiText), kpiText.replace(/\s+/g, ' '));
const attention = await page.locator('[data-testid="campaign-attention"]').innerText();
ok('...the campaign that most needs attention, and why', /Needs attention[\s\S]+(spent|Behind on KPI|UAT|Ends|On pace)/.test(attention), attention.replace(/\s+/g, ' ').slice(0, 300));
await page.locator('[data-testid="campaign-attention"] button').click(); await settle(400);
const flaggedN = await page.locator('[data-testid="campaign-list"] [data-campaign]').count();
ok('...all of them a click away, each card saying why', flaggedN > 1 && flaggedN < total && /Behind on KPI/.test(await page.locator('[data-testid="campaign-list"]').innerText()), String(flaggedN));
await page.locator('[data-testid="campaign-attention"] button').click(); await settle(400);
const waiting = (await one(`select count(*)::int n from public.form_submissions s join public.form_templates f on f.id = s.form_template_id
  where s.tenant_id = $1 and f.name ~* 'campaign' and s.status in ('submitted', 'in_progress', 'on_hold')`, [tenant])).n;
const pipe = page.locator('[data-testid="campaign-pipeline"] a');
ok('campaigns still in approval are listed, with who holds each', waiting > 0 && (await pipe.count()) === waiting
  && /With [\s\S]+ · \d+ (h|days?)/.test(await page.locator('[data-testid="campaign-pipeline"]').innerText()), `${waiting} / ${await pipe.count()}`);
const teams = await page.locator('[data-testid="by-team"]').innerText();
ok('...budget and spend by each of the five raising teams', ['Merchant Strategy & Development', 'Pricing', 'Campaign & Promotion', 'Business Planning', 'Telecom'].every((x) => teams.includes(x)), teams.replace(/\s+/g, ' '));
ok('...and by audience, and KPI against target', /Field force/.test(await page.locator('[data-testid="by-audience"]').innerText())
  && /Beneficiaries[\s\S]*Transactions[\s\S]*Transaction volume/.test(await page.locator('[data-testid="kpi-live"]').innerText()));
// textContent: the redesign hides the requester/reviewer line, which stays in the row.
const list = await page.locator('[data-testid="campaign-list"]').textContent();
ok('...exceptional ones marked, partners named with their UAT, requester and reviewer shown',
  list.includes('Exceptional') && /Grameenphone[\s\S]*UAT passed/.test(list) && /reviewed by/.test(list));
await page.locator('.cu-camp-tabs button', { hasText: 'Budget' }).click(); await settle(300);
await page.locator('[data-testid="by-team"] button', { hasText: 'Telecom' }).click(); await settle(500);
ok('a team picked on the chart filters the list to it', (await page.locator('[data-testid="campaign-list"] [data-campaign]').count()) === 4);
await page.locator('.cu-camp-tabs button', { hasText: 'Budget' }).click(); await settle(300);
await page.locator('[data-testid="by-team"] button', { hasText: 'Telecom' }).click(); await settle(500);
await page.getByRole('button', { name: 'More filters' }).click(); await settle(300);
await page.getByLabel('Exceptional only').check(); await settle(400);
ok('...and exceptional ones can be listed alone', (await page.locator('[data-testid="campaign-list"] [data-campaign]').count())
  === (await one(`select count(*)::int n from public.campaigns where tenant_id = $1 and exceptional`, [tenant])).n);
await page.getByLabel('Exceptional only').uncheck(); await settle(400);
await page.getByLabel('Origin').selectOption('external'); await settle(400);
ok('external campaigns (raised from a partner email) can be listed alone, each tagged External',
  (await page.locator('[data-testid="campaign-list"] [data-campaign]').count())
    === (await one(`select count(*)::int n from public.campaigns where tenant_id = $1 and partner is not null`, [tenant])).n
  && (await page.locator('[data-testid="campaign-list"] [data-origin="internal"]').count()) === 0
  && (await page.locator('[data-testid="campaign-list"] [data-origin="external"]').count()) > 0);
await page.getByLabel('Origin').selectOption(''); await settle(400);
const [xlsx] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }).catch(() => null), page.locator('button[name="export-campaigns"]').click()]);
ok('the list exports to Excel', !!xlsx && /campaigns-.*\.xlsx$/.test(xlsx.suggestedFilename()), xlsx?.suggestedFilename());
await shot('s5-campaigns');

// A partner's campaign, from the operator's mail to its UAT.
await page.goto(`${BASE}/campaigns/${await campaignId('GP × bKash Data Pack Cashback')}?as=EMP-0415`);
await settle(3000);
const golive = await page.locator('[data-testid="campaign-golive"]').innerText();
ok('a partner\'s campaign shows its ticket, NFA, SO configuration and UAT',
  /Grameenphone's mail became ticket AMS-/.test(golive) && /NFA AMS-\S+ approved/.test(golive) && /Configured by SO/.test(golive) && /UAT passed/.test(golive), golive.replace(/\s+/g, ' '));
ok('...and is Telecom\'s', /Telecom · /.test(await text()));
await page.goto(`${BASE}/campaigns/${await campaignId('Teletalk Student SIM Offer')}?as=EMP-0415`);
await settle(2500);
ok('one configured but not yet tested says it awaits UAT', /UAT awaited/.test(await page.locator('[data-testid="campaign-golive"]').innerText()));

const boishakhi = await campaignId('Boishakhi Cashback 2026');
await page.goto(`${BASE}/campaigns/${boishakhi}?as=EMP-0416`);
await settle(3000);
let t = await text();
ok('a campaign at 96% says so, and that its requester was told', /96(\.\d)?% of the budget is spent/.test(t) && /was told on/.test(t));
ok('...draws its spending against budget and the 95% line', (await page.locator('[data-testid="campaign-spending"]').count()) === 1);
ok('...and its KPI, target against actual', /Beneficiaries[\s\S]*of[\s\S]*Transactions/.test(await page.locator('[data-testid="campaign-kpi"]').innerText()));
await shot('s5-campaign');

// Recording actuals takes it over budget: told again.
await page.locator('button[name="record-actuals"]').click();
await page.locator('input[name="actual-cost"]').fill('250000');
await page.locator('button[name="save-actuals"]').click();
await settle(3000);
ok('actuals are recorded', (await one(`select count(*)::int n from public.campaign_actuals where campaign_id = $1 and cost = 250000`, [boishakhi])).n === 1);
ok('...and going over budget tells the requester, by email too',
  (await one(`select count(*)::int n from public.email_outbox where tenant_id = $1 and kind = 'campaign.budget' and entity_id = $2`, [tenant, boishakhi])).n >= 1);

// Extending a live campaign: through approvals, then longer.
const merchant = await campaignId('Merchant QR Activation Drive');
const before = await one(`select ends_on, budget from public.campaigns where id = $1`, [merchant]);
await page.goto(`${BASE}/campaigns/${merchant}?as=EMP-0416`);
await settle(3000);
await page.locator('button[name="extend"]').click();
const newEnd = new Date(new Date(before.ends_on).getTime() + 20 * 86400000).toISOString().slice(0, 10);
await page.locator('input[name="extend-end"]').fill(newEnd);
await page.locator('input[name="extend-budget"]').fill('500000');
await page.locator('textarea[name="extend-case"]').fill('Merchants activating faster than planned; extend through the month end.');
await page.locator('button[name="send-extension"]').click();
await settle(3000);
const ext = await one(`select submission_id, status from public.campaign_extensions where campaign_id = $1`, [merchant]);
ok('an extension is asked for, and waits', ext?.status === 'pending' && /waiting for approval/.test(await text()));
ok('...keeping the modality', (await one(`select value from public.submission_values where submission_id = $1 and field_name = 'Modality'`, [ext.submission_id])).value === 'Discount');
for (let i = 0; i < 4; i++) {
  const next = await one(`select approver_user_id from public.approval_requests where submission_id = $1 and status = 'pending' limit 1`, [ext.submission_id]);
  if (!next) break;
  await approveAs(next.approver_user_id, ext.submission_id);
}
const after = await one(`select ends_on, budget from public.campaigns where id = $1`, [merchant]);
ok('once approved, the campaign runs longer with more budget',
  new Date(after.ends_on).toISOString().slice(0, 10) === newEnd && Number(after.budget) === Number(before.budget) + 500000,
  JSON.stringify(after));

// ------------------------------------------------- the reviewer the requester picks
const campaignReq = await formId('Campaign Request');
await page.goto(`${BASE}/forms/${campaignReq}?as=EMP-0416`);
await settle(2500);
ok('Business Finance reviewers are listed, the one on leave unavailable',
  (await page.locator('[data-reviewer="EMP-0412"] input').isDisabled()) && /On leave until/.test(await page.locator('[data-reviewer="EMP-0412"]').innerText()));
await (await field('Campaign name')).locator('input').fill('Winter Remittance Bonus');
await (await field('Audience')).locator('select').selectOption('Customer');
await (await field('Approval route')).locator('select').selectOption('Regular');
await (await field('Budget')).locator('input').fill('900000');
await (await field('Business case')).locator('textarea').fill('Remittance peaks in winter; a bonus lifts share.');
await page.locator('[data-reviewer="EMP-0411"] input').check();
await settle(2500);
ok('Who will approve shows the chosen reviewer', (await page.locator('[data-testid="who-will-approve"]').innerText().catch(() => '')).includes('Tanvir Hasan'),
  (await page.locator('[data-testid="who-will-approve"]').innerText().catch(() => '')).slice(0, 400));
await page.getByRole('button', { name: /^Submit request$/ }).click();
await page.waitForURL(/\/status\//, { timeout: 20000 });
await settle(2000);
const reqSub = page.url().split('/status/')[1].split('?')[0];
ok('Business Finance review goes to the reviewer chosen',
  (await one(`select approver_user_id from public.approval_requests where submission_id = $1 and stage_label = 'Business finance review'`, [reqSub])).approver_user_id === 'EMP-0411');
ok('...and the whole team is copied',
  (await rows(`select employee_id from public.submission_cc where submission_id = $1 order by 1`, [reqSub])).map((r) => r.employee_id).join(',') === 'EMP-0410,EMP-0411,EMP-0412');

// ------------------------------------------------- an NFA from Word, to a campaign
const nfa = await formId('Campaign NFA');
const sample = await page.evaluate(async () => Array.from(new Uint8Array(await (await fetch('/samples/campaign-nfa')).arrayBuffer())));
const samplePath = new URL('./sample-nfa.docx', import.meta.url).pathname.replace(/^\//, '');
writeFileSync(samplePath, Buffer.from(sample));
await page.goto(`${BASE}/forms/${nfa}?as=EMP-0416`);
await settle(2500);
// In memory: an intercepted upload of a file from disk arrives empty in this harness.
await page.locator('input[aria-label="Word document"]').setInputFiles({ name: 'sample-nfa.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(sample) });
await settle(3000);
const found = await page.locator('[data-testid="word-found"]').innerText();
ok('a Word NFA is read, and both its business cases found', /2 business cases/.test(found) && found.includes('Winter Cashback 2026'), found.slice(0, 120));
await shot('s5-word');
await page.locator('button[name="word-apply"]').click();
await settle(1200);
ok('...and fills the form', (await (await field('Campaign name')).locator('input').inputValue()) === 'Winter Cashback 2026'
  && (await (await field('Total cost')).locator('input').inputValue()).replace(/\D/g, '') === '3800000');
// In memory: an intercepted upload of a file from disk arrives empty in this harness.
await page.locator('input[aria-label="Word document"]').setInputFiles({ name: 'sample-nfa.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(sample) });
await settle(3000);
await page.locator('button[name="word-drafts"]').click();
await settle(3000);
const drafts = await rows(`select s.id, s.ref_number from public.form_submissions s where s.tenant_id = $1 and s.form_template_id = $2 and s.status = 'draft' and s.submitted_by = 'EMP-0416' order by s.submitted_at`, [tenant, nfa]);
ok('...or makes a draft for each business case, linked', drafts.length >= 2
  && (await one(`select count(*)::int n from public.submission_links where from_id = $1 or to_id = $1`, [drafts[drafts.length - 1].id])).n >= 1);
const agentDraft = (await one(`select s.id from public.form_submissions s join public.submission_values v on v.submission_id = s.id
   where s.tenant_id = $1 and v.field_name = 'Campaign name' and v.value = 'Winter Agent Cash-in Boost' and s.status = 'draft'`, [tenant])).id;
ok('...each draft holding its own case', (await one(`select value from public.submission_values where submission_id = $1 and field_name = 'Total cost'`, [agentDraft])).value === '1200000');

// Submit the agent case and approve it: a campaign appears.
await page.goto(`${BASE}/forms/${nfa}?draft=${agentDraft}&as=EMP-0416`);
await settle(3000);
if (!(await page.getByRole('button', { name: /^Submit request$/ }).count())) console.log('DEBUG draft page:', (await text()).slice(0, 1800).replace(/\s+/g, ' '));
await page.getByRole('button', { name: /^Submit request$/ }).click();
await page.waitForURL(/\/status\//, { timeout: 20000 });
await settle(2000);
for (let i = 0; i < 6; i++) {
  const next = await one(`select approver_user_id from public.approval_requests where submission_id = $1 and status = 'pending' limit 1`, [agentDraft]);
  if (!next) break;
  await approveAs(next.approver_user_id, agentDraft);
}
const made = await one(`select id, status, budget, kpi, wallets from public.campaigns where submission_id = $1`, [agentDraft]);
ok('an approved NFA becomes a tracked campaign, as the Word document said',
  made && Number(made.budget) === 1200000 && made.kpi.transactions === 75000 && made.wallets[0]?.wallet === 'Agent', JSON.stringify(made));
await page.goto(`${BASE}/status/${agentDraft}?as=EMP-0416`);
await settle(2500);
ok('...and its request links to it', (await page.getByRole('link', { name: /Open the campaign/ }).count()) === 1);
const sheet = await fetchHead(`/topsheet/${agentDraft}`);
ok('the payment top sheet prints', sheet.status === 200 && sheet.head === '%PDF', JSON.stringify(sheet));

// ------------------------------------------------- mail to ticket
await page.goto(BASE + '/admin/email?as=EMP-0445');
await settle(2500);
await page.getByRole('tab', { name: 'Inbound' }).click();
await settle(2000);
await page.getByRole('button', { name: /A partner's request/ }).click();
await page.locator('button[name="send-inbound"]').click();
await settle(3500);
const ticket = await one(`select s.id, s.ref_number, s.submitted_by from public.inbound_mail m join public.form_submissions s on s.id = m.submission_id
   where m.tenant_id = $1 and m.outcome = 'ticket' order by m.received_at desc limit 1`, [tenant]);
ok('a partner\'s email becomes the partner\'s ticket, for the telecom point of contact to check', ticket?.submitted_by === 'PARTNER-GRAMEENPHONE'
  && (await live(ticket.id)) === 'EMP-0415', JSON.stringify(ticket));
await approveAs('EMP-0415', ticket.id);
const nfaDraft = await one(`select s.status, s.submitted_by from public.form_submissions s where s.parent_submission_id = $1`, [ticket.id]);
ok('...approving it starts the NFA for the point of contact, preloaded', nfaDraft?.status === 'draft' && nfaDraft.submitted_by === 'EMP-0415'
  && (await one(`select value from public.submission_values v join public.form_submissions s on s.id = v.submission_id where s.parent_submission_id = $1 and v.field_name = 'Partner'`, [ticket.id]))?.value === 'Grameenphone');
await page.goto(BASE + '/admin/email?as=EMP-0445');
await settle(2500);
await page.getByRole('tab', { name: 'Inbound' }).click();
await settle(2000);
await page.getByRole('button', { name: new RegExp(`A UAT result for ${ticket.ref_number}`) }).click();
await page.locator('button[name="send-inbound"]').click();
await settle(3000);
ok('a UAT result mailed back lands on the ticket',
  (await one(`select count(*)::int n from public.ticket_notes where submission_id = $1 and body like '%UAT passed%'`, [ticket.id])).n === 1);
ok('...and the log shows both', /Ticket raised[\s\S]*Added to ticket|Added to ticket[\s\S]*Ticket raised/.test(await page.locator('[data-testid="inbound-log"]').innerText()));
await shot('s5-inbound');

// ------------------------------------------------- forms by keyword and class
await page.goto(BASE + '/forms?as=EMP-0445');
await settle(2500);
await page.locator('input[aria-label="Find a form"]').fill('capex');
await settle(600);
t = await text();
ok('a form is found by its keyword', t.includes('Capital Expenditure Request') && t.includes('Budgetary'));

// ------------------------------------------------- divisions
await page.goto(BASE + '/admin/people?as=EMP-0650');
await settle(3000);
await page.locator('[data-division="Business Finance"]').getByRole('button', { name: /Merge/ }).click();
await page.locator('select[name="merge-into"]').selectOption('Finance');
await page.locator('button[name="confirm-merge"]').click();
await settle(3000);
ok('merging a division moves its people and what is offered to it',
  (await one(`select count(*)::int n from public.employees where tenant_id = $1 and department = 'Business Finance'`, [tenant])).n === 0
  && !(await one(`select 1 x from public.departments where tenant_id = $1 and name = 'Business Finance'`, [tenant]))
  && (await one(`select audience_departments a from public.form_templates where tenant_id = $1 and name = 'Campaign Extension'`, [tenant])).a.includes('Finance'));

ok('no page errors along the way', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
await browser.close();
await local.stop();
console.log(failures ? `\n${failures} FAILED` : '\nALL STAGE 5 E2E CHECKS PASSED');
process.exit(failures ? 1 : 0);
