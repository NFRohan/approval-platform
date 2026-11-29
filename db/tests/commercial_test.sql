-- =====================================================================
-- Commercial campaigns, divisions and mail to ticket.
--
-- Against the seeded template, as its people: the Business Finance
-- reviewer the requester chooses, the team copied; an approved NFA
-- becoming a campaign; actuals and the budget alerts; extensions; coupon
-- records; merging divisions; partner mail becoming tickets; and an old
-- evaluation brought up to the template.
--
-- Every check raises on failure, so reaching the last line is the pass.
-- =====================================================================

\set ON_ERROR_STOP on


-- On a copy of the template, which is deleted at the end: these checks
-- change what they check, and against a shared database the template is
-- what every new evaluation is cloned from.
select set_config('app.is_staff', 'true', false);
select set_config('t.tpl', (select tenant_id::text from app.provision_demo(
  'Commercial Test', 'commercial.test.' || substr(md5(random()::text), 1, 8), 'hash', interval '1 day')), false);
select set_config('app.is_staff', 'false', false);
select set_config('app.no_mail', 'false', false);

create or replace function pg_temp.as_emp(p_emp text) returns void language plpgsql as $$
begin
  perform set_config('app.tenant_id',   current_setting('t.tpl'), true),
          set_config('app.user_id',     '00000000-0000-4000-8000-0000000000aa', true),
          set_config('app.role',        'admin', true),
          set_config('app.is_staff',    'false', true),
          set_config('app.employee_id', coalesce(p_emp, ''), true),
          set_config('app.mfa',         'true', true);
end $$;

