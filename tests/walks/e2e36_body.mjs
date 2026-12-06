// ================================================================ more budget for a running campaign (db/017)
// SOW v1.1, Commercial: a live campaign is extended through the same
// approvals as the original. Three ways in: the campaign page, the Campaign
// Extension form (typed, or filled from the vetted Word document), and a
// partner's mail.
const MITU = 'EMP-0416';
const campaign = async (name) => one(`select id, budget, ends_on, status from public.campaigns where tenant_id = $1 and name = $2`, [tenant, name]);
async function approveAll(sub) {
  for (let i = 0; i < 6; i++) {
    const next = await one(`select approver_user_id from public.approval_requests where submission_id = $1 and status = 'pending' limit 1`, [sub]);
    if (!next) break;
    await approveAs(next.approver_user_id, sub);
  }
  return (await one(`select status from public.form_submissions where id = $1`, [sub]))?.status;
}
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);

// ---------------------------------------------------------------- 1. the campaign page: budget only
const ff = await campaign('Field Force Onboarding Sprint');
await page.goto(`${BASE}/campaigns/${ff.id}?as=${MITU}`);
await settle(3000);
await page.locator('button[name="extend"]').click();
await settle(600);
ok('campaign page: the button offers more budget as well as more time', /Extend or add budget/.test(await page.locator('button[name="extend"]').innerText().catch(() => 'Extend or add budget')));
await page.locator('input[name="extend-budget"]').fill('250000');
await page.locator('textarea[name="extend-case"]').fill('Onboarding is ahead of plan; more incentive budget for the same period.');
ok('...and sends with no new end date', await page.locator('button[name="send-extension"]').isEnabled());
await page.locator('button[name="send-extension"]').click();
await settle(3000);
const x1 = await one(`select submission_id, new_ends_on, added_budget, status from public.campaign_extensions where campaign_id = $1 order by created_at desc limit 1`, [ff.id]);
ok('campaign page: a budget-only request waits, keeping the end date', x1?.status === 'pending' && x1.new_ends_on === null && Number(x1.added_budget) === 250000, JSON.stringify(x1));
ok('...and says what it asks for', /BDT 2\.5 lakh more budget/.test(await text()), (await text()).slice(0, 300));
const s1 = await approveAll(x1.submission_id);
const ff2 = await campaign('Field Force Onboarding Sprint');
ok('...once approved, the campaign has the budget and the same end date',
  s1 === 'completed' && Number(ff2.budget) === Number(ff.budget) + 250000 && day(ff2.ends_on) === day(ff.ends_on), `${s1} ${JSON.stringify(ff2)}`);

// ---------------------------------------------------------------- 2. the form, filled in
const boi = await campaign('Boishakhi Cashback 2026');
const extForm = await one(`select id from public.form_templates where tenant_id = $1 and on_approval = 'campaign_extension'`, [tenant]);
const subsBefore = (await one(`select count(*)::int n from public.form_submissions where form_template_id = $1`, [extForm.id])).n;
await page.goto(`${BASE}/forms/${extForm.id}?as=${MITU}`);
await settle(3500);
await (await field('Campaign')).locator('input').first().fill('Boishakhi Cashbak');
await settle(1500);
const banner = page.locator('[data-testid="campaign-match"]');
ok('form: a campaign name that matches nothing is said so as it is typed', (await banner.getAttribute('data-matched')) === 'false' && /No campaign here/.test(await banner.innerText()));
await (await field('Updated business case')).locator('textarea').fill('Cashback uptake is above forecast; the budget needs topping up to last the period.');
await (await field('Additional budget')).locator('input[type="number"]').fill('400000');
await (await field('Approval route')).locator('select').selectOption('Regular');
await page.getByRole('button', { name: /Submit request/ }).click();
await settle(2000);
ok('...and it cannot be sent', (await one(`select count(*)::int n from public.form_submissions where form_template_id = $1`, [extForm.id])).n === subsBefore);
await (await field('Campaign')).locator('input').first().fill('Boishakhi Cashback 2026');
await settle(1500);
ok('form: the right name shows the campaign, its budget and end date', (await banner.getAttribute('data-matched')) === 'true' && /Boishakhi Cashback 2026/.test(await banner.innerText()) && /budget BDT/.test(await banner.innerText()));
ok('...and fills in its current end date', (await (await field('Current end date')).locator('input[data-date]').inputValue()) !== '');
await page.getByRole('button', { name: /Submit request/ }).click();
await page.waitForURL(/\/status\//, { timeout: 15000 }).catch(() => {});
await settle(2500);
const s2id = (await one(`select id from public.form_submissions where form_template_id = $1 and submitted_by = $2 order by submitted_at desc limit 1`, [extForm.id, MITU]))?.id;
ok('form: it is sent for approval', !!s2id && page.url().includes('/status/'), page.url());
const s2 = await approveAll(s2id);
const boi2 = await campaign('Boishakhi Cashback 2026');
const x2 = await one(`select status, added_budget, new_ends_on from public.campaign_extensions where submission_id = $1`, [s2id]);
ok('form: once approved it is recorded against the campaign, and the campaign has the budget',
  s2 === 'completed' && x2?.status === 'approved' && Number(boi2.budget) === Number(boi.budget) + 400000 && day(boi2.ends_on) === day(boi.ends_on),
  `${s2} ${JSON.stringify(x2)} ${JSON.stringify(boi2)}`);
ok('...and Mitu is told', (await one(`select count(*)::int n from public.notifications where recipient_id = $1 and kind = 'campaign.extended' and entity_id = $2`, [MITU, boi.id]).catch(() => ({ n: -1 }))).n >= 1);

// ---------------------------------------------------------------- 3. a partner's mail
await page.goto(`${BASE}/admin/email?as=EMP-0445`);
await settle(3000);
await page.getByRole('tab', { name: 'Inbound' }).click();
await settle(2000);
const sample = page.getByRole('button', { name: /^More budget for / });
const named = ((await sample.innerText().catch(() => '')) || '').replace(/^More budget for /, '').trim();
ok('mail: the inbound page offers a partner\'s top-up mail to try', !!named, named);
const mc = await campaign(named);
await sample.click();
await page.locator('button[name="send-inbound"]').click();
await settle(3500);
const m = await one(`select outcome, reason, submission_id from public.inbound_mail where tenant_id = $1 order by received_at desc limit 1`, [tenant]);
const x3 = m?.submission_id && await one(`select campaign_id, added_budget, new_ends_on, status from public.campaign_extensions where submission_id = $1`, [m.submission_id]);
ok('mail: asking for more budget for a running campaign raises an extension request for it',
  m?.outcome === 'ticket' && m.reason === 'campaign extension' && x3?.campaign_id === mc?.id && Number(x3.added_budget) === 500000 && x3.new_ends_on === null,
  JSON.stringify({ m, x3 }));
const s3 = await approveAll(m.submission_id);
const mc2 = await campaign(named);
ok('...which, approved, gives the campaign the budget', s3 === 'completed' && Number(mc2.budget) === Number(mc.budget) + 500000, `${s3} ${JSON.stringify(mc2)}`);

ok('no page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
await browser.close(); await local.stop();
console.log(failures ? `\n${failures} FAILED` : '\nALL CAMPAIGN TOP-UP CHECKS PASSED');
process.exit(failures ? 1 : 0);
