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
