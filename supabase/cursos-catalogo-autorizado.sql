-- Show course metadata to an enrolled active member, without publishing lessons.
begin;
create or replace function lsp_internal.course_catalog_access(c uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select lsp_internal.course_admin() or (
   exists(select 1 from public.lsp_members m where m.user_id=auth.uid()
          and m.status='active' and (m.expires_at is null or m.expires_at>now()))
   and exists(select 1 from public.lsp_course_enrollments e
              where e.course_id=c and e.user_id=auth.uid() and e.active
              and (e.expires_at is null or e.expires_at>now()))
 )
$$;
revoke all on function lsp_internal.course_catalog_access(uuid) from public,anon;
grant execute on function lsp_internal.course_catalog_access(uuid) to authenticated;
alter policy course_read on public.lsp_courses using (lsp_internal.course_catalog_access(id));
alter policy course_read on public.lsp_course_enrollments using
 (lsp_internal.course_admin() or (user_id=auth.uid() and lsp_internal.course_catalog_access(course_id)));
-- Existing course_access still requires publication; modules, lessons, resources and files unchanged.
commit;
