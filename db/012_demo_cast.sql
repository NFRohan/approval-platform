-- =====================================================================
-- A smaller cast for a focused demonstration.
--
-- An evaluation has twenty-odd people, each needed somewhere in the
-- whole system. A demonstration of part of it (SOW v1.1's additions: the
-- ABC Portal and the commercial flows) needs a dozen; the rest crowd the
-- persona switcher and the Roles page. Nobody is removed — they stay in
-- the organisation, their history and their place in routes intact:
--
--   tenants.persona_cast  the people the switcher offers; empty or null
--                         offers everyone, as before
--   roles 'archived'      a role set aside: it grants nothing (permissions
--                         come from active roles only) and the Roles page
--                         leaves it out; it can be made active again
-- =====================================================================

begin;

alter table public.tenants add column if not exists persona_cast text[];

do $$
declare c text;
begin
  -- The status check, whatever it was named, admits 'archived'.
  for c in select con.conname from pg_constraint con
            where con.conrelid = 'public.roles'::regclass and con.contype = 'c'
              and pg_get_constraintdef(con.oid) like '%status%pending%active%rejected%'
              and pg_get_constraintdef(con.oid) not like '%archived%'
  loop
    execute format('alter table public.roles drop constraint %I', c);
  end loop;
  if not exists (select 1 from pg_constraint where conrelid = 'public.roles'::regclass and conname = 'roles_status_check') then
    alter table public.roles add constraint roles_status_check check (status in ('pending', 'active', 'rejected', 'archived'));
  end if;
end $$;

commit;
