/** Cursos individuales. Usa la conexión de servidor ya existente; no expone claves al navegador. */
function lspMiembrosCursosListar(datos) {
  lspMiembrosAuth_(datos);lspMiembrosUsuarioId_(datos.user_id);
  if(!lspMiembrosConfigurado_())throw new Error('Conexión con Supabase pendiente.');
  const id=datos.user_id,perfil=lspMiembrosApi_('lsp_members?select=user_id,role,status,expires_at&user_id=eq.'+id,'get')[0];
  if(!perfil || perfil.role!=='member')throw new Error('Selecciona un usuario con perfil de miembro. No se editan cuentas administradoras.');
  const cursos=lspMiembrosApi_('lsp_courses?select=id,title,subtitle,published&order=title.asc','get');
  const inscripciones=lspMiembrosApi_('lsp_course_enrollments?select=id,course_id,plan,active,expires_at&user_id=eq.'+id,'get');
  return {cursos:cursos,inscripciones:inscripciones,habilitado:perfil.status==='active'&&(!perfil.expires_at||Date.parse(perfil.expires_at)>Date.now()),vencimientoGeneral:perfil.expires_at||null};
}
function lspMiembrosCursoGuardar(datos) {
  lspMiembrosAuth_(datos);lspMiembrosUsuarioId_(datos.user_id);lspMiembrosUsuarioId_(datos.course_id);
  if(!lspMiembrosConfigurado_())throw new Error('Conexión con Supabase pendiente.');
  if(['grabado','asesorias'].indexOf(datos.plan)===-1 || typeof datos.active!=='boolean')throw new Error('Modalidad o estado inválido.');
  if(datos.expected!==null&&(!datos.expected||typeof datos.expected!=='object'||Array.isArray(datos.expected)))throw new Error('Actualiza la inscripción.');
  let expiry=null;
  if(datos.expiry){if(!/^\d{4}-\d{2}-\d{2}$/.test(datos.expiry))throw new Error('Fecha inválida.');expiry=new Date(Date.parse(lspMiembrosFecha_(datos.expiry))+86400000).toISOString();}
  if(datos.active&&expiry&&Date.parse(expiry)<=Date.now())throw new Error('Elige una fecha de vencimiento actual o futura.');
  const result=lspMiembrosApi_('rpc/lsp_set_course_enrollment_publisher','post',{
    target_user:datos.user_id,target_course:datos.course_id,new_plan:datos.plan,new_active:datos.active,new_expiry:expiry,expected:datos.expected
  });
  if(!result||!result.ok)throw new Error('No se pudo verificar la inscripción.');
  return {ok:true,mensaje:datos.active?'Curso autorizado.':'Acceso al curso deshabilitado.'};
}
