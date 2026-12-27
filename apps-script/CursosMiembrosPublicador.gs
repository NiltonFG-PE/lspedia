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

/** Editor de cursos del panel privado. Usa la misma autorización del publicador y el mismo catálogo web. */
function lspCursoEditorAuth_(datos) {
  lspMiembrosAuth_(datos);
  if(!lspMiembrosConfigurado_())throw new Error('Conexión con Supabase pendiente.');
}
function lspCursoEditorListar(datos) {
  lspCursoEditorAuth_(datos);
  return {courses:lspMiembrosApi_('lsp_courses?select=*&order=title.asc','get'),
    modules:lspMiembrosApi_('lsp_course_modules?select=*&order=position.asc','get'),
    lessons:lspMiembrosApi_('lsp_course_lessons?select=*&order=position.asc','get'),
    resources:lspMiembrosApi_('lsp_course_resources?select=*&order=position.asc','get')};
}
function lspCursoEditorTexto_(v,max,required) {
  if(v==null)v='';
  if(typeof v!=='string'||v.length>max)throw new Error('Texto inválido o demasiado largo.');
  v=v.trim();if(required&&!v)throw new Error('Escribe el título.');return v;
}
function lspCursoEditorUrl_(v) {
  v=lspCursoEditorTexto_(v,4000,false);
  if(v&&!/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?(?:[/?#][^\s]*)?$/i.test(v))throw new Error('Usa un enlace HTTPS válido.');
  return v||null;
}
function lspCursoEditorPath_(v,c) {
  if(!v)return null;
  if(typeof v!=='string'||!new RegExp('^'+c+'/[0-9a-f-]{36}\\.(pdf|jpg|png|webp|gif|mp4|webm|vtt)$','i').test(v))throw new Error('Archivo fuera de este curso.');
  return v;
}
function lspCursoEditorOrden_(v) {
  if(!Number.isInteger(v)||v<0||v>10000)throw new Error('Orden inválido.');return v;
}
function lspCursoEditorRow_(table,id) {
  lspMiembrosUsuarioId_(id);
  const r=lspMiembrosApi_(table+'?select=*&id=eq.'+id,'get');
  if(!r||r.length!==1)throw new Error('El registro no existe. Actualiza el catálogo.');return r[0];
}
function lspCursoEditorGuardar(datos) {
  lspCursoEditorAuth_(datos);
  const map={course:'lsp_courses',module:'lsp_course_modules',lesson:'lsp_course_lessons',resource:'lsp_course_resources'};
  const kind=datos.kind,table=map[kind],v=datos.values;
  if(!Object.prototype.hasOwnProperty.call(map,kind)||!v||typeof v!=='object'||Array.isArray(v)||typeof v.published!=='boolean')throw new Error('Datos inválidos.');
  lspMiembrosUsuarioId_(datos.courseId);
  const c=datos.courseId,id=datos.id||null;
  if(id)lspMiembrosUsuarioId_(id);
  const lock=LockService.getScriptLock();if(!lock.tryLock(30000))throw new Error('Editor ocupado. Intenta de nuevo.');
  try {
    let old=id?lspCursoEditorRow_(table,id):null;
    if(kind==='course'&&id&&id!==c)throw new Error('Curso incorrecto.');
    if(kind!=='course')lspCursoEditorRow_('lsp_courses',c);
    const out={title:lspCursoEditorTexto_(v.title,240,true),published:v.published};
    const asset=(u,p)=>{const a=lspCursoEditorUrl_(u),b=lspCursoEditorPath_(p,c);if(a&&b)throw new Error('Elige enlace o archivo, no ambos.');return [a,b];};
    if(kind==='course'){
      out.subtitle=lspCursoEditorTexto_(v.subtitle,400,false);out.description=lspCursoEditorTexto_(v.description,25000,false);out.cover_alt=lspCursoEditorTexto_(v.cover_alt,500,false);
      [out.cover_url,out.cover_path]=asset(v.cover_url,v.cover_path);
      if(!id)out.id=c;
    }else if(kind==='module'){
      if(old&&old.course_id!==c)throw new Error('Módulo de otro curso.');
      out.course_id=c;out.description=lspCursoEditorTexto_(v.description,25000,false);out.position=lspCursoEditorOrden_(v.position);
    }else{
      const m=lspCursoEditorRow_('lsp_course_modules',v.module_id);
      if(m.course_id!==c||old&&old.module_id!==m.id)throw new Error('Módulo de otro curso.');
      out.module_id=m.id;out.position=lspCursoEditorOrden_(v.position);
      if(kind==='lesson'){
        out.description=lspCursoEditorTexto_(v.description,25000,false);
        out.duration_minutes=v.duration_minutes==null?null:lspCursoEditorOrden_(v.duration_minutes);
        if(typeof v.sign_offset!=='number'||!Number.isFinite(v.sign_offset)||Math.abs(v.sign_offset)>86400)throw new Error('Desfase inválido.');
        out.sign_offset=v.sign_offset;
        for(const field of ['main','sign','caption']){const a=asset(v[field+'_url'],v[field+'_path']);out[field+'_url']=a[0];out[field+'_path']=a[1];}
      }else{
        if(!['text','pdf','image','link'].includes(v.kind))throw new Error('Tipo de material inválido.');
        out.kind=v.kind;out.body=lspCursoEditorTexto_(v.body,25000,false);out.lesson_id=v.lesson_id||null;
        if(out.lesson_id&&lspCursoEditorRow_('lsp_course_lessons',out.lesson_id).module_id!==m.id)throw new Error('Lección de otro módulo.');
        [out.url,out.storage_path]=asset(v.url,v.storage_path);
        if(out.kind==='text'){if(!out.body)throw new Error('Escribe la nota.');out.url=null;out.storage_path=null;}else if(!out.url&&!out.storage_path)throw new Error('Añade un archivo o enlace.');
      }
    }
    const saved=lspMiembrosApi_(table+(id?'?id=eq.'+id:''),id?'patch':'post',out,'return=representation');
    if(!saved||saved.length!==1)throw new Error('No se pudo comprobar el guardado.');return saved[0];
  }finally{lock.releaseLock();}
}
function lspCursoEditorUpload(datos) {
  lspCursoEditorAuth_(datos);lspMiembrosUsuarioId_(datos.courseId);
  const mime={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','video/mp4':'mp4','video/webm':'webm','text/vtt':'vtt'};
  if(!Object.prototype.hasOwnProperty.call(mime,datos.type)||!Number.isInteger(datos.size)||datos.size<1||datos.size>25000000)throw new Error('Usa un archivo admitido de hasta 25 MB.');
  const path=datos.courseId+'/'+Utilities.getUuid()+'.'+mime[datos.type];
  const result=lspMiembrosRequest_('/storage/v1/object/upload/sign/lsp-course-materials/'+path,'post',{});
  const base=PropertiesService.getScriptProperties().getProperty('LSPEDIA_MIEMBROS_SUPABASE_URL').replace(/\/$/,'');
  if(!result||typeof result.url!=='string'||!result.url.startsWith('/object/upload/sign/lsp-course-materials/'+path+'?token='))throw new Error('No se pudo preparar la subida privada.');
  return {path:path,url:base+'/storage/v1'+result.url};
}

/** Gestión sensible: exclusivamente propietario de la hoja en Google Sheets.
 * El token existente no basta para elevar privilegios o borrar cuentas.
 */
function lspUsuariosEsPropietario_(){
  try {
    const ss=SpreadsheetApp.getActiveSpreadsheet();
    const active=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase();
    const owner=String(ss && ss.getOwner() && ss.getOwner().getEmail()||'').trim().toLowerCase();
    return !!active && !!owner && active===owner;
  } catch(e){return false;}
}
function lspUsuariosOwner_(datos){
  lspMiembrosAuth_(datos);
  if(!lspUsuariosEsPropietario_())throw new Error('Solo el propietario puede editar administradores, cambiar roles o eliminar cuentas. Abre el panel desde Google Sheets con tu cuenta propietaria.');
  if(!lspMiembrosConfigurado_())throw new Error('Conexión con Supabase pendiente.');
}
function lspUsuariosCapacidades(datos){
  lspMiembrosAuth_(datos);
  const owner=lspUsuariosEsPropietario_();
  const n=owner ? lspMiembrosApi_('lsp_members?select=user_id&role=eq.admin&status=eq.active&limit=2','get').length : 0;
  return {owner:owner,anotherAdmin:n>=2};
}
function lspUsuariosLeer_(datos) {
  lspMiembrosUsuarioId_(datos.user_id);
  const u=lspMiembrosRequest_('/auth/v1/admin/users/'+datos.user_id,'get');
  const m=lspMiembrosApi_('lsp_members?select=*&user_id=eq.'+datos.user_id,'get')[0];
  if(!u||u.id!==datos.user_id)throw new Error('El usuario ya no existe.');
  if(String(u.email||'')!==String(datos.expectedEmail||'')||(m?m.role:'member')!==datos.expectedRole||(m?m.status:'pending')!==datos.expectedStatus)throw new Error('La cuenta cambió. Actualiza la lista.');
  return {u:u,m:m};
}
function lspUsuariosPerfilSeguro(datos){
  lspUsuariosOwner_(datos);lspMiembrosUsuarioId_(datos.user_id);
  const username=lspMiembrosTexto_(datos.username),email=lspMiembrosTexto_(datos.email).toLowerCase();
  if(!username||username.length>80||/[\u0000-\u001f\u007f]/.test(username))throw new Error('Escribe un nombre válido.');
  if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Error('Escribe un correo válido.');
  const lock=LockService.getScriptLock();if(!lock.tryLock(30000))throw new Error('Panel ocupado.');
  try{
    const {u}=lspUsuariosLeer_(datos);
    if(lspMiembrosTexto_((u.user_metadata||{}).username)!==String(datos.expectedUsername||''))throw new Error('El perfil cambió. Actualiza la lista.');
    const body={user_metadata:Object.assign({},u.user_metadata||{},{username:username})};
    if(email!==String(u.email||'').toLowerCase()){
      if(lspMiembrosTexto_(datos.confirmEmail).toLowerCase()!==email)throw new Error('Repite el correo nuevo para confirmarlo.');
      body.email=email;
    }
    const saved=lspMiembrosRequest_('/auth/v1/admin/users/'+u.id,'put',body);
    if(!saved||saved.id!==u.id||String(saved.email||'').toLowerCase()!==email)throw new Error('No se pudo verificar el cambio. Actualiza la lista.');
    return {ok:true,mensaje:'Identificación guardada. Se conservaron rol, contraseña y accesos.'};
  }finally{lock.releaseLock();}
}
function lspUsuariosCambiarRol(datos){
  lspUsuariosOwner_(datos);
  if(!['member','admin'].includes(datos.newRole)||datos.newRole===datos.expectedRole)throw new Error('Rol inválido.');
  const lock=LockService.getScriptLock();if(!lock.tryLock(30000))throw new Error('Panel ocupado.');
  try{
    const {u,m}=lspUsuariosLeer_(datos);
    if(!m)throw new Error('Activa primero la cuenta para asignarle un rol.');
    if(lspMiembrosTexto_(datos.confirmEmail).toLowerCase()!==String(u.email||'').toLowerCase())throw new Error('Escribe el correo de la cuenta para confirmar.');
    if(datos.newRole==='admin'&&(!u.email_confirmed_at||m.status!=='active'))throw new Error('Solo puedes promover una cuenta activa con correo confirmado.');
    if(m.role==='admin'&&m.status==='active'&&lspMiembrosApi_('lsp_members?select=user_id&role=eq.admin&status=eq.active&limit=2','get').length<2)throw new Error('No puedes convertir al último administrador en estudiante.');
    const body={role:datos.newRole};
    // Al volver a estudiante se aplican sus inscripciones y vencimiento previo,
    // sin abrir automáticamente la biblioteca privada.
    if(datos.newRole==='member')body.allowed_sections=[];
    const saved=lspMiembrosApi_('lsp_members?user_id=eq.'+u.id+'&role=eq.'+m.role+'&status=eq.'+m.status,'patch',body,'return=representation');
    if(!saved||saved.length!==1||saved[0].role!==datos.newRole)throw new Error('No se pudo verificar el cambio de rol. Actualiza.');
    return {ok:true,mensaje:datos.newRole==='admin'?'Administrador habilitado. Tiene acceso de gestión en la web.':'Cuenta convertida en estudiante. Solo verá sus cursos autorizados.'};
  }finally{lock.releaseLock();}
}
function lspUsuariosEliminar(datos){
  lspUsuariosOwner_(datos);
  if(datos.confirmDelete!==true)throw new Error('Confirma la eliminación definitiva.');
  const lock=LockService.getScriptLock();if(!lock.tryLock(30000))throw new Error('Panel ocupado.');
  try{
    const {u,m}=lspUsuariosLeer_(datos);
    if(m && m.role==='admin')throw new Error('Primero convierte esta cuenta en estudiante. El último administrador está protegido.');
    if(lspMiembrosTexto_(datos.confirmEmail).toLowerCase()!==String(u.email||'').toLowerCase())throw new Error('Escribe el correo exacto de la cuenta.');
    // API oficial de Auth; las claves viven exclusivamente en Script Properties.
    // Los registros de inscripción y progreso dependientes se borran en la misma transacción por FK.
    lspMiembrosRequest_('/auth/v1/admin/users/'+u.id,'delete',{should_soft_delete:false});
    let alive=false;try{const check=lspMiembrosRequest_('/auth/v1/admin/users/'+u.id,'get');alive=!!check&&check.id===u.id;}catch(e){if(!/\(404\)/.test(String(e.message)))throw new Error('La eliminación se solicitó. Actualiza la lista para verificarla.');}
    if(alive)throw new Error('La cuenta sigue existiendo. Actualiza la lista.');
    return {ok:true,mensaje:'Usuario eliminado de forma definitiva, junto con sus inscripciones y progreso.'};
  }finally{lock.releaseLock();}
}

/** Cambios de contraseña y cierre de sesiones: únicamente desde el panel propietario. */
function lspUsuariosConfirmarCorreo_(datos,u){
  if(lspMiembrosTexto_(datos.confirmEmail).toLowerCase()!==String(u.email||'').toLowerCase())throw new Error('Escribe el correo de la cuenta para confirmar.');
}
function lspUsuariosCerrarSesiones_(u,m){
  if(!m)return false;
  const rows=lspMiembrosApi_('lsp_members?user_id=eq.'+u.id+'&role=eq.'+m.role+'&status=eq.'+m.status,'patch',{session_revoked_at:new Date().toISOString()},'return=representation');
  if(!rows||rows.length!==1||!rows[0].session_revoked_at)throw new Error('No se pudo verificar el cierre de sesiones. Actualiza la lista.');
  return true;
}
function lspUsuariosCerrarSesiones(datos){
  lspUsuariosOwner_(datos);
  const lock=LockService.getScriptLock();if(!lock.tryLock(30000))throw new Error('Panel ocupado.');
  try{
    const {u,m}=lspUsuariosLeer_(datos);
    lspUsuariosConfirmarCorreo_(datos,u);
    if(!m)throw new Error('La cuenta aún no tiene perfil de acceso.');
    lspUsuariosCerrarSesiones_(u,m);
    return {ok:true,mensaje:'Sesiones de LSPedia cerradas. El usuario debe volver a ingresar. Su acceso, rol y progreso se conservan.'};
  }finally{lock.releaseLock();}
}
function lspUsuariosCambiarPassword(datos){
  lspUsuariosOwner_(datos);
  const password=datos.password;
  if(typeof password!=='string'||password.length<12||password.length>128||password!==datos.confirmPassword)throw new Error('Usa una contraseña de 12 a 128 caracteres y repítela exactamente.');
  const lock=LockService.getScriptLock();if(!lock.tryLock(30000))throw new Error('Panel ocupado.');
  try{
    const {u,m}=lspUsuariosLeer_(datos);
    lspUsuariosConfirmarCorreo_(datos,u);
    // La contraseña se envía directamente a la API de Auth; nunca se lee, registra ni devuelve.
    const saved=lspMiembrosRequest_('/auth/v1/admin/users/'+u.id,'put',{password:password});
    if(!saved||saved.id!==u.id)throw new Error('No se pudo verificar el cambio de contraseña.');
    try{lspUsuariosCerrarSesiones_(u,m);}catch(e){return {ok:true,mensaje:'Contraseña reemplazada. No se pudo verificar el cierre de sesiones; usa Cerrar sesiones nuevamente.'};}
    return {ok:true,mensaje:'Contraseña reemplazada. La anterior ya no permite entrar. Los accesos, rol y progreso se conservan; entrega la nueva contraseña en privado.'};
  }finally{lock.releaseLock();}
}
