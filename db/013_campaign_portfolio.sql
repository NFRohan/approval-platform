-- =====================================================================
-- Campaigns as a portfolio, partners' campaigns among them.
--
-- "Merchant Strategy & Development/Pricing/Campaign & Promotion/Business
-- Planning/Telecom team raises request in portal" and "campaign status
-- ..., KPI section, reporting section, requester, reviewer to be
-- reflected in dashboard" (SOW v1.1, Commercial Campaigns). The campaign
-- forms ask which team raises it, so the dashboard can be read by team.
--
-- A partner's campaign is a campaign too: the MNO NFA, once approved,
-- becomes one (app.campaign_from_nfa reads the partner's fields), and
-- the UAT result mailed back onto its ticket is recorded on it
-- (app.campaign_uat, from app.receive_mail) — SOW v1.1, Commercial,
-- chart 1.
--
-- Then the second set of demonstration campaigns, once, wherever the
-- first set is (app.seed_campaign_portfolio, db/008_commercial.sql).
-- Re-runnable.
-- =====================================================================

begin;

do $$
declare f record;
begin
  for f in select id from public.form_templates where name in ('Campaign Request', 'Campaign NFA') loop
    perform app.ensure_field(f.id, 'Raising team', 'select', 'Audience', false,
      '{"options":["Merchant Strategy & Development","Pricing","Campaign & Promotion","Business Planning","Telecom"]}'::jsonb);
  end loop;
end $$;

update public.form_templates set on_approval = 'campaign'
 where name = 'MNO Campaign NFA' and on_approval is null;

-- ---------------------------------------------------------------------
-- Campaigns still in approval: the requests, NFAs and extensions not yet
-- decided, with who holds each, at which step, since when, and whether
-- it is late — so the dashboard shows what is coming, not only what was
-- approved, and exceptional ones stand out before the CXO acts
-- ("Exceptional approvals must be clearly highlighted in CXO
-- notifications and reflected in dashboards/reports", SOW v1.1).
-- For whoever the Campaigns page is for: reports, or the departments the
-- campaign forms are offered to.
-- ---------------------------------------------------------------------
create or replace function public.campaign_pipeline()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
declare v jsonb;
begin
  if not (app.has_permission('reports.view') or app.has_permission('reports.manage')
          or exists (select 1 from public.form_templates f join public.employees e
                       on e.tenant_id = f.tenant_id and e.employee_id = app.current_employee()
                      where f.tenant_id = app.current_tenant() and f.name ~* 'campaign'
                        and e.department = any (coalesce(f.audience_departments, '{}')))) then
    raise exception 'the campaign pipeline is for reports, or the teams that run campaigns';
  end if;

  select coalesce(jsonb_agg(x order by x ->> 'submitted_at' desc), '[]'::jsonb) into v
    from (
      select jsonb_build_object(
        'id', s.id, 'ref', s.ref_number, 'form', f.name, 'status', s.status, 'submitted_at', s.submitted_at,
        'stage', case when f.name ~* 'extension' then 'Extension' when f.name ~* 'nfa' then 'NFA' else 'Request' end,
        'name', coalesce(nullif(a ->> 'Campaign name', ''), nullif(a ->> 'Campaign', ''), nullif(a ->> 'Subject', ''), f.name),
        'partner', nullif(a ->> 'Partner', ''),
        'team', coalesce(nullif(a ->> 'Raising team', ''), case when coalesce(a ->> 'Partner', '') <> '' then 'Telecom' end),
        'audience', nullif(a ->> 'Audience', ''),
        'amount', coalesce(app.to_num(a ->> 'Total cost'), app.to_num(a ->> 'Budget'), app.to_num(a ->> 'Additional budget')),
        'exceptional', coalesce(s.flag, '') ilike 'exceptional%' or coalesce(a ->> 'Approval route', '') = 'Exceptional',
        'requester', coalesce(r.name, s.submitted_by),
        'holders', coalesce((
          select jsonb_agg(jsonb_build_object(
                   'name', coalesce(h.name, ar.approver_user_id), 'step', ar.stage_label,
                   'since', coalesce(ar.opened_at, ar.created_at), 'due', ar.deadline_at,
                   'overdue', ar.deadline_at < now(), 'asked', ar.status = 'clarification')
                   order by ar.step_index, ar.lane, ar.lane_step)
            from public.approval_requests ar
            left join public.employees h on h.tenant_id = ar.tenant_id and h.employee_id = ar.approver_user_id
           where ar.submission_id = s.id and ar.status in ('pending', 'clarification')), '[]'::jsonb)
      ) x
        from public.form_submissions s
        join public.form_templates f on f.id = s.form_template_id
        left join public.employees r on r.tenant_id = s.tenant_id and r.employee_id = s.submitted_by
        cross join lateral (select app.answers_of(s.id) a) aa
       where s.tenant_id = app.current_tenant() and f.name ~* 'campaign'
         and s.status in ('submitted', 'in_progress', 'on_hold')
    ) q;
  return v;
end $$;
grant execute on function public.campaign_pipeline() to app_api;

-- Two campaign requests waiting, raised by the commercial point of
-- contact, with real routes so they can be approved in a demonstration:
-- one on the exceptional route (the CXO first), one at Business Finance.
-- Once each, by name.
create or replace function app.seed_campaign_requests(p_tenant uuid)
returns integer
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare v_tpl uuid; v_sub uuid; spec record; v_n int := 0; v_was text := current_setting('app.tenant_id', true);
begin
  select id into v_tpl from public.form_templates where tenant_id = p_tenant and name = 'Campaign Request' and status = 'published';
  if v_tpl is null or not exists (select 1 from public.employees where tenant_id = p_tenant and employee_id = 'EMP-0415') then return 0; end if;
  perform set_config('app.no_mail', 'true', true);
  perform set_config('app.tenant_id', p_tenant::text, true);
  for spec in select * from (values
    ('Winter Wedding Season Cashback', 'Customer', 'Exceptional', 7500000, 'Campaign & Promotion', 'EMP-0410', 3,
     'Wedding season spend peaks December to February. 5% cashback on merchant payments over BDT 2,000, capped at BDT 300 per customer. Needed live before the 15 December peak, so on the exceptional route.'),
    ('Merchant Settlement Fee Waiver', 'Merchant', 'Regular', 2400000, 'Pricing', 'EMP-0410', 1,
     'Waive the instant settlement fee for new merchants for their first 60 days, to lift QR activation in tier-2 cities.')
  ) x(name, audience, route, budget, team, reviewer, days_ago, why)
  loop
    continue when exists (select 1 from public.submission_values v join public.form_submissions s on s.id = v.submission_id
                           where s.tenant_id = p_tenant and v.field_name = 'Campaign name' and v.value = spec.name);
    insert into public.form_submissions (tenant_id, form_template_id, submitted_by, status, submitted_at, priority,
                                         flag)
    values (p_tenant, v_tpl, 'EMP-0415', 'submitted', now() - make_interval(days => spec.days_ago), 'normal',
            case when spec.route = 'Exceptional' then 'Exceptional' end)
    returning id into v_sub;
    insert into public.submission_values (tenant_id, submission_id, field_name, value)
    select p_tenant, v_sub, k, v from (values
      ('Employee name', 'Shahriar Kabir'), ('Campaign name', spec.name), ('Audience', spec.audience), ('Raising team', spec.team),
      ('Approval route', spec.route), ('Budget', spec.budget::text), ('Business case', spec.why),
      ('Business finance reviewer', spec.reviewer), ('Needs SO configuration', 'Yes')) y(k, v);
    perform public.build_approval_chain('form_submission', v_sub, v_tpl);
    update public.approval_requests set opened_at = now() - make_interval(days => spec.days_ago), created_at = now() - make_interval(days => spec.days_ago)
     where submission_id = v_sub and status = 'pending';
    v_n := v_n + 1;
  end loop;
  perform set_config('app.tenant_id', coalesce(v_was, ''), true);
  perform set_config('app.no_mail', 'false', true);
  return v_n;
end $$;

select app.seed_campaign_requests(t.id) from public.tenants t where t.kind in ('template', 'demo');

select app.seed_campaign_portfolio(t.id)
  from public.tenants t
 where t.kind in ('template', 'demo') and t.campaigns_seeded and not t.campaigns_portfolio_seeded;

commit;
