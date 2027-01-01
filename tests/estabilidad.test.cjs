const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const read = path => require('node:fs').readFileSync(path, 'utf8');

function worker(caches, headers = {}) {
    const handlers = {};
    const self = {location:{origin:'https://lspedia.site'}, addEventListener:(k,f)=>handlers[k]=f};
    vm.runInNewContext(read('sw.js'), {self, URL, Response, caches, setTimeout, clearTimeout,
        fetch:async()=>new Response('ok',{headers})});
    return async (path, options) => {
        const pending = [];
        let result;
        handlers.fetch({request:new Request(self.location.origin+path,options),
            respondWith:p=>result=p, waitUntil:p=>pending.push(p)});
        const response = await result;
        await Promise.all(pending);
        return response;
    };
}

test('La red sigue disponible si falla la caché', async()=>{
    const fail=async()=>{throw Error('cuota')};
    const get=worker({match:fail,open:fail});
    for(const path of ['/a.js','/img/a.png','/vendor/a.css'])
        assert.equal(await (await get(path)).text(),'ok');
});

test('El worker respeta áreas privadas, datos dinámicos y rangos de video', async()=>{
    const get=worker({});
    for(const path of ['/admin/','/miembros/','/data/palabras.json','/data/web-config.json'])
        assert.equal(await get(path),undefined);
    for(const headers of [{Range:'bytes=0-100'},{Authorization:'test'}])
        assert.equal(await get('/a.mp4',{headers}),undefined);
});

test('Solo se guardan respuestas públicas permitidas',async()=>{
    let writes=0;
    const cache={open:async()=>({put:async()=>writes++})};
    for(const policy of ['private','no-store','public']){
        await worker(cache,{'Cache-Control':policy})('/a.js');
        assert.equal(writes,policy==='public'?1:0);
    }
});

test('Olvidar invalida la conexión en curso',async()=>{
    let finish;
    const probe=new Promise(resolve=>finish=resolve);
    const elements={};
    const document={getElementById:id=>elements[id]??={classList:{add(){},remove(){},contains(){return false}}}};
    const storage={removeItem(){},setItem(){throw Error('guardado inesperado')}};
    const ctx={document,URL,probe,clearTimeout,sessionStorage:storage,localStorage:storage};
    vm.runInNewContext(read('admin/admin-dashboard.js').replace('  init();',
        '  probeAccess=()=>probe; Object.assign(globalThis,{connect,forgetCredentials,state});'),ctx);
    document.getElementById('apiUrl').value='https://script.google.com/macros/s/test/exec';
    document.getElementById('adminKey').value='test';
    const pending=ctx.connect();
    assert.equal(elements.btnConnect.disabled,true);
    assert.match(elements.accessNotice.textContent,/Validando/);
    ctx.forgetCredentials();
    finish();
    await pending;
    assert.equal(ctx.state.key,'');
    assert.equal(elements.btnConnect.disabled,false);
    assert.equal(elements.accessStatus.textContent,'Sin conectar');
});

test('Escape cancela predicciones pendientes y flecha arriba elige la última',async()=>{
    const events={};
    const input={value:'casa',dataset:{},addEventListener:(k,f)=>events[k]=f};
    let selected, calls=0;
    const buttons=[0,1,2].map(i=>({classList:{toggle(){}},setAttribute(){},scrollIntoView(){selected=i}}));
    const list={style:{},querySelectorAll:()=>buttons};
    const document={getElementById:id=>id==='buscar'?input:id==='sugerencias'?list:{addEventListener(){}},addEventListener(){}};
    const window={resolverPrioridadBusqueda(){calls++;return {tipo:'exacta'}}};
    vm.runInNewContext(read('js/buscador-predictivo.js'),{document,window,setTimeout,clearTimeout});
    const key=k=>events.keydown({key:k,preventDefault(){},stopPropagation(){}});
    key('ArrowUp');
    assert.equal(selected,2);
    events.input();
    key('Escape');
    await new Promise(r=>setTimeout(r,10));
    assert.equal(calls,0);
    events.input();
    events.input();
    await new Promise(r=>setTimeout(r,10));
    assert.equal(calls,1);
});

