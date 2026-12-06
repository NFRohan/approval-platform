-- =====================================================================
-- More budget for a running campaign.
--
-- SOW v1.1, Commercial: "Requester will be able to extend a live
-- campaign provided the modality remains unchanged; updated business case
-- to be shared with business finance, and upon vetting regular or
-- exceptional approval matrix will be followed."
--
-- An extension used to need a later end date, so a campaign could not be
-- given more money without also running longer; and only the campaign
-- page's Extend button tied an extension to its campaign. The Campaign
-- Extension form filled in from Available Forms (typed, or from the
-- vetted Word document) went through its approvals and changed nothing.
-- Now:
--   * an extension adds budget, moves the end date, or both;
--   * the form, however it was filled in, names the campaign (its name, or
--     the reference of its NFA or of the partner's ticket) and approving it
--     changes that campaign;
--   * a partner's mail asking for more budget (quoting the campaign's
--     ticket, or naming the campaign with an additional budget or a new end
--     date) becomes a Campaign Extension request, as a new campaign's mail
--     becomes a ticket.
-- Re-runnable.
-- =====================================================================

begin;

alter table public.campaign_extensions alter column new_ends_on drop not null;

-- The form: the end date only when it moves; what the campaign already has
-- (its modality, its end date) is read from the campaign.
update public.form_fields f
   set is_required = false,
       field_config = coalesce(f.field_config, '{}'::jsonb) || jsonb_build_object('helper',
         case f.field_name
           when 'New end date' then 'Leave blank to keep the end date and only add budget'
           when 'Additional budget' then 'Leave at 0 to only move the end date'
           when 'Current end date' then 'Taken from the campaign when left blank'
           else 'An extension keeps the modality it was approved with' end)
  from public.form_templates t
 where t.id = f.form_template_id and t.on_approval = 'campaign_extension'
   and f.field_name in ('New end date', 'Additional budget', 'Current end date', 'Modality');
update public.form_fields f
   set field_config = coalesce(f.field_config, '{}'::jsonb)
       || jsonb_build_object('helper', 'The campaign''s name, or the reference of its NFA or ticket (AMS-…)')
  from public.form_templates t
 where t.id = f.form_template_id and t.on_approval = 'campaign_extension' and f.field_name = 'Campaign';

-- A campaign by what a person would write for it: the reference of its NFA
-- or of the partner ticket before it, else its name (a live one first).
create or replace function app.find_campaign(p_tenant uuid, p_text text)
returns uuid
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
declare v_t text := trim(coalesce(p_text, '')); v_ref text; v_id uuid;
begin
  if v_t = '' then return null; end if;
  v_ref := substring(v_t from 'AMS-\d{4}-\d{5}');
  if v_ref is not null then
    select cp.id into v_id
      from public.campaigns cp
      join public.form_submissions s on s.id = cp.submission_id
      left join public.form_submissions p on p.id = s.parent_submission_id
     where cp.tenant_id = p_tenant and (s.ref_number = v_ref or p.ref_number = v_ref)
     order by cp.created_at desc limit 1;
    if v_id is not null then return v_id; end if;
  end if;
  select id into v_id from public.campaigns
   where tenant_id = p_tenant and lower(trim(name)) = lower(v_t)
   order by (status in ('ongoing', 'upcoming')) desc, created_at desc limit 1;
  return v_id;
end $$;

