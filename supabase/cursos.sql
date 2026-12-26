-- Aditiva. Ejecutar solamente después de miembros-existing.sql y miembros-mejoras.sql.
begin;
create table if not exists public.lsp_courses (
 id uuid primary key default gen_random_uuid(), title text not null, subtitle text not null default '', description text not null default '', published boolean not null default false
);
create table if not exists public.lsp_course_modules (
 id uuid primary key default gen_random_uuid(), course_id uuid not null references public.lsp_courses(id), title text not null, description text not null default '', position integer not null default 0, published boolean not null default false, unique(id,course_id)
);
create table if not exists public.lsp_course_lessons (
 id uuid primary key default gen_random_uuid(), module_id uuid not null references public.lsp_course_modules(id), title text not null, description text not null default '', position integer not null default 0,published boolean not null default false, duration_minutes integer check(duration_minutes>=0),
 main_url text,main_path text,sign_url text,sign_path text,caption_url text,caption_path text,sign_offset numeric not null default 0,unique(id,module_id)
);
create table if not exists public.lsp_course_resources (
 id uuid primary key default gen_random_uuid(),module_id uuid not null references public.lsp_course_modules(id),lesson_id uuid, title text not null,kind text not null check(kind in ('text','pdf','image','link')),body text not null default '',url text,storage_path text,position integer not null default 0,published boolean not null default false,
 foreign key(lesson_id,module_id) references public.lsp_course_lessons(id,module_id),
 check((kind='text' and url is null and storage_path is null) or (kind<>'text' and (url is not null or storage_path is not null)))
);
create table if not exists public.lsp_course_enrollments (
 id uuid primary key default gen_random_uuid(),course_id uuid not null references public.lsp_courses(id),user_id uuid not null references auth.users(id),plan text not null check(plan in ('grabado','asesorias')),active boolean not null default true,expires_at timestamptz,unique(course_id,user_id)
);
create table if not exists public.lsp_course_progress (
 user_id uuid not null references auth.users(id),lesson_id uuid not null references public.lsp_course_lessons(id),completed boolean not null default false,primary key(user_id,lesson_id)
);
create index if not exists lsp_course_modules_course on public.lsp_course_modules(course_id);
create index if not exists lsp_course_lessons_module on public.lsp_course_lessons(module_id);
create index if not exists lsp_course_resources_module on public.lsp_course_resources(module_id);
create index if not exists lsp_course_enrollments_user on public.lsp_course_enrollments(user_id);
-- Functions avoid recursive RLS; all object references are qualified, no dynamic SQL.
create or replace function lsp_internal.course_admin() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.lsp_members m where m.user_id=auth.uid() and m.role='admin' and m.status='active')
$$;
create or replace function lsp_internal.course_access(c uuid) returns boolean language sql stable security definer set search_path='' as $$
 select lsp_internal.course_admin() or (exists(select 1 from public.lsp_members m where m.user_id=auth.uid() and m.status='active' and (m.expires_at is null or m.expires_at>now())) and exists(select 1 from public.lsp_courses x join public.lsp_course_enrollments e on e.course_id=x.id where x.id=c and x.published and e.user_id=auth.uid() and e.active and (e.expires_at is null or e.expires_at>now())))
$$;
create or replace function lsp_internal.course_module_access(m uuid) returns boolean language sql stable security definer set search_path='' as $$
 select lsp_internal.course_admin() or exists(select 1 from public.lsp_course_modules x where x.id=m and x.published and lsp_internal.course_access(x.course_id))
$$;
create or replace function lsp_internal.course_lesson_access(l uuid) returns boolean language sql stable security definer set search_path='' as $$
 select lsp_internal.course_admin() or exists(select 1 from public.lsp_course_lessons x where x.id=l and x.published and lsp_internal.course_module_access(x.module_id))
$$;
create or replace function lsp_internal.course_resource_access(r uuid) returns boolean language sql stable security definer set search_path='' as $$
 select lsp_internal.course_admin() or exists(select 1 from public.lsp_course_resources x where x.id=r and x.published and lsp_internal.course_module_access(x.module_id) and (x.lesson_id is null or lsp_internal.course_lesson_access(x.lesson_id)))
$$;
create or replace function lsp_internal.course_file_access(p text) returns boolean language sql stable security definer set search_path='' as $$
 select lsp_internal.course_admin() or exists(select 1 from public.lsp_course_lessons x where p in (x.main_path,x.sign_path,x.caption_path) and lsp_internal.course_lesson_access(x.id)) or exists(select 1 from public.lsp_course_resources x where p=x.storage_path and lsp_internal.course_resource_access(x.id))
