-- =====================================================================
-- The MNO forms ask for the campaign itself.
--
-- "This ticket will include all the campaign info's shared by the MNO
-- POC along with additional NFA information (shared by finance) which is
-- preloaded in the ticket" (SOW v1.1, Commercial, chart 1, box 5).
--
-- A partner's mail used to land as Partner, Sender, Subject and the whole
-- text, and the NFA after it asked only for its type and cost, so the
-- campaign was read and typed again by hand. The partner writes it as
-- labelled lines; the server reads them (src/lib/campaign-mail.ts) into
-- these fields on the ticket, and the NFA, asking the same questions,
-- starts with them filled in (app.spawn_followup carries answers by
-- name). The whole mail is still kept in Request details.
--
-- Added after Subject, once, to every MNO form that lacks them —
-- the template and the evaluations issued from it alike.
-- =====================================================================

begin;

create or replace function app.ensure_field(
  p_form uuid, p_name text, p_type text, p_after text, p_required boolean, p_config jsonb
) returns boolean
language plpgsql
set search_path = public, app, pg_temp
as $$
declare v_tenant uuid; v_at int;
begin
  if exists (select 1 from public.form_fields where form_template_id = p_form and field_name = p_name) then
    return false;
  end if;
  select tenant_id into v_tenant from public.form_templates where id = p_form;
  select order_index + 1 into v_at from public.form_fields where form_template_id = p_form and field_name = p_after;
  if v_at is null then
    select coalesce(max(order_index), -1) + 1 into v_at from public.form_fields where form_template_id = p_form;
  end if;
  update public.form_fields set order_index = order_index + 1 where form_template_id = p_form and order_index >= v_at;
  insert into public.form_fields (tenant_id, form_template_id, field_type, field_name, order_index, is_required, field_config)
  values (v_tenant, p_form, p_type, p_name, v_at, p_required, coalesce(p_config, '{}'::jsonb));
  return true;
end $$;

do $$
declare
  f record; spec record; v_after text;
begin
  for f in select id, name from public.form_templates where name in ('MNO Campaign Request', 'MNO Campaign NFA') loop
    v_after := 'Subject';
    for spec in select * from (values
      (1,  'Campaign name',       'text',     '{}'),
      (2,  'Start date',          'date',     '{}'),
      (3,  'End date',            'date',     '{}'),
      (4,  'Offer',               'textarea', '{}'),
      (5,  'Cap per customer',    'text',     '{}'),
      (6,  'Channels',            'text',     '{}'),
      (7,  'Target customers',    'number',   '{}'),
      (8,  'Target transactions', 'number',   '{}'),
      (9,  'Estimated volume',    'money',    '{"helper":"Transaction or recharge volume the campaign is expected to bring"}'),
      (10, 'Cost sharing',        'text',     '{}'),
      (11, 'Total cost',          'money',    '{"helper":"bKash''s share of the cost, as the partner put it"}'),
      (12, 'Communication',       'textarea', '{}')
    ) x(n, name, kind, config) order by n
    loop
      -- The NFA asks for its total cost already, and requires it; it stays.
      -- Each new one goes after the last added, so they stay together.
      if app.ensure_field(f.id, spec.name, spec.kind, v_after, false, spec.config::jsonb) then
        v_after := spec.name;
      end if;
    end loop;
  end loop;
end $$;

commit;
