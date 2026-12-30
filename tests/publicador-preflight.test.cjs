const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('apps-script/PublicadorUI.html','utf8');
const a = html.indexOf('async function publicar(revision)');
const b = html.indexOf('/* ============================================================\n   ID QUIZ',a);
const c = html.indexOf('var p26NumeroRevision = 0;');
const d = html.indexOf('\n\n// Carga pesada bajo demanda',c);
assert.ok(a>=0 && b>a && c>=0 && d>c);
function fixture() {
  const field = { id:'dicPalabra', type:'text', value:'Cansado' };
  const fecha = { id:'dicFechaPublicacion', type:'date', value:'2026-12-30' };
  const button = { disabled:false, textContent:'' };
  const note = { textContent:'' };
  let preflight = [], writes = [], finish = 0, begin = 0, ok = 0, failed = 0;
  let decisionResolve, prepResolve;
  const elements = { diccionario:{querySelectorAll:()=>[field,fecha]},btnPublicar:button,preflightServidorPublicador22:note,dicFechaPublicacion:fecha };
  const context = {
    document:{getElementById:id=>elements[id]},
    tipoActual:'diccionario', PUBLICADOR_DECISION_SIN_IMAGEN:null,
    Panel30:{begin:()=>{begin++},finish:()=>{finish++}},
    LSPProgreso31:{iniciar:()=> 'id',detener:()=>{}},
    CONTEXTO_PUBLICADOR:{modoWeb:false,claveMovil:''},
    actualizarEtiquetaBotonPublicarPremium(){}, actualizarEstadoPrevioPublicacion(){},
    payloadPreflightPublicador22:()=>({tipo:'diccionario',palabra:field.value}),
    p26Progreso(){}, renderPreflightPublicador22(){}, mostrarEstado(){},p26PintarEstado(){},p26Esc:String,
    p26ReglasFormulario:()=>({bloqueos:[],decision:null}),
    decisionPublicador26:()=>new Promise(resolve=>{decisionResolve=resolve}),
    datosDiccionario:()=>new Promise(resolve=>{prepResolve=resolve}),
    publicacionCorrecta:()=>{ok++},publicacionFallida:()=>{failed++},
    lspHoyPublicadorPeru:()=> '2026-12-30'
  };
  context.window=context;
  context.google={script:{get run(){let success,failure;return {
    withSuccessHandler(f){success=f;return this},withFailureHandler(f){failure=f;return this},
    validarPreflightPublicadorLSPedia(datos){preflight.push({datos,success,failure})},
    publicarContenidoLSPedia(datos){writes.push({datos,success,failure})}
  }}}};
  vm.createContext(context);
  vm.runInContext(html.slice(a,b)+'\nvar ejecutarPreflightPublicador22;\n(function(){'+html.slice(c,d)+'})();',context);
  return {context,field,fecha,button,note,preflight,writes,counts:()=>({begin,finish,ok,failed}),start:(publish=true)=>context.ejecutarPreflightPublicador22(publish),decide:v=>decisionResolve(v),prepare:()=>prepResolve({tipo:'diccionario',palabra:field.value})};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('solo una publicación y bloqueo hasta respuesta del servidor',async()=>{
  const f=fixture();f.start();f.start();assert.equal(f.preflight.length,1);assert.equal(f.button.disabled,true);
  const pending=f.preflight[0].success({ok:true});await tick();f.start();assert.equal(f.preflight.length,1);f.prepare();await pending;assert.equal(f.writes.length,1);assert.equal(f.button.disabled,true);
  f.writes[0].success({ok:true});assert.equal(f.button.disabled,false);assert.equal(f.counts().ok,1);
});
test('cancelar decisión conserva ficha y desbloquea',async()=>{
  const f=fixture();f.start();const pending=f.preflight[0].success({ok:true,requiereConfirmacionSinImagen:true});await tick();f.decide('volver');await pending;assert.equal(f.writes.length,0);assert.equal(f.button.disabled,false);assert.equal(f.counts().finish,1);
});
test('cambio de fecha durante revisión cancela el guardado',async()=>{
  const f=fixture();f.start();f.fecha.value='2027-01-01';await f.preflight[0].success({ok:true});assert.equal(f.writes.length,0);assert.equal(f.button.disabled,false);assert.match(f.note.textContent,/cambió/);
});
test('cambio durante confirmación cancela antes de preparar',async()=>{
  const f=fixture();f.start();const pending=f.preflight[0].success({ok:true,requiereConfirmacionSinImagen:true});await tick();f.field.value='Otra';f.decide('publicar');await pending;assert.equal(f.writes.length,0);assert.equal(f.button.disabled,false);
});
test('cambio durante preparación no realiza escritura',async()=>{
  const f=fixture();f.start();const pending=f.preflight[0].success({ok:true});await tick();f.field.value='Otra';f.prepare();await pending;assert.equal(f.writes.length,0);assert.equal(f.counts().failed,1);assert.equal(f.button.disabled,false);
});
test('error de revisión y bloqueo del servidor liberan controles',async()=>{
  const f=fixture();f.start();f.preflight[0].failure(new Error('Red'));assert.equal(f.button.disabled,false);f.start();await f.preflight[1].success({ok:false});assert.equal(f.button.disabled,false);assert.equal(f.writes.length,0);
});
test('revisión manual no bloquea ni escribe',async()=>{
  const f=fixture();f.start(false);await f.preflight[0].success({ok:true});assert.equal(f.button.disabled,false);assert.equal(f.writes.length,0);assert.equal(f.counts().begin,0);
});
test('error de guardado permite reintento sin confirmar éxito',async()=>{
  const f=fixture();f.start();const pending=f.preflight[0].success({ok:true});await tick();f.prepare();await pending;f.writes[0].failure(new Error('Red'));assert.equal(f.button.disabled,false);assert.equal(f.counts().failed,1);assert.equal(f.counts().ok,0);
});
