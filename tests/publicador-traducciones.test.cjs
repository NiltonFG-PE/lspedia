const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname,'../apps-script/Publicador.gs'),'utf8');
const ui = fs.readFileSync(path.join(__dirname,'../apps-script/PublicadorUI.html'),'utf8');
function setup(translate) {
  const start = src.indexOf('function terminoInglesUtilPublicador_');
  const end = src.indexOf('function crearTraduccionInglesPublicador_', start);
  assert(start >= 0 && end > start);
  return new Function('LanguageApp', src.slice(start,end) + '\nreturn completarInglesVocabularioPublicador_;')({ translate });
}
test('Vocabulario conserva una traducción existente sin usar el servicio', () => {
  const complete = setup(() => { throw Error('unexpected request'); });
  const r = complete('Cansado','','Tired','');
  assert.equal(r.ingles,'Tired'); assert.equal(r.ok,true);
  assert.equal(r.error,'');
});
test('Vocabulario traduce una palabra sin exigir una definición', () => {
  const calls = [];
  const complete = setup((s,from,to) => { calls.push([s,from,to]); return 'North'; });
  assert.equal(complete('Norte','','','').ingles,'North');
  assert.deepEqual(calls,[['Norte','es','en']]);
});
test('Una respuesta inválida o una cuota agotada deja un aviso y no inventa inglés', () => {
  for (const translate of [() => '#ERROR!', () => {throw Error('quota');}]) {
    const r = setup(translate)('Norte','','','');
    assert.equal(r.ok,false); assert.equal(r.ingles,''); assert.match(r.mensaje,/pendiente/);
  }
});
test('La definición opcional pendiente no invalida un término traducido', () => {
  const r = setup(() => {throw Error('quota');})('Cansado','Sin energía','Tired','');
  assert.equal(r.ok,true); assert.equal(r.ingles,'Tired'); assert.match(r.mensaje,/definición en inglés pendiente/);
});
test('El formulario de edición ofrece traducción a ambos tipos y envía el origen', () => {
  assert.match(ui,/bloqueTraduccion\.classList\.toggle\(\s*'oculto',\s*esEjemplos\s*\)/);
  assert.match(ui,/origenContenido: \(document\.getElementById\('editOrigen'\) \|\| \{\}\)\.value \|\| 'diccionario'/);
  assert.match(src,/const inglesVocabulario = completarInglesVocabularioPublicador_/);
});
