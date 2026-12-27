begin;
alter table public.lsp_members add column if not exists session_revoked_at timestamptz;
-- Each authenticated request must belong to a still-existing Auth session.
-- A cutoff invalidates even a refreshed token from an older session.
create or replace function lsp_internal.session_access()
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from auth.sessions s
    where s.id = case when (auth.jwt()->>'session_id') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then (auth.jwt()->>'session_id')::uuid else null end
      and s.user_id=auth.uid()
      and not exists (
        select 1 from public.lsp_members m where m.user_id=s.user_id
          and m.session_revoked_at is not null and s.created_at <= m.session_revoked_at
      )
  );
$$;
revoke all on function lsp_internal.session_access() from public,anon;
grant execute on function lsp_internal.session_access() to authenticated,service_role;
-- Browser administrators cannot edit the cutoff or use it to reactivate an old session.
create or replace function lsp_internal.guard_session_revocation()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if TG_OP='INSERT' then
    if new.session_revoked_at is not null and coalesce(auth.role(),'') in ('anon','authenticated') then
      raise exception 'Solo el panel privado puede cerrar sesiones' using errcode='42501';
    end if;
    if new.session_revoked_at is not null or new.status='suspended' then new.session_revoked_at=clock_timestamp(); end if;
  else
    if old.session_revoked_at is distinct from new.session_revoked_at and coalesce(auth.role(),'') in ('anon','authenticated') then
      raise exception 'Solo el panel privado puede cerrar sesiones' using errcode='42501';
    end if;
    if old.session_revoked_at is distinct from new.session_revoked_at or old.status is distinct from new.status or old.role is distinct from new.role then
      new.session_revoked_at=clock_timestamp();
    end if;
  end if;
  return new;
end;
$$;
revoke all on function lsp_internal.guard_session_revocation() from public,anon,authenticated;
drop trigger if exists lsp_guard_session_revocation on public.lsp_members;
create trigger lsp_guard_session_revocation before insert or update on public.lsp_members
for each row execute function lsp_internal.guard_session_revocation();
-- The existing per-user membership lookup is also the client's remote-lock check.
create policy lsp_member_session_guard on public.lsp_members as restrictive for all to authenticated
using ((select lsp_internal.session_access())) with check ((select lsp_internal.session_access()));
-- Existing access functions preserve their role, publication, enrollment and expiry checks.
create or replace function lsp_internal.is_admin() returns boolean
language sql stable security definer set search_path='' as $$
select lsp_internal.session_access() and exists(select 1 from public.lsp_members m where m.user_id=(select auth.uid()) and m.role='admin' and m.status='active')
$$;
create or replace function lsp_internal.is_member() returns boolean
language sql stable security definer set search_path='' as $$
select lsp_internal.session_access() and exists(select 1 from public.lsp_members m where m.user_id=(select auth.uid()) and m.status='active')
$$;
create or replace function lsp_internal.section_allowed(section_name text) returns boolean
language sql stable security definer set search_path='' as $$
select lsp_internal.session_access() and (lsp_internal.is_admin() or exists (
  select 1 from public.lsp_members m where m.user_id=auth.uid() and m.status='active'
  and (m.expires_at is null or m.expires_at>now()) and (
    m.allowed_sections is null or
    (case section_name when 'Señas Internacionales (IS)' then 'IS' when 'Lengua de Señas Americana (ASL)' then 'ASL'
     when 'Contenido para profesores' then 'Profesores' else section_name end)=any(m.allowed_sections)
  )
))
$$;
create or replace function lsp_internal.course_admin() returns boolean
language sql stable security definer set search_path='' as $$
select lsp_internal.is_admin()
$$;
create or replace function lsp_internal.course_access(c uuid) returns boolean
language sql stable security definer set search_path='' as $$
select lsp_internal.session_access() and (lsp_internal.course_admin() or
  (exists(select 1 from public.lsp_members m where m.user_id=auth.uid() and m.status='active' and (m.expires_at is null or m.expires_at>now()))
   and exists(select 1 from public.lsp_courses x join public.lsp_course_enrollments e on e.course_id=x.id where x.id=c and x.published and e.user_id=auth.uid() and e.active and (e.expires_at is null or e.expires_at>now()))))
$$;
create or replace function lsp_internal.course_catalog_access(c uuid) returns boolean
language sql stable security definer set search_path='' as $$
select lsp_internal.session_access() and (lsp_internal.course_admin() or (
  exists(select 1 from public.lsp_members m where m.user_id=auth.uid() and m.status='active' and (m.expires_at is null or m.expires_at>now()))
  and exists(select 1 from public.lsp_course_enrollments e where e.course_id=c and e.user_id=auth.uid() and e.active and (e.expires_at is null or e.expires_at>now()))
))
$$;
commit;