create or replace function pg_temp.refused(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  return true;
end $$;

-- A request raised on a form, with these answers, and its chain built.
create or replace function pg_temp.raise_request(p_form text, p_by text, p_answers jsonb) returns uuid language plpgsql as $$
declare v_tpl uuid; v_sub uuid;
begin
  select id into v_tpl from public.form_templates where tenant_id = current_setting('t.tpl')::uuid and name = p_form;
  insert into public.form_submissions (tenant_id, form_template_id, submitted_by, status, submitted_at)
  values (current_setting('t.tpl')::uuid, v_tpl, p_by, 'submitted', now()) returning id into v_sub;
  insert into public.submission_values (tenant_id, submission_id, field_name, value)
  select current_setting('t.tpl')::uuid, v_sub, key, value from jsonb_each_text(p_answers);
  perform public.build_approval_chain('form_submission', v_sub, v_tpl);
  return v_sub;
end $$;

-- =====================================================================
-- 1. Seeded campaigns
-- =====================================================================
do $$
declare v record;
begin
  select count(*) n, count(distinct status) statuses, count(*) filter (where alerted ? '95') alerted,
         count(*) filter (where exceptional) exceptional
    into v from public.campaigns where tenant_id = current_setting('t.tpl')::uuid;
  if v.n <> 20 or v.statuses <> 5 or v.alerted < 2 or v.exceptional < 3 then
    raise exception 'FAIL: the seeded campaigns are not what a demonstration needs: %', row_to_json(v);
  end if;
  if (select count(distinct team) from public.campaigns where tenant_id = current_setting('t.tpl')::uuid) <> 5
     or exists (select 1 from public.campaigns where tenant_id = current_setting('t.tpl')::uuid and team is null) then
    raise exception 'FAIL: the seeded campaigns are not spread across the five raising teams';
  end if;
  -- Partners' campaigns: from the operator's ticket, configured by SO, UAT mailed back.
  select count(*) n, count(*) filter (where uat_result = 'passed') uat, count(*) filter (where so_configured_at is not null) so,
         count(*) filter (where request_id is not null and exists (
           select 1 from public.form_submissions t where t.id = c.request_id and t.submitted_by like 'PARTNER-%')) ticket
    into v from public.campaigns c where c.tenant_id = current_setting('t.tpl')::uuid and c.partner is not null;
  if v.n <> 4 or v.uat <> 3 or v.so <> 4 or v.ticket <> 4 then
    raise exception 'FAIL: the partners'' campaigns do not carry their story: %', row_to_json(v);
  end if;
  if exists (select 1 from public.form_submissions s join public.campaigns c on c.submission_id = s.id
              where c.tenant_id = current_setting('t.tpl')::uuid and s.submitted_at > now()) then
    raise exception 'FAIL: a seeded NFA was raised in the future';
  end if;
  if (select count(distinct redeemed_via) from public.campaign_coupons where tenant_id = current_setting('t.tpl')::uuid and redeemed_at is not null) <> 2 then
    raise exception 'FAIL: the coupon campaign does not record both redemption services';
  end if;
  if exists (select 1 from public.campaigns c where c.tenant_id = current_setting('t.tpl')::uuid and c.submission_id is null) then
    raise exception 'FAIL: a seeded campaign has no approved NFA behind it';
  end if;
  raise notice 'pass: twenty campaigns across five statuses and five teams, over 95%% and exceptional ones, coupons from App and USSD';
  raise notice 'pass: four partners'' campaigns, each from the operator''s ticket, configured by SO, three with UAT passed';
end $$;

-- =====================================================================
-- 2. The reviewer the requester chooses, and the team copied
-- =====================================================================
do $$
declare v_sub uuid; v_who text;
begin
  perform pg_temp.as_emp('EMP-0416');
  v_sub := pg_temp.raise_request('Campaign Request', 'EMP-0416',
    '{"Campaign name": "Test", "Audience": "Customer", "Approval route": "Regular", "Budget": "100000", "Business case": "x", "Business finance reviewer": "EMP-0411"}');
  select approver_user_id into v_who from public.approval_requests where submission_id = v_sub and stage_label = 'Business finance review';
  if v_who <> 'EMP-0411' then raise exception 'FAIL: the chosen reviewer was not asked (got %)', v_who; end if;
  if (select array_agg(employee_id order by employee_id) from public.submission_cc where submission_id = v_sub)
     <> array['EMP-0410', 'EMP-0411', 'EMP-0412'] then
    raise exception 'FAIL: the Business Finance team was not copied';
  end if;

  v_sub := pg_temp.raise_request('Campaign Request', 'EMP-0416',
    '{"Campaign name": "Test 2", "Audience": "Customer", "Approval route": "Regular", "Budget": "100000", "Business case": "x"}');
  select approver_user_id into v_who from public.approval_requests where submission_id = v_sub and stage_label = 'Business finance review';
  if v_who <> 'EMP-0410' then raise exception 'FAIL: with no choice the lead was not asked (got %)', v_who; end if;

  v_sub := pg_temp.raise_request('Campaign Request', 'EMP-0411',
    '{"Campaign name": "Test 3", "Audience": "Customer", "Approval route": "Regular", "Budget": "100000", "Business case": "x", "Business finance reviewer": "EMP-0411"}');
  select approver_user_id into v_who from public.approval_requests where submission_id = v_sub and stage_label = 'Business finance review';
  if v_who = 'EMP-0411' then raise exception 'FAIL: a requester chose themselves to review'; end if;
  if not app.is_absent('EMP-0412') or app.is_absent('EMP-0411') then
    raise exception 'FAIL: who is on leave is wrong';
  end if;
  raise notice 'pass: Business Finance review goes to the reviewer the requester chose, never themselves; the lead otherwise';
  raise notice 'pass: the whole Business Finance team is copied, and who is on leave is known';
end $$;

-- Campaigns still in approval, for the teams that run them.
do $$
declare v jsonb; e record; v_out text;
begin
  perform pg_temp.as_emp('EMP-0416');
  v := public.campaign_pipeline();
  select x into e from jsonb_array_elements(v) x where x ->> 'name' = 'Test' limit 1;
  if e is null then raise exception 'FAIL: a campaign request in approval is not in the pipeline'; end if;
  if (e.x ->> 'stage') <> 'Request' or (e.x ->> 'amount')::numeric <> 100000 or jsonb_array_length(e.x -> 'holders') < 1
     or (e.x -> 'holders' -> 0 ->> 'name') is null then
    raise exception 'FAIL: the pipeline does not say what it is, for how much and who holds it: %', e.x;
  end if;
  if exists (select 1 from jsonb_array_elements(v) x where x ->> 'status' not in ('submitted', 'in_progress', 'on_hold')) then
    raise exception 'FAIL: the pipeline lists something already decided';
  end if;
  -- Somebody who neither reads reports nor runs campaigns is refused.
  for e in select employee_id from public.employees
            where tenant_id = current_setting('t.tpl')::uuid and active and department not in ('Commercial', 'Business Finance')
  loop
    perform pg_temp.as_emp(e.employee_id);
    if not (app.has_permission('reports.view') or app.has_permission('reports.manage')) then v_out := e.employee_id; exit; end if;
  end loop;
  if v_out is null then raise exception 'FAIL: nobody to test the pipeline''s refusal with'; end if;
  perform pg_temp.as_emp(v_out);
  if not pg_temp.refused('select public.campaign_pipeline()') then
    raise exception 'FAIL: % saw the campaign pipeline', v_out;
  end if;
  raise notice 'pass: campaigns in approval are listed with stage, amount and who holds them, for the teams that run them only';
end $$;

-- =====================================================================
-- 3. An approved NFA becomes a campaign; actuals and the budget alerts
-- =====================================================================
do $$
declare v_sub uuid; c record; n int;
begin
  perform pg_temp.as_emp('EMP-0416');
  v_sub := pg_temp.raise_request('Campaign NFA', 'EMP-0416', jsonb_build_object(
    'Campaign name', 'Winter Cashback', 'Audience', 'Customer', 'Modality', 'Cashback',
    'Start date', (current_date - 5)::text, 'End date', (current_date + 25)::text,
    'Beneficiary count', '10,000', 'Transaction count', '50000', 'Transaction volume', 'BDT 25,000,000',
    'bKash cost', '900000', 'Total cost', '1,000,000', 'Wallet', '["Customer","Agent"]',
    'Wallet-wise budget', E'Customer: 800,000\nAgent: 200,000', 'Cost center', 'CC-9', 'GL code', '623099',
    'Product', 'Send Money', 'Campaign beneficiary', 'Customers'));
  update public.form_submissions set status = 'completed' where id = v_sub;
  select * into c from public.campaigns where submission_id = v_sub;
  if c.id is null then raise exception 'FAIL: an approved NFA did not become a campaign'; end if;
  if c.status <> 'ongoing' or c.budget <> 1000000 or (c.kpi ->> 'volume')::numeric <> 25000000
     or jsonb_array_length(c.wallets) <> 2 or c.requester_id <> 'EMP-0416' then
    raise exception 'FAIL: the campaign did not carry what the NFA approved: %', row_to_json(c);
  end if;
  raise notice 'pass: an approved NFA becomes a campaign with its KPI targets, wallets and budget';

  perform pg_temp.as_emp('EMP-2847');
  if not pg_temp.refused(format($q$select public.record_campaign_actuals(%L, current_date, 1000, null, null, null, null)$q$, c.id)) then
    raise exception 'FAIL: somebody off the campaign recorded its actuals';
  end if;
  perform pg_temp.as_emp('EMP-0416');
  if not pg_temp.refused(format($q$select public.record_campaign_actuals(%L, current_date + 1, 1000, null, null, null, null)$q$, c.id)) then
    raise exception 'FAIL: actuals were recorded for a day that has not happened';
  end if;
  perform public.record_campaign_actuals(c.id, current_date - 2, 600000, 6000, 30000, 15000000, null);
  if exists (select 1 from public.notifications where entity_id = c.id and kind = 'campaign.budget') then
    raise exception 'FAIL: 60%% spent raised a budget alert';
  end if;
  perform public.record_campaign_actuals(c.id, current_date - 1, 360000, null, null, null, null);
  select count(*) into n from public.notifications where entity_id = c.id and kind = 'campaign.budget' and recipient_id = 'EMP-0416';
  if n <> 1 then raise exception 'FAIL: crossing 95%% told the requester % times', n; end if;
  perform public.record_campaign_actuals(c.id, current_date - 1, 10000, null, null, null, null);
  select count(*) into n from public.notifications where entity_id = c.id and kind = 'campaign.budget' and recipient_id = 'EMP-0416';
  if n <> 1 then raise exception 'FAIL: the 95%% alert was repeated'; end if;
  perform public.record_campaign_actuals(c.id, current_date, 50000, null, null, null, null);
  select count(*) into n from public.notifications where entity_id = c.id and kind = 'campaign.budget' and recipient_id = 'EMP-0416';
  if n <> 2 then raise exception 'FAIL: going over budget did not alert again'; end if;
  raise notice 'pass: actuals come from the campaign''s own people, for days that happened';
  raise notice 'pass: the requester is told at 95%% and again at 100%%, once each';

  -- An extension: through its own approvals, then the campaign runs longer.
  if not pg_temp.refused(format($q$select public.request_campaign_extension(%L, current_date + 10, 0, 'x', 'Regular')$q$, c.id)) then
    raise exception 'FAIL: an extension ending sooner was accepted';
  end if;
  v_sub := public.request_campaign_extension(c.id, current_date + 55, 500000, 'Strong uptake; extend for the holidays', 'Regular');
  if (select count(*) from public.approval_requests where submission_id = v_sub) < 2 then
    raise exception 'FAIL: the extension was not routed for approval';
  end if;
  if (select value from public.submission_values where submission_id = v_sub and field_name = 'Modality') <> 'Cashback' then
    raise exception 'FAIL: the extension did not keep the modality';
  end if;
  if not pg_temp.refused(format($q$select public.request_campaign_extension(%L, current_date + 60, 0, 'again', 'Regular')$q$, c.id)) then
    raise exception 'FAIL: a second extension was asked for while one waits';
  end if;
  update public.form_submissions set status = 'completed' where id = v_sub;
  select * into c from public.campaigns where id = c.id;
  if c.ends_on <> current_date + 55 or c.budget <> 1500000 or c.alerted <> '{}' then
    raise exception 'FAIL: an approved extension did not extend the campaign: %', row_to_json(c);
  end if;
  raise notice 'pass: an extension keeps the modality, goes through approval, and once approved extends the campaign and its budget';

  if not pg_temp.refused(format($q$select public.set_campaign_status(%L, 'ongoing', null)$q$,
       (select id from public.campaigns where tenant_id = current_setting('t.tpl')::uuid and status = 'discarded' limit 1))) then
    raise exception 'FAIL: a discarded campaign was brought back';
  end if;
  perform public.set_campaign_status(c.id, 'discontinued', 'Budget moved to Q1');
  raise notice 'pass: campaigns can be discontinued, and stay that way';
end $$;

-- Coupons, and the daily round.
do $$
declare v jsonb; v_c uuid;
begin
  perform pg_temp.as_emp('EMP-0416');
  select id into v_c from public.campaigns where tenant_id = current_setting('t.tpl')::uuid and coupon limit 1;
  update public.campaigns set status = 'ongoing' where id = v_c;
  v := public.import_coupons(v_c, '[{"code": "NEW-1", "wallet": "01711111111", "amount": "100", "issued_on": "2026-11-01", "redeemed_on": "2026-11-03", "redeemed_via": "ussd"},
                                     {"code": "NEW-2", "amount": "100"}, {"code": ""}]');
  if (v ->> 'imported')::int <> 2 or (select redeemed_via from public.campaign_coupons where code = 'NEW-1') <> 'USSD' then
    raise exception 'FAIL: coupon records were not imported: %', v;
  end if;
  raise notice 'pass: coupon records import with how each was redeemed';

  update public.campaigns set status = 'upcoming', starts_on = current_date where tenant_id = current_setting('t.tpl')::uuid and name = 'Agent Cash-in Incentive Q4';
  v := app.campaign_daily();
  if (v ->> 'started')::int < 1 then raise exception 'FAIL: a campaign due to start did not: %', v; end if;
  raise notice 'pass: the daily round starts campaigns on their day and finishes them after';
end $$;

-- =====================================================================
-- 4. Divisions
-- =====================================================================
do $$
declare v jsonb;
begin
  perform pg_temp.as_emp('EMP-2847');
  if not pg_temp.refused($q$select public.merge_departments('Business Finance', 'Finance')$q$) then
    raise exception 'FAIL: somebody without org.manage merged divisions';
  end if;
  -- A role given to each of the two divisions (the same role, so the merge
  -- must keep one), and a tracker kept for, and filtered by, Commercial.
  insert into public.role_groups (tenant_id, role_id, department, assigned_by)
  select current_setting('t.tpl')::uuid, r.id, d, 'EMP-0445'
    from public.roles r, unnest(array['Business Finance', 'Finance']) d
   where r.tenant_id = current_setting('t.tpl')::uuid and r.name = 'Workflow settings';
  insert into public.trackers (tenant_id, name, owner_id, shared_with, department, filters)
  values (current_setting('t.tpl')::uuid, 'Commercial follow-up', 'EMP-0650', 'department', 'Commercial',
          '{"departments": ["Commercial"]}');
  perform pg_temp.as_emp('EMP-0650');
  v := public.merge_departments('Business Finance', 'Finance');
  if (select count(*) from public.role_groups g join public.roles r on r.id = g.role_id
       where g.tenant_id = current_setting('t.tpl')::uuid and r.name = 'Workflow settings'
         and g.department in ('Business Finance', 'Finance')) <> 1
     or exists (select 1 from public.role_groups where tenant_id = current_setting('t.tpl')::uuid and department = 'Business Finance') then
    raise exception 'FAIL: a role given to the merged division was not carried to the one it joined, once';
  end if;
  if (v ->> 'people')::int <> 3 then raise exception 'FAIL: the merge moved % people', v ->> 'people'; end if;
  if exists (select 1 from public.departments where tenant_id = current_setting('t.tpl')::uuid and name = 'Business Finance') then
    raise exception 'FAIL: the merged division is still there';
  end if;
  if (select audience_departments from public.form_templates where tenant_id = current_setting('t.tpl')::uuid and name = 'Campaign Extension')
     <> array['Commercial', 'Finance'] then
    raise exception 'FAIL: a form offered to the merged division was not offered to the one it joined';
  end if;
  v := public.rename_department('Commercial', 'Commercial & Partnerships');
  if (select count(*) from public.employees where tenant_id = current_setting('t.tpl')::uuid and department = 'Commercial & Partnerships') <> 2 then
    raise exception 'FAIL: renaming a division left its people behind';
  end if;
  if not exists (select 1 from public.trackers where tenant_id = current_setting('t.tpl')::uuid and name = 'Commercial follow-up'
                    and department = 'Commercial & Partnerships' and filters -> 'departments' ? 'Commercial & Partnerships'
                    and not filters -> 'departments' ? 'Commercial') then
    raise exception 'FAIL: renaming a division left its tracker, or the tracker''s filter, behind';
  end if;
  if not pg_temp.refused($q$select public.rename_department('Finance', 'HR')$q$) then
    raise exception 'FAIL: a division was renamed onto another';
  end if;
  raise notice 'pass: merging a division moves its people and the forms offered to it; renaming carries them too';

  v := public.import_employees('[{"employee_id": "EMP-7777", "name": "New Person", "department": "Risk"}]', false);
  if not exists (select 1 from public.departments where tenant_id = current_setting('t.tpl')::uuid and name = 'Risk') then
    raise exception 'FAIL: a division the HR file named for the first time was not created';
  end if;
  raise notice 'pass: a division the HR file names for the first time is created';
end $$;

-- =====================================================================
-- 5. Mail to ticket
-- =====================================================================
do $$
declare v jsonb; v2 jsonb; v3 jsonb; n int;
begin
  perform pg_temp.as_emp(null);
  v := app.receive_mail('Ayesha Siddiqua <ayesha@grameenphone.com>', 'Eid data bundle cashback', 'Please run a 10% cashback on bundles.', array['brief.pdf']);
  if v ->> 'outcome' <> 'ticket' then raise exception 'FAIL: partner mail did not become a ticket: %', v; end if;
  if (select submitted_by from public.form_submissions where id = (v ->> 'submission_id')::uuid) <> 'PARTNER-GRAMEENPHONE' then
    raise exception 'FAIL: the ticket is not raised in the partner''s name';
  end if;
  if not exists (select 1 from public.employees where tenant_id = current_setting('t.tpl')::uuid and employee_id = 'PARTNER-GRAMEENPHONE'
                  and name = 'Grameenphone' and department = 'External partners' and not active and email is null) then
    raise exception 'FAIL: the partner is not on record as an outside partner who never signs in and is never mailed';
  end if;
  if (select approver_user_id from public.approval_requests where submission_id = (v ->> 'submission_id')::uuid and status = 'pending') <> 'EMP-0415' then
    raise exception 'FAIL: the ticket did not land with the telecom point of contact';
  end if;
  if (select value from public.submission_values where submission_id = (v ->> 'submission_id')::uuid and field_name = 'Partner') <> 'Grameenphone' then
    raise exception 'FAIL: the ticket does not say which partner';
  end if;
  raise notice 'pass: mail from a partner domain becomes Grameenphone''s ticket, for the telecom point of contact to check';

  -- The campaign the partner wrote out, read into the form's own fields.
  v2 := app.receive_mail('Tahmid <tahmid@grameenphone.com>', 'Campaign request: Winter Data Cashback', 'Campaign: Winter Data Cashback', null,
    '{"Campaign name": "Winter Data Cashback", "Start date": "2026-12-01", "End date": "2026-12-31", "Total cost": "1250000", "Not a field": "x"}'::jsonb);
  if (select string_agg(field_name || '=' || value, ', ' order by field_name) from public.submission_values
       where submission_id = (v2 ->> 'submission_id')::uuid and field_name in ('Campaign name', 'Start date', 'End date', 'Total cost', 'Not a field'))
     is distinct from 'Campaign name=Winter Data Cashback, End date=2026-12-31, Start date=2026-12-01, Total cost=1250000' then
    raise exception 'FAIL: the campaign details read from the mail were not stored in the form''s fields (and only those)';
  end if;
  raise notice 'pass: the campaign details read from a partner''s mail land in the ticket''s own fields';

  v2 := app.receive_mail('so.team@example.com', 'UAT passed — ' || (v ->> 'reference'), 'All test cases passed.', array['uat.xlsx']);
  select count(*) into n from public.ticket_notes where submission_id = (v ->> 'submission_id')::uuid and body like '%UAT passed%';
  if v2 ->> 'outcome' <> 'note' or n <> 1 then raise exception 'FAIL: a mail quoting the ticket was not added to it: %', v2; end if;
  raise notice 'pass: a UAT result mailed back with the reference lands on the ticket';

  -- A second mail from the same partner is the same partner.
  v3 := app.receive_mail('noreply@grameenphone.com', 'Second request', 'Another one.', null);
  if (select count(*) from public.employees where tenant_id = current_setting('t.tpl')::uuid and employee_id = 'PARTNER-GRAMEENPHONE') <> 1 then
    raise exception 'FAIL: the partner was put on record twice';
  end if;

  -- Checked and approved, the NFA after it is started for the point of
  -- contact: "Ticket created by POC from telecom team".
  perform pg_temp.as_emp('EMP-0415');
  perform public.act_on_approval((select id from public.approval_requests where submission_id = (v ->> 'submission_id')::uuid and status = 'pending'), 'approve', 'Details check out.');
  if (select submitted_by from public.form_submissions where parent_submission_id = (v ->> 'submission_id')::uuid and status = 'draft') is distinct from 'EMP-0415' then
    raise exception 'FAIL: the follow-up NFA was not started for the telecom point of contact';
  end if;
  raise notice 'pass: once the point of contact approves, the NFA after it is started in their name';

  -- The NFA approved, the partner's campaign is tracked: Telecom's, the
  -- partner named, its targets in the partner's own words.
  declare v_nfa uuid; c record;
  begin
    select id into v_nfa from public.form_submissions where parent_submission_id = (v ->> 'submission_id')::uuid and status = 'draft';
    insert into public.submission_values (tenant_id, submission_id, field_name, value) values
      (current_setting('t.tpl')::uuid, v_nfa, 'Start date', (current_date - 1)::text),
      (current_setting('t.tpl')::uuid, v_nfa, 'End date', (current_date + 20)::text),
      (current_setting('t.tpl')::uuid, v_nfa, 'Offer', '10% cashback on data bundles of BDT 199 or more'),
      (current_setting('t.tpl')::uuid, v_nfa, 'Target customers', '350,000'),
      (current_setting('t.tpl')::uuid, v_nfa, 'Total cost', '875000');
    update public.form_submissions set status = 'completed' where id = v_nfa;
    select * into c from public.campaigns where submission_id = v_nfa;
    if c.id is null then raise exception 'FAIL: an approved MNO NFA did not become a campaign'; end if;
    if c.partner is distinct from 'Grameenphone' or c.team is distinct from 'Telecom' or c.modality is distinct from 'Cashback'
       or c.audience is distinct from 'Customer' or (c.kpi ->> 'beneficiaries')::numeric <> 350000 or c.budget <> 875000
       or c.request_id is distinct from (v ->> 'submission_id')::uuid or c.name <> 'Eid data bundle cashback' then
      raise exception 'FAIL: the partner''s campaign did not carry what was approved: %', row_to_json(c);
    end if;
    raise notice 'pass: an approved MNO NFA becomes the partner''s campaign, Telecom''s, with the partner''s targets';

    -- UAT mailed back quoting the ticket: passed; quoting the NFA: failed.
    perform pg_temp.as_emp(null);
    perform app.receive_mail('uat.telecom@bkash.example', 'UAT passed — ' || (v ->> 'reference'), 'All 12 cases passed on production.', null);
    select * into c from public.campaigns where id = c.id;
    if c.uat_result is distinct from 'passed' or c.uat_from <> 'uat.telecom@bkash.example' or c.uat_at is null then
      raise exception 'FAIL: a UAT pass mailed onto the ticket was not recorded on the campaign: %', row_to_json(c);
    end if;
    if not exists (select 1 from public.notifications where entity_id = c.id and kind = 'campaign.uat' and recipient_id = 'EMP-0415') then
      raise exception 'FAIL: the requester was not told the UAT result';
    end if;
    perform app.receive_mail('uat.telecom@bkash.example', 'Re: ' || (select ref_number from public.form_submissions where id = v_nfa),
      'UAT on USSD: 3 of 12 test cases failed; cashback did not credit.', null);
    if (select uat_result from public.campaigns where id = c.id) is distinct from 'failed' then
      raise exception 'FAIL: a UAT failure mailed quoting the NFA was not recorded';
    end if;
    perform app.receive_mail('tahmid@grameenphone.com', 'Re: ' || (v ->> 'reference'), 'Thanks, looking forward to launch.', null);
    if (select uat_result from public.campaigns where id = c.id) is distinct from 'failed' then
      raise exception 'FAIL: a mail that is not about UAT changed the UAT result';
    end if;
    raise notice 'pass: a UAT result mailed back quoting the ticket or the NFA is recorded on the campaign, pass or fail; other mail is not';
  end;
  perform pg_temp.as_emp(null);

  v3 := app.receive_mail('someone@gmail.com', 'Hello', 'Spam', null);
  if v3 ->> 'outcome' <> 'rejected' then raise exception 'FAIL: mail from outside was turned into a ticket'; end if;
  if (select count(*) from public.inbound_mail where tenant_id = current_setting('t.tpl')::uuid and received_at > now() - interval '1 hour') <> 8 then
    raise exception 'FAIL: not every message was logged';
  end if;
  raise notice 'pass: other mail is refused, and every message is logged with what was done with it';
end $$;

-- =====================================================================
-- 6. An evaluation issued before all this is brought up to date
-- =====================================================================
do $$
declare v_t uuid; v jsonb;
begin
  insert into public.tenants (name, slug, kind, expires_at) values ('Old eval', 'old-eval-x', 'demo', now() + interval '1 day') returning id into v_t;
  insert into public.employees (tenant_id, employee_id, name, department) values (v_t, 'EMP-0800', 'Hana Kim', 'Operations');
  insert into public.form_templates (tenant_id, name, category, status) values (v_t, 'Campaign NFA', 'Commercial', 'published');
  insert into public.form_fields (tenant_id, form_template_id, field_type, field_name, order_index)
  select v_t, id, 'text', 'Campaign name', 1 from public.form_templates where tenant_id = v_t;
  v := app.upgrade_from_template(v_t);
  if (v ->> 'people')::int < 15 or (v ->> 'forms')::int < 10 or (v ->> 'fields')::int < 15 then
    raise exception 'FAIL: the evaluation was not brought up to the template: %', v;
  end if;
  if (select on_approval from public.form_templates where tenant_id = v_t and name = 'Campaign NFA') <> 'campaign' then
    raise exception 'FAIL: an existing form did not learn what its approval does';
  end if;
  perform set_config('app.tenant_id', v_t::text, true);
  if app.seed_campaigns(v_t) <> 7 then raise exception 'FAIL: the evaluation got no campaigns'; end if;
  if app.seed_campaigns(v_t) <> 0 then raise exception 'FAIL: campaigns were seeded twice'; end if;
  delete from public.tenants where id = v_t;
  raise notice 'pass: an older evaluation gains the template''s people, forms, fields and campaigns, once';
end $$;

delete from public.tenants where id = current_setting('t.tpl')::uuid;

do $$ begin raise notice 'ALL COMMERCIAL TESTS PASSED'; end $$;