-- For the form: which campaign this names, as the requester types it.
create or replace function public.match_campaign(p_text text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
declare v_id uuid; c public.campaigns;
begin
  v_id := app.find_campaign(app.current_tenant(), p_text);
  if v_id is null then return null; end if;
  select * into c from public.campaigns where id = v_id;
  return jsonb_build_object('id', c.id, 'name', c.name, 'status', c.status, 'budget', c.budget,
    'ends_on', c.ends_on, 'modality', c.modality,
    'pending', exists (select 1 from public.campaign_extensions x where x.campaign_id = c.id and x.status = 'pending'));
end $$;

-- An extension request's own record, read from its answers when it was
-- filled in as a form rather than from the campaign page. Null when it
-- names no campaign here.
create or replace function app.extension_from_values(p_submission uuid)
returns uuid
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare s record; a jsonb; c public.campaigns; v_id uuid; v_end date; v_add numeric;
begin
  select id into v_id from public.campaign_extensions where submission_id = p_submission;
  if v_id is not null then return v_id; end if;
  select * into s from public.form_submissions where id = p_submission;
  if not found then return null; end if;
  a := app.answers_of(s.id);
  select * into c from public.campaigns where id = app.find_campaign(s.tenant_id, a ->> 'Campaign');
  if not found then return null; end if;
  v_end := app.to_date(a ->> 'New end date');
  -- An end date that is not later than the campaign's is no extension.
  if v_end is not null and c.ends_on is not null and v_end <= c.ends_on then v_end := null; end if;
  v_add := greatest(coalesce(app.to_num(a ->> 'Additional budget'), 0), 0);
  insert into public.campaign_extensions (tenant_id, campaign_id, submission_id, new_ends_on, added_budget, business_case, requested_by)
  values (s.tenant_id, c.id, s.id, v_end, v_add, a ->> 'Updated business case', s.submitted_by)
  returning id into v_id;
  insert into public.submission_links (tenant_id, from_id, to_id, note, created_by)
  select s.tenant_id, s.id, c.submission_id, 'Extends this campaign', s.submitted_by
   where c.submission_id is not null
  on conflict do nothing;
  return v_id;
end $$;

-- What it says it changes, for the notices.
create or replace function app.extension_words(p_end date, p_add numeric)
returns text
language sql
immutable
as $$
  select concat_ws(' and ',
    case when coalesce(p_add, 0) > 0 then 'BDT ' || to_char(p_add, 'FM999,999,999,990') || ' more budget' end,
    case when p_end is not null then 'a new end date of ' || to_char(p_end, 'DD/MM/YYYY') end)
$$;

-- What an approval sets in motion: a campaign, or a campaign extended or
-- given more budget.
create or replace function app.on_submission_decided()
returns trigger
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare v_kind text; x record;
begin
  if coalesce(current_setting('app.no_mail', true), '') = 'true' then return new; end if;
  select on_approval into v_kind from public.form_templates where id = new.form_template_id;
  if v_kind is null then return new; end if;

  if v_kind = 'campaign' and new.status = 'completed' then
    perform app.campaign_from_nfa(new.id);
  elsif v_kind = 'campaign_extension' then
    -- Filled in as a form: find its campaign now.
    perform app.extension_from_values(new.id);
    select * into x from public.campaign_extensions where submission_id = new.id and status = 'pending';
    if not found then
      if new.status = 'completed' then
        perform app.notify(new.submitted_by, 'campaign.extended', 'Your campaign extension is approved, but no campaign was changed',
          'It names no campaign here (' || coalesce(nullif(app.answers_of(new.id) ->> 'Campaign', ''), 'blank')
          || '). Raise it again with the campaign''s name or its reference.', 'form_submission', new.id);
      end if;
      return new;
    end if;
    if new.status = 'completed' then
      update public.campaign_extensions set status = 'approved', decided_at = now() where id = x.id;
      update public.campaigns
         set ends_on = coalesce(x.new_ends_on, ends_on), budget = budget + x.added_budget, updated_at = now(),
             status = case when status = 'completed' and coalesce(x.new_ends_on, ends_on) >= current_date then 'ongoing' else status end,
             alerted = '{}'
       where id = x.campaign_id;
      perform app.notify(x.requested_by, 'campaign.extended', 'Your campaign extension is approved',
        'The campaign now has ' || coalesce(nullif(app.extension_words(x.new_ends_on, x.added_budget), ''), 'no change') || '.',
        'campaign', x.campaign_id);
      perform app.audit('campaign_extended', 'campaign', x.campaign_id, app.extension_words(x.new_ends_on, x.added_budget));
    elsif new.status in ('rejected', 'cancelled') then
      update public.campaign_extensions set status = 'rejected', decided_at = now() where id = x.id;
    end if;
  end if;
  return new;
end $$;

-- The campaign page's request: more budget, a later end date, or both.
create or replace function public.request_campaign_extension(
  p_campaign uuid, p_new_ends_on date, p_added_budget numeric, p_business_case text, p_route text)
returns uuid
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare c public.campaigns; v_tpl uuid; v_sub uuid; v_end date := p_new_ends_on; v_add numeric := greatest(coalesce(p_added_budget, 0), 0);
begin
  c := app.campaign_for_update(p_campaign);
  if c.status not in ('ongoing', 'upcoming') then raise exception 'only a live or upcoming campaign can be extended or given more budget'; end if;
  if v_end is not null and v_end <= c.ends_on then raise exception 'a new end date has to be after %', to_char(c.ends_on, 'DD/MM/YYYY'); end if;
  if v_end is null and v_add = 0 then raise exception 'add budget, a later end date, or both'; end if;
  if coalesce(trim(p_business_case), '') = '' then raise exception 'share the updated business case with Business Finance'; end if;
  if exists (select 1 from public.campaign_extensions where campaign_id = c.id and status = 'pending') then
    raise exception 'an extension is already waiting for approval';
  end if;
  select id into v_tpl from public.form_templates
   where tenant_id = c.tenant_id and on_approval = 'campaign_extension' and status = 'published' limit 1;
  if v_tpl is null then raise exception 'there is no campaign extension form here'; end if;

  insert into public.form_submissions (tenant_id, form_template_id, submitted_by, status, submitted_at)
  values (c.tenant_id, v_tpl, coalesce(app.current_employee(), c.requester_id), 'submitted', now())
  returning id into v_sub;
  insert into public.submission_values (tenant_id, submission_id, field_name, value)
  select c.tenant_id, v_sub, k, v from (values
    ('Campaign', c.name),
    ('Modality', coalesce(c.modality, '')),
    ('Current end date', coalesce(c.ends_on::text, '')),
    ('New end date', coalesce(v_end::text, '')),
    ('Additional budget', v_add::text),
    ('Updated business case', p_business_case),
    ('Approval route', case when p_route = 'Exceptional' then 'Exceptional' else 'Regular' end)) x(k, v);

  insert into public.campaign_extensions (tenant_id, campaign_id, submission_id, new_ends_on, added_budget, business_case, requested_by)
  values (c.tenant_id, c.id, v_sub, v_end, v_add, p_business_case, coalesce(app.current_employee(), c.requester_id));
  insert into public.submission_links (tenant_id, from_id, to_id, note, created_by)
  select c.tenant_id, v_sub, c.submission_id, 'Extends this campaign', app.current_employee()
   where c.submission_id is not null
  on conflict do nothing;

  perform public.build_approval_chain('form_submission', v_sub, v_tpl);
  perform app.audit('campaign_extension_requested', 'campaign', c.id, c.name || ': ' || app.extension_words(v_end, v_add));
  return v_sub;
end $$;

-- A partner's mail asking for more for a campaign: a Campaign Extension
-- request, on the partner's behalf, for the campaign's own approvals.
-- Null when it asks for nothing this can act on (no amount, no later end
-- date), the campaign is not running, or one is already waiting.
create or replace function app.extension_from_mail(p_campaign uuid, p_author text, p_subject text, p_body text, p_fields jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare c public.campaigns; v_tpl uuid; v_sub uuid; v_end date; v_add numeric;
begin
  select * into c from public.campaigns where id = p_campaign;
  if not found or c.status not in ('ongoing', 'upcoming') then return null; end if;
  if exists (select 1 from public.campaign_extensions where campaign_id = c.id and status = 'pending') then return null; end if;
  v_end := app.to_date(p_fields ->> 'New end date');
  if v_end is not null and c.ends_on is not null and v_end <= c.ends_on then v_end := null; end if;
  v_add := greatest(coalesce(app.to_num(p_fields ->> 'Additional budget'), 0), 0);
  if v_end is null and v_add = 0 then return null; end if;
  select id into v_tpl from public.form_templates
   where tenant_id = c.tenant_id and on_approval = 'campaign_extension' and status = 'published' limit 1;
  if v_tpl is null then return null; end if;

  perform set_config('app.on_behalf', 'true', true);
  insert into public.form_submissions (tenant_id, form_template_id, submitted_by, status, submitted_at)
  values (c.tenant_id, v_tpl, coalesce(p_author, c.requester_id), 'submitted', now())
  returning id into v_sub;
  perform set_config('app.on_behalf', 'false', true);
  insert into public.submission_values (tenant_id, submission_id, field_name, value)
  select c.tenant_id, v_sub, k, v from (values
    ('Campaign', c.name),
    ('Modality', coalesce(c.modality, '')),
    ('Current end date', coalesce(c.ends_on::text, '')),
    ('New end date', coalesce(v_end::text, '')),
    ('Additional budget', v_add::text),
    ('Updated business case', coalesce(p_subject, '') || E'\n\n' || coalesce(left(p_body, 8000), '')),
    ('Approval route', case when c.exceptional then 'Exceptional' else 'Regular' end)) x(k, v);
  insert into public.campaign_extensions (tenant_id, campaign_id, submission_id, new_ends_on, added_budget, business_case, requested_by)
  values (c.tenant_id, c.id, v_sub, v_end, v_add, left(p_body, 8000), coalesce(p_author, c.requester_id));
  insert into public.submission_links (tenant_id, from_id, to_id, note, created_by)
  select c.tenant_id, v_sub, c.submission_id, 'Extends this campaign', coalesce(p_author, c.requester_id)
   where c.submission_id is not null
  on conflict do nothing;
  perform public.build_approval_chain('form_submission', v_sub, v_tpl);
  perform app.audit('campaign_extension_requested', 'campaign', c.id, c.name || ' by email: ' || app.extension_words(v_end, v_add));
  return v_sub;
end $$;

create or replace function app.receive_mail(p_from text, p_subject text, p_body text, p_attachments text[], p_fields jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  t record; v_addr text; v_domain text; v_ref text; s record; v_sid uuid; v_author text; v_tpl uuid; v_sub uuid; r record;
  v_outcome text; v_reason text; v_camp uuid; v_asks boolean;
begin
  select * into t from public.tenants where id = app.current_tenant();
  v_addr := lower(trim(coalesce(substring(p_from from '<([^>]+)>'), p_from)));
  v_domain := split_part(v_addr, '@', 2);
  v_ref := substring(coalesce(p_subject, '') from 'AMS-\d{4}-\d{5}');
  -- Asking for more budget or more time: an amount or a date under those
  -- labels, or the subject saying so.
  v_asks := coalesce(p_fields ->> 'Additional budget', '') <> '' or coalesce(p_fields ->> 'New end date', '') <> ''
            or coalesce(p_subject, '') ~* '(more|additional|extra|increase[ds]?|top[- ]?up)\s+(the\s+)?budget|budget\s+(increase|top[- ]?up|extension)|extend|extension';

  if v_ref is not null then
    select id into v_sid from public.form_submissions where tenant_id = t.id and ref_number = v_ref;
  end if;

  -- Somebody we know: an employee, or a partner's domain.
  select employee_id into v_author from public.employees where tenant_id = t.id and lower(email) = v_addr limit 1;
  if v_author is null and v_domain <> '' and v_domain = any (t.inbound_domains) then
    v_author := coalesce(app.partner_requester(v_domain), t.inbound_poc);
  end if;

  -- More for a running campaign: the campaign its ticket or NFA became, or
  -- the one it names.
  if v_asks and v_author is not null then
    v_camp := case when v_ref is not null then app.find_campaign(t.id, v_ref) end;
    if v_camp is null and v_sid is null then v_camp := app.find_campaign(t.id, p_fields ->> 'Campaign name'); end if;
    if v_camp is not null then
      v_sub := app.extension_from_mail(v_camp, v_author, p_subject, p_body, p_fields);
      if v_sub is not null then
        perform app.log_event(null, 'form_submission', v_sub, null, 'email_received', p_subject, v_addr);
        v_outcome := 'ticket'; v_reason := 'campaign extension';
      end if;
    end if;
  end if;

  if v_outcome is not null then
    null;
  elsif v_sid is not null then
    select * into s from public.form_submissions where id = v_sid;
    -- A reply about a ticket — a UAT result, say — goes on the ticket.
    -- A note needs an author here: an outsider's mail is filed under the
    -- partner point of contact, or the requester.
    v_author := coalesce((select employee_id from public.employees where tenant_id = t.id and lower(email) = v_addr limit 1),
                         t.inbound_poc, s.submitted_by);
    insert into public.ticket_notes (tenant_id, submission_id, author_id, body)
    values (t.id, s.id, v_author,
            'Email from ' || v_addr || ': ' || coalesce(p_subject, '') || E'\n\n' || coalesce(left(p_body, 4000), '')
            || case when cardinality(coalesce(p_attachments, '{}')) > 0
                    then E'\n\nAttached: ' || array_to_string(p_attachments, ', ') else '' end);
    perform app.log_event(null, 'form_submission', s.id, v_author, 'email_received', p_subject, v_addr);
    perform app.campaign_uat(s.id, v_addr, p_subject, p_body);
    for r in
      select distinct who from (
        select s.submitted_by as who
        union select ar.approver_user_id from public.approval_requests ar
         where ar.submission_id = s.id and ar.status in ('pending', 'approved', 'clarification')) x
       where who is not null
    loop
      perform app.notify(r.who, 'note.added', 'An email was added to ' || v_ref,
        'From ' || v_addr || ': ' || coalesce(p_subject, ''), 'form_submission', s.id);
    end loop;
    v_outcome := 'note'; v_sub := s.id;
  elsif v_domain <> '' and v_domain = any (t.inbound_domains) then
    -- A partner's request: a ticket for the telecom team to check.
    select id into v_tpl from public.form_templates
     where tenant_id = t.id and name = coalesce(t.inbound_form, 'MNO Campaign Request') and status = 'published';
    if v_tpl is null or t.inbound_poc is null then
      v_outcome := 'rejected'; v_reason := 'no form or point of contact is set for partner mail';
    else
      v_author := app.partner_requester(v_domain);
      perform set_config('app.on_behalf', 'true', true);
      insert into public.form_submissions (tenant_id, form_template_id, submitted_by, status, submitted_at)
      values (t.id, v_tpl, coalesce(v_author, t.inbound_poc), 'submitted', now()) returning id into v_sub;
      perform set_config('app.on_behalf', 'false', true);
      insert into public.submission_values (tenant_id, submission_id, field_name, value)
      select t.id, v_sub, k, v from (values
        ('Partner', coalesce((select name from public.employees where tenant_id = t.id and employee_id = v_author), v_domain)),
        ('Sender', v_addr), ('Subject', coalesce(p_subject, '')),
        ('Request details', coalesce(left(p_body, 8000), ''))) x(k, v);
      insert into public.submission_values (tenant_id, submission_id, field_name, value)
      select t.id, v_sub, f.field_name, left(p_fields ->> f.field_name, 2000)
        from public.form_fields f
       where f.form_template_id = v_tpl
         and coalesce(p_fields ->> f.field_name, '') <> ''
         and f.field_name not in ('Partner', 'Sender', 'Subject', 'Request details');
      perform public.build_approval_chain('form_submission', v_sub, v_tpl);
      perform app.log_event(null, 'form_submission', v_sub, null, 'email_received', p_subject, v_addr);
      v_outcome := 'ticket';
    end if;
  else
    v_outcome := 'rejected';
    v_reason := case when v_ref is not null then 'it quotes ' || v_ref || ', which is not a ticket here'
                     else 'mail from ' || coalesce(nullif(v_domain, ''), 'an unknown sender') || ' is not from a partner domain' end;
  end if;

  insert into public.inbound_mail (tenant_id, from_address, subject, body_text, attachments, outcome, reason, submission_id)
  values (t.id, v_addr, p_subject, left(p_body, 20000), coalesce(p_attachments, '{}'), v_outcome, v_reason, v_sub);
  return jsonb_build_object('outcome', v_outcome, 'reason', v_reason, 'submission_id', v_sub,
    'reference', (select ref_number from public.form_submissions where id = v_sub));
end $$;

-- The email page's "more budget" sample names a running campaign; whoever
-- tries inbound mail may not otherwise see the campaigns, so only a name.
create or replace function public.sample_running_campaign()
returns text
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select name from public.campaigns
   where tenant_id = app.current_tenant() and status = 'ongoing'
   order by created_at desc, name limit 1
$$;

grant execute on function public.match_campaign(text) to app_api;
grant execute on function public.sample_running_campaign() to app_api;
grant execute on function public.request_campaign_extension(uuid, date, numeric, text, text) to app_api;
grant execute on all functions in schema app to app_api;

commit;
