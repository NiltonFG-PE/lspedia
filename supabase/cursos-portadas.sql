begin;
alter table public.lsp_courses add column if not exists cover_url text, add column if not exists cover_path text, add column if not exists cover_alt text not null default '';
-- Covers are catalog metadata and are available only to an active enrolled member or admin.
create or replace function lsp_internal.course_file_access(p text) returns boolean language sql stable security definer set search_path='' as $$
 select lsp_internal.course_admin()
 or exists(select 1 from public.lsp_courses c where c.cover_path=p and lsp_internal.course_catalog_access(c.id))
 or exists(select 1 from public.lsp_course_lessons x where p in (x.main_path,x.sign_path,x.caption_path) and lsp_internal.course_lesson_access(x.id))
 or exists(select 1 from public.lsp_course_resources x where p=x.storage_path and lsp_internal.course_resource_access(x.id))
$$;
revoke all on function lsp_internal.course_file_access(text) from public,anon;
grant execute on function lsp_internal.course_file_access(text) to authenticated;
commit;
