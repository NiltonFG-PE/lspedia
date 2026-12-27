-- Aplicar DESPUÉS de cursos.sql. Función exclusiva del servidor de Apps Script.
-- No concede permisos a usuarios web ni modifica permisos generales de miembros.
begin;
create or replace function public.lsp_set_course_enrollment_publisher(
 target_user uuid, target_course uuid, new_plan text, new_active boolean,
 new_expiry timestamptz, expected jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 member_row public.lsp_members%rowtype;
 course_row public.lsp_courses%rowtype;
 old_row public.lsp_course_enrollments%rowtype;
 new_row public.lsp_course_enrollments%rowtype;
begin
 if coalesce(auth.role(),'') <> 'service_role' then
   raise exception 'Acceso denegado' using errcode='42501';
 end if;
 if new_plan is null or new_plan not in ('grabado','asesorias') or new_active is null then
   raise exception 'Modalidad o estado inválido';
 end if;
 -- Serializa operaciones del publicador sin ampliar permisos de la tabla existente.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_user::text,0));
 select * into member_row from public.lsp_members where user_id=target_user;
 if not found or member_row.role <> 'member' then raise exception 'Cuenta de miembro no válida'; end if;
 if new_active and (member_row.status <> 'active' or (member_row.expires_at is not null and member_row.expires_at <= now())) then
   raise exception 'Activa primero el acceso general del miembro';
 end if;
 select * into course_row from public.lsp_courses where id=target_course;
 if not found then raise exception 'Curso no encontrado'; end if;
 select * into old_row from public.lsp_course_enrollments
  where user_id=target_user and course_id=target_course for update;
 if found then
   if expected is null or jsonb_typeof(expected) <> 'object'
      or expected->>'id' is distinct from old_row.id::text
      or expected->>'plan' is distinct from old_row.plan
      or (expected->>'active')::boolean is distinct from old_row.active
      or (expected->>'expires_at')::timestamptz is distinct from old_row.expires_at then
     raise exception 'La inscripción cambió. Actualiza antes de continuar';
   end if;
   update public.lsp_course_enrollments set plan=new_plan,active=new_active,expires_at=new_expiry
    where id=old_row.id returning * into new_row;
 else
   if expected is not null then raise exception 'La inscripción cambió. Actualiza antes de continuar'; end if;
   if not new_active then raise exception 'Primero autoriza una inscripción'; end if;
   insert into public.lsp_course_enrollments(course_id,user_id,plan,active,expires_at)
     values(target_course,target_user,new_plan,new_active,new_expiry)
     on conflict(course_id,user_id) do nothing returning * into new_row;
   if new_row.id is null then raise exception 'La inscripción cambió. Actualiza antes de continuar'; end if;
 end if;
 return jsonb_build_object('ok',true,'enrollment',to_jsonb(new_row));
end; $$;
revoke all on function public.lsp_set_course_enrollment_publisher(uuid,uuid,text,boolean,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.lsp_set_course_enrollment_publisher(uuid,uuid,text,boolean,timestamptz,jsonb) to service_role;
commit;
