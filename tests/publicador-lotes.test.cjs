const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'../apps-script/Publicador.gs'),'utf8');
function setup(row, translate) {
  const calls = [];
  const ctx = vm.createContext({LanguageApp:{translate:(text)=>{calls.push(text);return translate ? translate(text) : 'EN:'+text;}}, obtenerValorFilaPublicador_:()=>''});
  vm.runInContext(source,ctx);
  ctx.obtenerValorFilaPublicador_ = (_,__,campo)=>row[campo] || '';
  return {ctx,calls};
}
const plain = x=>JSON.parse(JSON.stringify(x));
test('lote conserva traducciones revisadas y no reescribe fórmulas sin cambios',()=>{
  const {ctx,calls}=setup({ingles:'Tired',definicion:'Sin energía',definicionIngles:'Without energy'});
  const r=ctx.prepararInglesLotePublicador_({},2,{},'Cansado','Sin energía',true);
  assert.deepEqual(plain(r),{valores:{},pendiente:false}); assert.deepEqual(calls,[]);
});
test('lote genera traducción de palabra nueva y acepta concepto opcional',()=>{
  const {ctx,calls}=setup({});
  assert.deepEqual(plain(ctx.prepararInglesLotePublicador_({},0,{},'Norte','',true)),{valores:{ingles:'EN:Norte',definicionIngles:''},pendiente:false});
  assert.deepEqual(calls,['Norte']);
});
test('lote usa traducción manual y actualiza definición modificada',()=>{
  const {ctx,calls}=setup({ingles:'Tired',definicion:'Vieja',definicionIngles:'Old'});
  const r=ctx.prepararInglesLotePublicador_({},2,{ingles:'Exhausted'},'Cansado','Nueva',true);
  assert.deepEqual(plain(r.valores),{ingles:'Exhausted',definicionIngles:'EN:Nueva'}); assert.deepEqual(calls,['Nueva']);
});
test('lote informa error de traducción y no inventa resultado',()=>{
  const {ctx}=setup({},()=>{throw Error('cuota');});
  const r=ctx.prepararInglesLotePublicador_({},0,{},'Cansado','',true);
  assert.equal(r.pendiente,true);assert.equal(r.valores.ingles,'');
});
test('borrador sin imagen no consume traducción automática',()=>{
  const {ctx,calls}=setup({});
  const r=ctx.prepararInglesLotePublicador_({},0,{},'Cansado','',false);
  assert.equal(r.pendiente,false);assert.deepEqual(calls,[]);
});
test('un fallo de sincronización no impide las otras secciones',()=>{
  const {ctx}=setup({});
  const r=ctx.sincronizarSeccionesLotePublicador_({diccionario:true,vocabulario:true,ejemplos:false},s=>{if(s==='diccionario')throw Error('red');return {ok:true,total:2};});
  assert.deepEqual(plain(r),[{seccion:'diccionario',ok:false,error:'red'},{ok:true,total:2,seccion:'vocabulario'}]);
});
test('alcance de lote: usa ayuda en ambas secciones y conserva campos ausentes',()=>{
  const f=source.slice(source.indexOf('function publicarLotePublicadorLSPedia('),source.indexOf('PUBLICADOR 22.1'));
  assert.match(f,/prepararInglesLotePublicador_\(hojaDic/);assert.match(f,/prepararInglesLotePublicador_\(hojaVoc/);
  assert.match(f,/hasOwnProperty.call\(fila,'variantes'\)/);
  assert.match(f,/sincronizarSeccionesLotePublicador_\(afectados/);
});
