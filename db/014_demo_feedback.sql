-- =====================================================================
-- Two settings an organisation may want for a demonstration, or for good.
--
-- 1. Required answers that do not block.
--    tenants.enforce_required (default true). Off, a form still marks its
--    required questions with a star, but a request goes in with any of
--    them left blank: the forms are long, and a demonstration has no time
--    to fill every one. Answers that are given are still checked (a
--    number's range, a date range's two ends, a pattern).
--
-- 2. A Commercial workflow designer.
--    "Workflow can be modified by central admin and division admin"
--    (SOW v1.1, Form Builder; app.may_design): the Commercial division's
--    campaign manager changes the routes and settings of Commercial's own
--    forms, and nobody else's — a role limited to Commercial.
-- =====================================================================

begin;

alter table public.tenants add column if not exists enforce_required boolean not null default true;

-- Whether this organisation blocks a request that leaves a required
-- question blank. Anybody signed in may ask; it is the form's behaviour.
create or replace function public.required_fields_enforced()
returns boolean
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select coalesce((select enforce_required from public.tenants where id = app.current_tenant()), true);
$$;
revoke all on function public.required_fields_enforced() from public;
grant execute on function public.required_fields_enforced() to app_api;


create or replace function app.seed_commercial_designer(p_tenant uuid)
returns void
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare v_role uuid; v_who text;
begin
  -- The Commercial division's campaign manager.
  select employee_id into v_who from public.employees
   where tenant_id = p_tenant and active and department = 'Commercial' and designation ilike 'campaign%manager%'
   order by employee_id limit 1;
  if v_who is null then return; end if;
  select id into v_role from public.roles where tenant_id = p_tenant and name = 'Commercial workflow designer';
  if v_role is null then
    insert into public.roles (tenant_id, name, description, permissions, status, created_by, approved_by, scope_department)
    values (p_tenant, 'Commercial workflow designer', 'Changes Commercial''s forms, their approval routes and task settings, and nothing else',
            array['forms.build', 'forms.settings'], 'active', 'EMP-0445', 'EMP-0700', 'Commercial')
    returning id into v_role;
  end if;
  if not exists (select 1 from public.employee_roles where tenant_id = p_tenant and employee_id = v_who and role_id = v_role) then
    insert into public.employee_roles (tenant_id, employee_id, role_id, assigned_by)
    values (p_tenant, v_who, v_role, 'EMP-0445');
  end if;
end $$;

do $$
declare t record;
begin
  for t in select id from public.tenants
            where exists (select 1 from public.departments d where d.tenant_id = tenants.id and d.name = 'Commercial')
              and exists (select 1 from public.employees e where e.tenant_id = tenants.id and e.employee_id = 'EMP-0445')
  loop
    perform app.seed_commercial_designer(t.id);
  end loop;
end $$;

commit;
