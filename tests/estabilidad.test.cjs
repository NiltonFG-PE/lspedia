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
