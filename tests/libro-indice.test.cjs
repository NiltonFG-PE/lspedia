const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../js/libro-extras.js'),'utf8');

async function preparar(json,total=3){
 const window={LSPediaLibro:{base:()=>'/libro/'}};
 const document={getElementById:()=>({})};
 const program=source.replace('LB.alEstarListo(iniciar);','datos={texto:"texto.json"}; total='+total+'; window.probarIndice=cargarTexto;');
 vm.runInNewContext(program,{window,document,fetch:async()=>({ok:true,json:async()=>json})});
 return window.probarIndice();
}
test('reader accepts current plain-text pages, preserves accents in excerpts and never fabricates coordinates',async()=>{
 const indice=await preparar(['','Álgebra\nLey de signos']);
 assert.equal(indice.length,3);
 assert.equal(indice[0].texto,'');
 assert.equal(indice[1].texto,'algebra ley de signos');
 assert.equal(indice[1].lineas[0].t,'Álgebra');
 assert.equal(indice[1].lineas[0].ubicacion,null);
 assert.equal(indice[2].texto,'');
});
test('reader accepts previous coordinate format and rejects invalid visual coordinates',async()=>{
 const indice=await preparar({paginas:[[[10,20,120,30,'Exponente'],[-10,20,10,20,'Sin ubicación']]]},1);
 assert.equal(indice[0].texto,'exponente sin ubicacion');
 assert.equal(indice[0].lineas[0].ubicacion.x,10);
 assert.equal(indice[0].lineas[0].ubicacion.w,120);
 assert.equal(indice[0].lineas[1].ubicacion,null);
});
test('invalid search index is rejected instead of showing fabricated search results',async()=>{
 await assert.rejects(preparar({invalid:true}),/texto.json no válido/);
});
