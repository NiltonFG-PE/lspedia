const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../sw.js'),'utf8');
function harness(){
  const listeners={};
  const precached=[];
  const offlineIndex={name:'cached index'};
  const self={location:{origin:'https://lspedia.site'},addEventListener(name,fn){listeners[name]=fn;},skipWaiting(){}};
  const caches={open:async()=>({addAll:async files=>precached.push(...files)}),match:async key=>key==='./index.html'?offlineIndex:undefined};
  vm.runInNewContext(source,{self,caches,URL,Response,AbortController,fetch:async()=>{throw Error('offline');},setTimeout,clearTimeout});
  return {listeners,precached,offlineIndex};
}
test('precache downloads one HTML entry and root retains offline fallback',async()=>{
  const h=harness();
  let installation;
  h.listeners.install({waitUntil(p){installation=p;}});
  await installation;
  assert.equal(h.precached.filter(p=>p==='./'||p==='./index.html').length,1);
  assert.ok(h.precached.includes('./index.html'));
  let response;
  const req={url:'https://lspedia.site/',method:'GET',mode:'navigate',headers:new Headers(),clone(){return this;}};
  h.listeners.fetch({request:req,respondWith(p){response=p;},waitUntil(){}});
  assert.equal(await response,h.offlineIndex);
});
test('authenticated routes are never served by the public offline cache',()=>{
  const h=harness();
  for(const pathname of ['/miembros','/miembros/','/miembros/index.html','/aula','/aula/','/aula/index.html','/admin','/admin/']){
    let intercepted=false;
    h.listeners.fetch({request:{url:'https://lspedia.site'+pathname,method:'GET',mode:'navigate',headers:new Headers()},respondWith(){intercepted=true;}});
    assert.equal(intercepted,false,pathname);
  }
});

test('precache follows the exact versioned URLs in the public HTML, without optional game CSS or bulk data',async()=>{
  const h=harness();
  let installation;
  h.listeners.install({waitUntil(p){installation=p;}});
  await installation;
  const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
  const direct=[...html.matchAll(/<(?:link|script)\b[^>]*>/g)].map(m=>m[0])
    .filter(tag=>/rel=["']stylesheet|<script\b[^>]*\bsrc=/.test(tag))
    .map(tag=>tag.match(/(?:href|src)=["']([^"']+)/)?.[1])
    .filter(url=>url&&!/^https?:/.test(url)&&!url.startsWith('css/quiz.css?'));
  for(const url of direct) assert.ok(h.precached.includes(url),'Falta URL exacta '+url);
  assert.equal(new Set(h.precached).size,h.precached.length);
  assert.ok(!h.precached.some(url=>url.startsWith('data/')||url.startsWith('js/quiz.js')||url.startsWith('css/quiz.css')));
});
