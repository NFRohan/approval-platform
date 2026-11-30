-- =====================================================================
-- A form's configuration changes, named.
--
-- The configuration log (db/009_sow_gaps.sql, "audit log of configuration
-- changes", SOW v1.1 §2.1 UAT) said only how many: "fields: 5 added". It
-- now says which, so the activity log can list them: the fields by their
-- names, approval steps by their stage, money bands by where they start,
-- notification rules by who they tell. Items are joined with " · ".
--
--   Leave Application — fields: 2 added: Reason · Handover note
--   Leave Application — fields: Leave type (field config, is required)
-- =====================================================================

begin;

-- What one row of a form's configuration is called.
create or replace function app.config_item(p_table text, j jsonb)
returns text
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select case p_table
    when 'form_fields' then coalesce(nullif(j ->> 'field_name', ''), 'A field')
    when 'approval_rules' then coalesce(nullif(j ->> 'stage_label', ''),
      (select e.name from public.employees e where e.tenant_id = (j ->> 'tenant_id')::uuid and e.employee_id = j ->> 'approver_user_id'),
      nullif(replace(j ->> 'label', '_', ' '), ''), 'An approver')
    when 'approval_slabs' then 'From ' || coalesce(to_char((j ->> 'min_amount')::numeric, 'FM999,999,999,990'), '0')
    when 'notification_rules' then coalesce(
      (select e.name from public.employees e where e.tenant_id = (j ->> 'tenant_id')::uuid and e.employee_id = j ->> 'notifyee_user_id'),
      nullif(j ->> 'notifyee_user_id', ''), nullif(j ->> 'label', ''), 'A person')
    else '' end
$$;

create or replace function app.audit_config_insert()
returns trigger language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_forms uuid[]; v_what text[]; v_tenants uuid[];
begin
  if tg_table_name = 'form_templates' then
    select array_agg(id), array_agg('created'::text), array_agg(tenant_id) into v_forms, v_what, v_tenants from new_rows;
  else
    select array_agg(f), array_agg(n || ' added: ' || items), array_agg(t) into v_forms, v_what, v_tenants
      from (select (to_jsonb(r) ->> 'form_template_id')::uuid f, r.tenant_id t, count(*) n,
                   string_agg(app.config_item(tg_table_name, to_jsonb(r)), ' · '
                     order by coalesce((to_jsonb(r) ->> 'order_index')::int, (to_jsonb(r) ->> 'step_index')::int, 0)) items
              from new_rows r group by 1, 2) x;
  end if;
  perform app.log_config(tg_table_name, 'insert', v_forms, v_what, v_tenants);
  return null;
end $$;

create or replace function app.audit_config_delete()
returns trigger language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_forms uuid[]; v_what text[]; v_tenants uuid[];
begin
  if tg_table_name = 'form_templates' then
    select array_agg(id), array_agg('deleted (' || name || ')'), array_agg(tenant_id) into v_forms, v_what, v_tenants from old_rows;
  else
    select array_agg(f), array_agg(n || ' removed: ' || items), array_agg(t) into v_forms, v_what, v_tenants
      from (select (to_jsonb(r) ->> 'form_template_id')::uuid f, r.tenant_id t, count(*) n,
                   string_agg(app.config_item(tg_table_name, to_jsonb(r)), ' · '
                     order by coalesce((to_jsonb(r) ->> 'order_index')::int, (to_jsonb(r) ->> 'step_index')::int, 0)) items
              from old_rows r group by 1, 2) x;
  end if;
  perform app.log_config(tg_table_name, 'delete', v_forms, v_what, v_tenants);
  return null;
end $$;

-- An update names each changed item and what about it; the form's own
-- row says what changed, and how its status moved.
create or replace function app.audit_config_update()
returns trigger language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_forms uuid[]; v_what text[]; v_tenants uuid[];
begin
  select array_agg(f), array_agg(what), array_agg(t) into v_forms, v_what, v_tenants from (
    select f, t, string_agg(item, ' · ' order by item) what from (
      select coalesce((to_jsonb(n) ->> 'form_template_id')::uuid, (to_jsonb(n) ->> 'id')::uuid) f, n.tenant_id t,
             case when tg_table_name = 'form_templates' then keys
                  else app.config_item(tg_table_name, to_jsonb(n)) || ' (' || keys || ')' end item
        from new_rows n
        join old_rows o on (to_jsonb(o) ->> 'id') = (to_jsonb(n) ->> 'id')
        cross join lateral (
          select string_agg(distinct
                   case when k.key = 'status' then 'status ' || coalesce(to_jsonb(o) ->> 'status', '—') || ' → ' || coalesce(to_jsonb(n) ->> 'status', '—')
                        when k.key = 'order_index' then 'moved'
                        else replace(k.key, '_', ' ') end, ', ') keys
            from jsonb_each(to_jsonb(n)) k
           where (to_jsonb(o) -> k.key) is distinct from k.value
             and k.key not in ('updated_at', 'created_at', 'tenant_id')) d
       where d.keys is not null) rows_changed
     group by f, t) x;
  perform app.log_config(tg_table_name, 'update', v_forms, v_what, v_tenants);
  return null;
end $$;

commit;
