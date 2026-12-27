-- Los cambios de rol de administrador quedan reservados al servidor.
-- La eliminación de una cuenta mediante Auth elimina solamente sus propios
-- registros dependientes de inscripción/progreso. No elimina cursos/materiales.
begin;
create or replace function lsp_internal.guard_admin_account()
returns trigger language plpgsql security definer set search_path='' as $$
declare old_admin boolean:=false; new_admin boolean:=false;
begin
  if TG_OP <> 'INSERT' then old_admin:=old.role='admin' and old.status='active'; end if;
  if TG_OP <> 'DELETE' then new_admin:=new.role='admin' and new.status='active'; end if;
  -- No permitir promociones, demociones ni eliminación de administradores
  -- directamente desde una sesión web (incluso una sesión administradora).
  if coalesce(auth.role(),'') in ('anon','authenticated') then
    if TG_OP='INSERT' and new.role='admin' then raise exception 'Solo el propietario puede asignar administradores' using errcode='42501'; end if;
    if TG_OP='UPDATE' and (old.user_id is distinct from new.user_id or old.role is distinct from new.role or (old.role='admin' and old.status is distinct from new.status)) then raise exception 'Solo el propietario puede cambiar el rol' using errcode='42501'; end if;
    if TG_OP='DELETE' then raise exception 'Usa el panel privado para eliminar usuarios' using errcode='42501'; end if;
  end if;
  -- Serializar todos los cambios de administradores antes de consultar el total.
  if old_admin or new_admin then
    perform pg_catalog.pg_advisory_xact_lock(158704, 20261227);
  end if;
  if old_admin and not new_admin then
    if not exists(select 1 from public.lsp_members where role='admin' and status='active' and user_id<>old.user_id) then
      raise exception 'Debe permanecer al menos un administrador activo' using errcode='23514';
    end if;
  end if;
  if TG_OP='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function lsp_internal.guard_admin_account() from public,anon,authenticated;
drop trigger if exists lsp_guard_admin_account on public.lsp_members;
create trigger lsp_guard_admin_account before insert or update or delete on public.lsp_members
for each row execute function lsp_internal.guard_admin_account();
alter table public.lsp_course_enrollments drop constraint lsp_course_enrollments_user_id_fkey,
add constraint lsp_course_enrollments_user_id_fkey foreign key(user_id) references auth.users(id) on delete cascade;
alter table public.lsp_course_progress drop constraint lsp_course_progress_user_id_fkey,
add constraint lsp_course_progress_user_id_fkey foreign key(user_id) references auth.users(id) on delete cascade;
commit;