test('Inventario separa requisitos de publicación, video opcional y filtros',()=>{
    const elements={};
    const document={getElementById:id=>elements[id]??={
        value:'',textContent:'',insertAdjacentHTML(where,html){this.textContent+=html;}
    }};
    const ctx={document};
    vm.runInNewContext(read('admin/admin-dashboard.js').replace('  init();',
        '  Object.assign(globalThis,{setInventory,renderReview});'),ctx);
    const item={palabra:'Árbol',categoria:'Plantas',imagen:'img/arbol.webp'};
    ctx.setInventory({dic:[item,{...item,palabra:'<b>Flor</b>',imagen:'Dibujar flor',definicion:'Parte de una planta'}],voc:[item]});
    assert.match(elements.editorialTotals.textContent,/0 de 2 listas/);
    assert.match(elements.editorialTotals.textContent,/1 de 1 listas/);
    elements.editorialFilter.value='imageOnly';
    ctx.renderReview();
    assert.match(elements.editorialList.innerHTML,/&lt;b&gt;Flor/);
    assert.doesNotMatch(elements.editorialList.innerHTML,/Árbol/);
    elements.editorialFilter.value='ready';
    elements.editorialQuery.value='arbol';
    ctx.renderReview();
    assert.match(elements.editorialList.innerHTML,/Vocabulario/);
    assert.match(elements.editorialList.innerHTML,/Sin video/);
    elements.editorialSection.value='Diccionario';
    ctx.renderReview();
    assert.equal(elements.editorialList.innerHTML,'');
    ctx.setInventory(null);
    assert.equal(elements.editorial.hidden,true);
});

test('La auditoría no confunde indicaciones de dibujo con imágenes y comprueba rutas secundarias',()=>{
    const ctx={URL};
    vm.runInNewContext(read('admin/admin-dashboard.js').replace('  init();','  globalThis.mediaPlan=mediaPlan;'),ctx);
    const result=ctx.mediaPlan({dic:[
        {palabra:'Ave',imagen:'Dibujo de ave, sobre una rama'},
        {palabra:'Casa',imagen:'img/casa.webp, img/casa2.webp',video:'https://youtu.be/abcdefghijk'},
        {palabra:'Animal',imagen:'img/casa.webp',video:'youtube incorrecto'},
        {palabra:'Sol',imagen:'https://example.org/sol.png',video:'ABCDEFGHIJK'}
    ],voc:[]},'https://lspedia.site');
    assert.equal(result.images.size,2);
    assert.equal(result.images.get('https://lspedia.site/img/casa.webp').length,2);
    assert.equal(result.issues.length,2);
    assert.equal(result.invalid,1);
    assert.equal(result.videos,3);
});
test('Prioridad editorial por término, sin contar fichas ya publicables',()=>{
    const els={};
    const document={getElementById:id=>els[id]??={value:'',insertAdjacentHTML(){}}};
    const ctx={document};
    vm.runInNewContext(read('admin/admin-dashboard.js').replace('  init();','  Object.assign(globalThis,{state,setInventory,renderReview});'),ctx);
    ctx.state.dataAll={busquedasSinResultadoPorSeccion:{items:[
        {termino:'Árbol',busquedas:4},{termino:'arbol',busquedas:6},{termino:'Luna',busquedas:8},{termino:'Sol',busquedas:12}
    ]}};
    ctx.setInventory({dic:[{palabra:'Luna'},{palabra:'Árbol'}],voc:[{palabra:'Sol',categoria:'Clima',imagen:'img/sol.png'}]});
    els.editorialFilter.value='requested';
    ctx.renderReview();
    assert.match(els.editorialList.innerHTML,/Árbol · 10 búsquedas.*Luna · 8 búsquedas/);
    assert.doesNotMatch(els.editorialList.innerHTML,/Sol/);
});

test('Comparación de copias por identificador, conservando acepciones y detectando datos ambiguos',()=>{
    const ctx={};
    vm.runInNewContext(read('admin/admin-dashboard.js').replace('  init();','  globalThis.compareCatalog=compareCatalog;'),ctx);
    const before=[{id:'a',palabra:'Análisis'},{id:'b',palabra:'Análisis'},{id:'c',palabra:'Otro'}];
    const now=[{palabra:'Análisis',id:'b'},{id:'a',palabra:'Análisis',imagen:'img/a.webp'},{id:'d',palabra:'Nuevo'}];
    const d=ctx.compareCatalog(now,before,'id');
    assert.equal(d.added.join(),'Nuevo');
    assert.equal(d.removed.join(),'Otro');
    assert.equal(d.changed.join(),'Análisis · imagen');
    assert.throws(()=>ctx.compareCatalog(now,[before[0],before[0]],'id'));
    assert.throws(()=>ctx.compareCatalog(now,[],'id'));
});
