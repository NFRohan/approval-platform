-- =====================================================================
-- A form as the start of another.
--
-- "Make a copy" on a form: a new draft with the same questions, approval
-- route (stages, tracks, conditions, money bands), notification rules,
-- clearance checklist and settings (who may raise it, what follows its
-- approval, classification, keywords, forwarding). Its requests stay with
-- the original. Only somebody who may design the original can copy it,
-- and the copy belongs to the same division (SOW v1.1, Form Builder:
-- "Workflow can be modified by central admin and division admin").
-- =====================================================================

begin;

create or replace function public.copy_form(p_form uuid, p_name text default null)
returns uuid
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  f public.form_templates;
  v_new uuid;
  v_base text;
  v_name text;
  v_n int := 1;
  v_me text := app.current_employee();
begin
  select * into f from public.form_templates where id = p_form and tenant_id = app.current_tenant();
  if f.id is null then raise exception 'there is no such form'; end if;
  if not app.may_design(f.owner_department, 'forms.build') then
    raise exception 'copying this form needs the right to design %''s forms', coalesce(f.owner_department, 'the organisation''s');
  end if;

  -- A name no other form here has.
  v_base := coalesce(nullif(trim(p_name), ''), 'Copy of ' || f.name);
  v_name := v_base;
  while exists (select 1 from public.form_templates where tenant_id = f.tenant_id and lower(name) = lower(v_name)) loop
    v_n := v_n + 1;
    v_name := v_base || ' (' || v_n || ')';
  end loop;

  insert into public.form_templates (tenant_id, name, category, created_by, status, followup_template_id, audience_departments,
                                     classification, keywords, on_approval, forward_within_line, audience_roles, owner_department)
  values (f.tenant_id, v_name, f.category, coalesce(v_me, f.created_by), 'draft', f.followup_template_id, f.audience_departments,
          f.classification, f.keywords, f.on_approval, f.forward_within_line, f.audience_roles, f.owner_department)
  returning id into v_new;

  insert into public.form_fields (tenant_id, form_template_id, field_type, field_name, field_config, order_index, is_required)
  select tenant_id, v_new, field_type, field_name, field_config, order_index, is_required
    from public.form_fields where form_template_id = p_form;

  insert into public.approval_rules (tenant_id, form_template_id, approver_user_id, deadline_days, is_auto_added, label, step_index,
                                     subject_type, quorum, condition, stage_label, lane, position, require_signature, flag,
                                     remind_hours, warn_hours, escalate_days, escalate_levels)
  select tenant_id, v_new, approver_user_id, deadline_days, is_auto_added, label, step_index,
         subject_type, quorum, condition, stage_label, lane, position, require_signature, flag,
         remind_hours, warn_hours, escalate_days, escalate_levels
    from public.approval_rules where form_template_id = p_form;

  insert into public.approval_slabs (tenant_id, form_template_id, min_amount, max_amount, approver_user_id, order_index)
  select tenant_id, v_new, min_amount, max_amount, approver_user_id, order_index
    from public.approval_slabs where form_template_id = p_form;

  insert into public.notification_rules (tenant_id, form_template_id, notifyee_user_id, is_auto_added, label, events, condition)
  select tenant_id, v_new, notifyee_user_id, is_auto_added, label, events, condition
    from public.notification_rules where form_template_id = p_form;

  insert into public.checklist_items (tenant_id, form_template_id, track, item, position, active, created_by)
  select tenant_id, v_new, track, item, position, active, coalesce(v_me, created_by)
    from public.checklist_items where form_template_id = p_form;

  insert into public.activity_log (tenant_id, actor_id, action, entity_type, entity_id, detail)
  values (f.tenant_id, v_me, 'created', 'form_template', v_new, 'Copied from ' || f.name);
  return v_new;
end $$;
revoke all on function public.copy_form(uuid, text) from public;
grant execute on function public.copy_form(uuid, text) to app_api;

commit;