$$;
revoke all on function lsp_internal.course_admin(),lsp_internal.course_access(uuid),lsp_internal.course_module_access(uuid),lsp_internal.course_lesson_access(uuid),lsp_internal.course_resource_access(uuid),lsp_internal.course_file_access(text) from public,anon;
grant execute on function lsp_internal.course_admin(),lsp_internal.course_access(uuid),lsp_internal.course_module_access(uuid),lsp_internal.course_lesson_access(uuid),lsp_internal.course_resource_access(uuid),lsp_internal.course_file_access(text) to authenticated;
do $$ declare t text; begin
 foreach t in array array['lsp_courses','lsp_course_modules','lsp_course_lessons','lsp_course_resources','lsp_course_enrollments','lsp_course_progress'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon,authenticated',t);
 execute format('grant select,insert,update on public.%I to authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 execute format('drop policy if exists course_read on public.%I',t);
 execute format('drop policy if exists course_admin_write on public.%I',t);
 if t<>'lsp_course_progress' then
 execute format('create policy course_admin_write on public.%I for all to authenticated using (lsp_internal.course_admin()) with check (lsp_internal.course_admin())',t);
 end if;
 end loop;
end $$;
create policy course_read on public.lsp_courses for select to authenticated using (lsp_internal.course_access(id));
create policy course_read on public.lsp_course_modules for select to authenticated using (lsp_internal.course_module_access(id));
create policy course_read on public.lsp_course_lessons for select to authenticated using (lsp_internal.course_lesson_access(id));
create policy course_read on public.lsp_course_resources for select to authenticated using (lsp_internal.course_resource_access(id));
create policy course_read on public.lsp_course_enrollments for select to authenticated using (lsp_internal.course_admin() or (user_id=auth.uid() and lsp_internal.course_access(course_id)));
drop policy if exists course_progress_insert on public.lsp_course_progress;
drop policy if exists course_progress_update on public.lsp_course_progress;
create policy course_read on public.lsp_course_progress for select to authenticated using (user_id=auth.uid() and lsp_internal.course_lesson_access(lesson_id));
create policy course_progress_insert on public.lsp_course_progress for insert to authenticated with check (user_id=auth.uid() and lsp_internal.course_lesson_access(lesson_id));
create policy course_progress_update on public.lsp_course_progress for update to authenticated using (user_id=auth.uid() and lsp_internal.course_lesson_access(lesson_id)) with check (user_id=auth.uid() and lsp_internal.course_lesson_access(lesson_id));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('lsp-course-materials','lsp-course-materials',false,25000000,array['application/pdf','image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','text/vtt'])
on conflict(id) do update set public=false,file_size_limit=25000000,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists course_files_read on storage.objects;
drop policy if exists course_files_insert on storage.objects;
drop policy if exists course_files_read_guard on storage.objects;
drop policy if exists course_files_insert_guard on storage.objects;
drop policy if exists course_files_update_guard on storage.objects;
drop policy if exists course_files_delete_guard on storage.objects;
create policy course_files_read on storage.objects for select to authenticated using(bucket_id='lsp-course-materials' and lsp_internal.course_file_access(name));
create policy course_files_insert on storage.objects for insert to authenticated with check(bucket_id='lsp-course-materials' and lsp_internal.course_admin());
-- Prevent an existing broad storage policy from granting access to this bucket.
create policy course_files_read_guard on storage.objects as restrictive for select to authenticated using(bucket_id<>'lsp-course-materials' or lsp_internal.course_file_access(name));
create policy course_files_insert_guard on storage.objects as restrictive for insert to authenticated with check(bucket_id<>'lsp-course-materials' or lsp_internal.course_admin());
create policy course_files_update_guard on storage.objects as restrictive for update to authenticated using(bucket_id<>'lsp-course-materials') with check(bucket_id<>'lsp-course-materials');
create policy course_files_delete_guard on storage.objects as restrictive for delete to authenticated using(bucket_id<>'lsp-course-materials');
drop policy if exists course_files_anon_guard on storage.objects;
create policy course_files_anon_guard on storage.objects as restrictive for all to anon using(bucket_id<>'lsp-course-materials') with check(bucket_id<>'lsp-course-materials');
-- Draft seed; modules are a proposal awaiting review, not completed lessons.
do $$ declare c uuid; begin
 if not exists(select 1 from public.lsp_courses where title='IA a tu alcance') then
 insert into public.lsp_courses(title,subtitle,description) values ('IA a tu alcance','Herramientas prácticas para estudiar y trabajar','Aprende a utilizar la IA para resolver tareas cotidianas, desarrollar proyectos y estudiar a tu ritmo.') returning id into c;
 insert into public.lsp_course_modules(course_id,title,position) values
 (c,'Conociendo la inteligencia artificial',1),(c,'Aprende a comunicarte con la IA',2),(c,'IA para estudiar, trabajar y emprender',3),(c,'Creación de imágenes con IA',4),(c,'Creación de videos con IA',5),(c,'IA, accesibilidad y lengua de señas',6),(c,'Agentes de IA y automatización',7),(c,'De una idea a un proyecto real',8);
 end if;
end $$;
commit;
