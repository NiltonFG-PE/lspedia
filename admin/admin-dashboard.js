(function(){
  'use strict';

  const REPO='NiltonFG-PE/lspedia';
  const BRANCH_DEV='develop';
  const STORE_URL='lspedia_admin_busquedas_api_v1';
  const SESSION_KEY='lspedia_admin_busquedas_key_v1';
  const STORE_ACCESS='lspedia_admin_access_v2';
  const STORE_PUBLISHER='lspedia_admin_publisher_url_v1';
  const STORE_FIRST_SEEN='lspedia_admin_pending_first_seen_v1';
  const CACHE_PREFIX='lspedia_admin_home_cache_v2_';
  const CACHE_TTL=5*60*1000;
  const AUTOLOCK_MS=30*60*1000;
  const WORKFLOWS=[
    {id:'alfabetizacion',title:'Alfabetización',file:'actualizar-alfabetizacion.yml',maxHours:1.5},
    {id:'vocabulario',title:'Vocabulario',file:'actualizar-vocabulario.yml',maxHours:1},
    {id:'sitemap',title:'Diccionario + sitemap',file:'actualizar-sitemap.yml',maxHours:4},
    {id:'validacion',title:'Validación general',file:'validar-lspedia.yml',maxHours:72}
  ];

  const $=id=>document.getElementById(id);
  const fmt=v=>new Intl.NumberFormat('es-PE').format(Number(v)||0);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim().toLocaleLowerCase('es-PE');
  const text=v=>String(v==null?'':v).trim();
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const daysAgo=v=>{const d=parseGaDate(v);if(!d)return null;return Math.max(0,Math.floor((Date.now()-d.getTime())/86400000));};
  function parseGaDate(v){const s=String(v||'');if(!/^\d{8}$/.test(s))return null;return new Date(+s.slice(0,4),+s.slice(4,6)-1,+s.slice(6,8),12,0,0);}
  function gaDateLabel(v){const d=parseGaDate(v);return d?new Intl.DateTimeFormat('es-PE',{day:'2-digit',month:'short',year:'numeric'}).format(d):'—';}
  function pct(v){const n=Number(v)||0;return (n>999?'>999':Math.round(n))+'%';}

  const state={
    api:'',key:'',remember:false,locked:false,
    data7:null,data30:null,dataAll:null,
    content:null,repo:null,workflows:[],audit:null,
    alerts:[],publisherUrl:'',loadToken:0,lastLoaded:0,contentError:'',analyticsErrors:{},contentPending:false,repoPending:false
  };

  function readCredentials(){
    let api='',key='',remember=false;
    try{
      const r=JSON.parse(localStorage.getItem(STORE_ACCESS)||'null');
      if(r&&r.api&&r.key){api=text(r.api);key=text(r.key);remember=true;}
    }catch(_e){}
    if(!api){try{api=text(localStorage.getItem(STORE_URL));}catch(_e){}}
    if(!key){try{key=text(sessionStorage.getItem(SESSION_KEY));}catch(_e){}}
    return {api,key,remember};
  }

  function saveCredentials(api,key,remember){
    localStorage.setItem(STORE_URL,api);
    if(remember){
      localStorage.setItem(STORE_ACCESS,JSON.stringify({api,key}));
      sessionStorage.removeItem(SESSION_KEY);
    }else{
      localStorage.removeItem(STORE_ACCESS);
      sessionStorage.setItem(SESSION_KEY,key);
    }
  }

  let accessVersion=0;
  function forgetCredentials(){
    accessVersion++;
    state.loadToken++;
    clearTimeout(lockTimer);
    cacheClear();
    stopAudit();
    resetHistory?.();
    document.body?.classList.remove('admin-ready');
    $('lockScreen').close?.();
    setInventory(null);
    state.locked=false;
    state.remember=false;
    $('unlockKey').value='';
    $('lockScreen').classList.add('d-none');
    $('btnConnect').disabled=false;
    $('btnConnect').textContent='Entrar';
    try{localStorage.removeItem(STORE_URL);localStorage.removeItem(STORE_ACCESS);}catch(_e){}
    try{sessionStorage.removeItem(SESSION_KEY);}catch(_e){}
    state.api='';state.key='';state.data7=null;state.data30=null;state.dataAll=null;
    $('dashboard').classList.add('d-none');
    $('accessPanel').classList.remove('d-none');
    if($('accessNotice'))$('accessNotice').textContent='';
    $('apiUrl').value='';$('adminKey').value='';$('rememberAccess').checked=false;
    $('accessStatus').textContent='Sin conectar';
  }

  function validApiUrl(value){
    try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='script.google.com'&&/^\/macros\/s\/[^/]+\/exec\/?$/.test(u.pathname);}catch(_e){return false;}
  }

  function requestJsonp(api,key,period,mode='admin_analytics',timeoutMs=38000){
    return new Promise((resolve,reject)=>{
      let url;
      try{url=new URL(api);}catch(_e){reject(new Error('URL de Apps Script inválida.'));return;}
      const cb='lspAdminHome_'+Date.now()+'_'+Math.random().toString(36).slice(2,8);
      const s=document.createElement('script');let done=false,timer=0;
      const cleanup=()=>{try{delete window[cb];}catch(_e){}try{s.remove();}catch(_e){}clearTimeout(timer);};
      window[cb]=payload=>{
        if(done)return;done=true;cleanup();
        if(payload&&payload.ok)resolve(payload);
        else reject(new Error(payload&&payload.error||'Respuesta inválida del Admin.'));
      };
      url.searchParams.set('modo',mode);
      url.searchParams.set('key',key);
      url.searchParams.set('periodo',period||'7');
      url.searchParams.set('callback',cb);
      url.searchParams.set('_',String(Date.now()));
      s.src=url.toString();s.async=true;
      s.onerror=()=>{if(done)return;done=true;cleanup();reject(new Error('No se pudo conectar con Apps Script. Revisa tu conexión o la URL.'));};
      timer=setTimeout(()=>{
        if(done)return;done=true;cleanup();
        reject(new Error(timeoutMs<=15000?'Apps Script está tardando demasiado en responder. Intenta otra vez.':'La consulta de Analytics tardó demasiado.'));
      },timeoutMs);
      document.head.appendChild(s);
    });
  }

  async function probeAccess(api,key){
    // Compatibilidad inmediata con el backend nuevo (admin_ping) y con
    // implementaciones anteriores (admin_busquedas). Se prueban en paralelo
    // para que una versión antigua de Apps Script no deje el Admin esperando.
    const ping=requestJsonp(api,key,'7','admin_ping',8000);
    const legacy=requestJsonp(api,key,'7','admin_busquedas',12000);
    try{
      if(typeof Promise.any==='function') return await Promise.any([ping,legacy]);
      return await new Promise((resolve,reject)=>{
        let failed=0,last=null;
        [ping,legacy].forEach(p=>p.then(resolve).catch(e=>{last=e;if(++failed===2)reject(last);}));
      });
    }catch(e){
      const errors=e&&Array.isArray(e.errors)?e.errors:[e];
      const keyError=errors.find(x=>/clave incorrecta|unauthorized|no autorizado/i.test(String(x&&x.message||'')));
      if(keyError)throw keyError;
      throw new Error('No se pudo validar el acceso en 12 segundos. Verifica que la URL termine en /exec y que la implementación de Apps Script esté activa.');
    }
  }

  function cacheGet(period){
    try{const r=JSON.parse(sessionStorage.getItem(CACHE_PREFIX+period)||'null');if(r&&r.ts&&Date.now()-r.ts<CACHE_TTL&&r.data)return r.data;}catch(_e){}
    return null;
  }
  function cacheSet(period,data){try{sessionStorage.setItem(CACHE_PREFIX+period,JSON.stringify({ts:Date.now(),data}));}catch(_e){}}
  function cacheClear(){try{Object.keys(sessionStorage).filter(k=>k.indexOf(CACHE_PREFIX)===0).forEach(k=>sessionStorage.removeItem(k));}catch(_e){}}

  async function analytics(period,force){
    const version=accessVersion;
    if(!force){const c=cacheGet(period);if(c)return c;}
    // Evita dos consultas largas idénticas: en móvil podían encadenarse hasta
    // ~77 s por período y hacer parecer que el panel había dejado de cargar.
    try{
      const d=await requestJsonp(state.api,state.key,period,'admin_analytics',45000);
      if(version===accessVersion) cacheSet(period,d);
      return d;
    }catch(e){
      throw e||new Error('No se pudo consultar Analytics.');
    }
  }

  async function fetchJson(url){const r=await fetch(url,{cache:'no-store'});if(!r.ok)throw new Error('HTTP '+r.status+' · '+url);return r.json();}
  async function fetchText(url){const r=await fetch(url,{cache:'no-store'});if(!r.ok)throw new Error('HTTP '+r.status+' · '+url);return r.text();}

  async function loadContent(){
    const m=Date.now();
    const [dic,voc,alf,cat,tr]=await Promise.all([
      fetchJson('../data/palabras.json?_='+m),
      fetchJson('../data/vocabulario.json?_='+m),
      fetchJson('../data/alfabetizacion.json?_='+m).catch(()=>({})),
      fetchJson('../data/categorias.json?_='+m).catch(()=>({})),
      fetchJson('../data/traducciones-en.json?_='+m).catch(()=>({}))
    ]);
    if(!Array.isArray(dic)||!Array.isArray(voc))throw new Error('Formato de inventario inválido.');
    return {dic,voc,alf:alf||{},cat:cat||{},tr:tr||{}};
  }

  function imageReal(v){const s=text(v).split(',')[0].trim();return /^(?:https?:\/\/|\/|\.\.?\/|img\/)/i.test(s)&&/\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#].*)?$/i.test(s);}
  function videoReal(v){return validYoutube(text(v));}
  function wordOf(x){return text(x&&x.palabra);}
  function categoryOf(x){return text(x&&x.categoria)||'Sin categoría';}
  function definitionOf(x){return text(x&&(x.definicion||x.concepto||x.descripcion));}

  let reviewRows=[],reviewPage=0;
  const pageSize=10;
  function reviewEntry(x,section){
    const issues=[];
    if(!wordOf(x))issues.push('palabra');
    if(!text(x.categoria))issues.push('categoría');
    if(section==='Diccionario'&&!text(x.definicion))issues.push('definición');
    if(!imageReal(x.imagen))issues.push('imagen');
    return {section,word:wordOf(x),category:categoryOf(x),issues,video:!!text(x.video),
      search:norm(wordOf(x)+' '+categoryOf(x))};
  }
  function setInventory(content){
    const box=$('editorial');
    if(!box)return;
    box.hidden=true;
    reviewRows=[];
    reviewPage=0;
    $('editorialTotals').textContent='';
    $('editorialList').textContent='';
    if(!content)return;
    for(const [name,items] of [['Diccionario',content.dic],['Vocabulario',content.voc]]){
      const rows=items.map(x=>reviewEntry(x,name));
      reviewRows.push(...rows);
      const n=rows.filter(row=>!row.issues.length).length;
      const percentage=rows.length?(100*n/rows.length).toLocaleString('es-PE',{maximumFractionDigits:1})+'%':'—';
      $('editorialTotals').insertAdjacentHTML('beforeend',
        '<div class="quality-box"><strong>'+percentage+'</strong><span>'+name+'</span><small>'+fmt(n)+' de '+fmt(rows.length)+' listas</small>'+
        '<progress aria-label="'+name+'" max="'+(rows.length||1)+'" value="'+n+'"></progress></div>');
    }
    box.hidden=false;
    renderReview();
  }
  function renderReview(){
    const section=$('editorialSection').value,filter=$('editorialFilter').value,q=norm($('editorialQuery').value);
    const requested=filter==='requested';
    const demand=requested?aggregateMissing(state.dataAll):null;
    const count=row=>demand?.get(norm(row.word))?.busquedas||0;
    const terms=q.split(' ');
    const matches=reviewRows.filter(row=>{
      if(section&&section!==row.section||!terms.every(term=>row.search.includes(term)))return false;
      switch(filter){
        case 'requested':return row.issues.length>0&&count(row)>0;
        case 'pending':return row.issues.length>0;
        case 'ready':return !row.issues.length;
        case 'imageOnly':return row.issues.length===1&&row.issues[0]==='imagen';
        case 'definition':return row.issues.includes('definición');
        case 'image':return row.issues.includes('imagen');
        case 'video':return !row.video;
        default:return true;
      }
    });
    if(requested)matches.sort((a,b)=>count(b)-count(a)||a.word.localeCompare(b.word,'es'));
    reviewPage=Math.max(0,Math.min(reviewPage,Math.ceil(matches.length/pageSize)-1));
    const start=reviewPage*pageSize,end=Math.min(start+pageSize,matches.length);
    $('editorialCount').textContent=matches.length?fmt(start+1)+'–'+fmt(end)+' de '+fmt(matches.length)+' fichas':'Sin coincidencias. Prueba con otro filtro.';
    if(requested&&!state.dataAll)$('editorialCount').textContent=state.analyticsErrors.todo?'Historial no disponible. Actualiza el panel.':'Consultando el historial…';
    if(requested&&matches.length)$('editorialCount').textContent+=' · Por palabra, sumando todas las secciones.';
    $('editorialList').innerHTML=matches.slice(start,end).map(row=>
      '<li><strong>'+esc(row.word||'Sin palabra')+(requested?' · '+fmt(count(row))+' búsquedas sin resultado':'')+'</strong><span>'+row.section+' · '+esc(row.category)+'</span><span>'+
      (row.issues.length?'Por completar · '+row.issues.join(', '):'Lista para publicar')+(row.video?'':' · Sin video')+'</span></li>').join('');
    $('editorialPage').textContent=matches.length?'Página '+(reviewPage+1)+' de '+Math.ceil(matches.length/pageSize):'';
    $('editorialPrev').disabled=!reviewPage;
    $('editorialNext').disabled=end>=matches.length;
  }

  function auditContent(content){
    const all=[...content.dic.map(x=>({x,src:'Diccionario'})),...content.voc.map(x=>({x,src:'Vocabulario'}))];
    const seen=new Map(),duplicates=[];
    all.forEach(({x,src})=>{const k=src+'|'+norm(wordOf(x))+'|'+norm(categoryOf(x));if(!wordOf(x))return;if(seen.has(k))duplicates.push({palabra:wordOf(x),src});else seen.set(k,1);});
    const missingImage=all.filter(({x})=>!imageReal(x.imagen));
    const missingVideo=all.filter(({x})=>!videoReal(x.video));
    const missingCategory=all.filter(({x})=>!text(x.categoria));
    const missingDefinition=content.dic.filter(x=>!definitionOf(x));
    const brokenNames=all.filter(({x})=>!wordOf(x));
    // Coincide con validar_ingles.py: solo entradas del diccionario con contenido y todas las de vocabulario.
    const englishEntries=all.filter(({x,src})=>src==='Vocabulario'||(wordOf(x)&&text(x.categoria)&&(text(x.video)||text(x.definicion)||text(x.imagen))));
    const missingEnglish=englishEntries.filter(({x})=>!text(x.ingles)||text(x.ingles).startsWith('#'));
    return {duplicates,missingImage,missingVideo,missingCategory,missingDefinition,brokenNames,missingEnglish,englishTotal:englishEntries.length,total:all.length};
  }

  function categories(content){
    const map=new Map();
    [...content.dic,...content.voc].forEach(x=>{const c=categoryOf(x);map.set(c,(map.get(c)||0)+1);});
    return [...map.entries()].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count);
  }

  async function loadRepo(){
    const api='https://api.github.com/repos/'+REPO;
    const [repo,dev,main,pages,liveSw,devSw]=await Promise.all([
      fetchJson(api).catch(()=>null),
      fetchJson(api+'/branches/'+BRANCH_DEV).catch(()=>null),
      fetchJson(api+'/branches/main').catch(()=>null),
      fetchJson(api+'/pages').catch(()=>null),
      fetchText('../sw.js?_='+Date.now()).catch(()=>''),
      fetchText('https://raw.githubusercontent.com/'+REPO+'/'+BRANCH_DEV+'/sw.js?_='+Date.now()).catch(()=>''),
    ]);
    const ver=s=>{const m=String(s||'').match(/(?:VERSION_APP|CACHE_VERSION|CACHE_NAME|VERSION)\s*=\s*["']([^"']+)/i)||String(s||'').match(/lspedia[-_ ]?v?(\d+)/i);return m?m[1]:'—';};
    return {repo,dev,main,pages,liveVersion:ver(liveSw),devVersion:ver(devSw)};
  }

  async function loadWorkflows(){
    return Promise.all(WORKFLOWS.map(async w=>{
      try{
        const d=await fetchJson('https://api.github.com/repos/'+REPO+'/actions/workflows/'+encodeURIComponent(w.file)+'/runs?branch='+BRANCH_DEV+'&per_page=1&_='+Date.now());
        const run=d.workflow_runs&&d.workflow_runs[0];
        if(!run)return {...w,state:'warn',label:'Sin ejecuciones',hours:null,run:null};
        const hours=(Date.now()-new Date(run.updated_at||run.created_at).getTime())/36e5;
        let state='wait',label='En curso';
        if(run.status==='completed'&&run.conclusion==='success'){state=hours>w.maxHours?'warn':'ok';label=hours>w.maxHours?'Antigua':'Correcto';}
        else if(run.status==='completed'){state='bad';label='Falló';}
        return {...w,state,label,hours,run};
      }catch(e){return {...w,state:'warn',label:'No comprobado',hours:null,error:e.message};}
    }));
  }

  function aggregateMissing(data){
    const out=new Map();
    const source=(data&&data.busquedasSinResultadoPorSeccion&&data.busquedasSinResultadoPorSeccion.items)||[];
    source.forEach(x=>{const k=norm(x.termino);if(!k)return;const prev=out.get(k)||{termino:text(x.termino),busquedas:0,ultimaFecha:'',secciones:new Set()};prev.busquedas+=Number(x.busquedas)||0;if(String(x.ultimaFecha||'')>prev.ultimaFecha)prev.ultimaFecha=String(x.ultimaFecha||'');if(x.seccion)prev.secciones.add(text(x.seccion));out.set(k,prev);});
    return out;
  }

  function trendItems(d7,d30){
    const a=aggregateMissing(d7),b=aggregateMissing(d30),rows=[];
    a.forEach((x,k)=>{
      const total30=b.get(k)?.busquedas ?? null;
      const prev23=Math.max(0,total30-x.busquedas);
      const expected7=(prev23/23)*7;
      const growth=expected7>0?((x.busquedas-expected7)/expected7)*100:null;
      rows.push({...x,total30,growth,expected7});
    });
    return rows.filter(x=>x.busquedas>=1).sort((p,q)=>(q.growth??-Infinity)-(p.growth??-Infinity)||q.busquedas-p.busquedas).slice(0,6);
  }

  function firstSeenMap(){try{return JSON.parse(localStorage.getItem(STORE_FIRST_SEEN)||'{}')||{};}catch(_e){return {};}}
  function saveFirstSeen(rows){const m=firstSeenMap(),today=new Date().toISOString().slice(0,10);let changed=false;rows.forEach(x=>{const k=norm(x.termino);if(k&&!m[k]){m[k]=today;changed=true;}});if(changed)try{localStorage.setItem(STORE_FIRST_SEEN,JSON.stringify(m));}catch(_e){}return m;}
  function seenDays(v){if(!v)return 0;const d=new Date(v+'T12:00:00');return Number.isNaN(d.getTime())?0:Math.max(0,Math.floor((Date.now()-d.getTime())/86400000));}

  function buildPending(allData){
    const rows=[...aggregateMissing(allData).values()].sort((a,b)=>b.busquedas-a.busquedas||String(b.ultimaFecha).localeCompare(String(a.ultimaFecha)));
    const first=saveFirstSeen(rows);
    return rows.map(x=>({...x,trackedDays:seenDays(first[norm(x.termino)]),lastDays:daysAgo(x.ultimaFecha)}));
  }

  function detectEvent(events,patterns){
    const list=Array.isArray(events)?events:[];
    const row=list.find(x=>patterns.some(r=>r.test(String(x.evento||''))));
    return row?Number(row.eventos)||0:null;
  }

  function setNotice(message,type){const e=$('accessNotice')&&!$('accessPanel').classList.contains('d-none')?$('accessNotice'):$('globalNotice');e.textContent=message;e.className='notice '+(type==='bad'?'notice-bad':type==='warn'?'notice-warn':type==='ok'?'notice-ok':'notice-info');}

  function renderKpis(){
    const d=state.data7||{},sum=d.resumen||{},missing=d.busquedasSinResultadoPorSeccion||{};
    const metric=v=>v==null?'—':fmt(v);
    const unavailable=state.analyticsErrors['7']?'No disponible':'Consultando…';
    $('kpiUsers').textContent=metric(sum.usuarios);
    $('kpiUsersSub').textContent=sum.sesiones==null?unavailable:fmt(sum.sesiones)+' sesiones';
    $('kpiMissing').textContent=metric(missing.totalBusquedas);
    $('kpiMissingSub').textContent=missing.totalTerminos==null?unavailable:fmt(missing.totalTerminos)+' términos';
    $('kpiContent').textContent=state.content?fmt(state.content.dic.length+state.content.voc.length):'—';
    $('kpiContentSub').textContent=state.content?fmt(state.content.dic.length)+' Diccionario · '+fmt(state.content.voc.length)+' Vocabulario':state.contentError?'No disponible':'Consultando…';
    $('kpiAlerts').textContent=state.contentPending||state.repoPending?'—':fmt(state.alerts.filter(a=>a.level!=='green').length);
    $('kpiAlertsSub').textContent=state.contentPending||state.repoPending?'Comprobando…':state.alerts.some(a=>a.level==='red')?'Hay elementos urgentes':state.alerts.some(a=>a.level==='yellow')?'Hay elementos por revisar':'Sin fallos detectados';
  }

  function computeAlerts(){
    const alerts=[];
    if(state.contentError)alerts.push({level:'yellow',title:'Inventario no disponible',detail:'No se pudo leer una de las fuentes. No se han contado las fichas como cero.',href:'estado.html'});
    if(Object.keys(state.analyticsErrors).length)alerts.push({level:'yellow',title:'Analytics incompleto',detail:'Uno o más períodos no respondieron. Las cifras ausentes no equivalen a cero.',href:'#estadisticas'});
    state.workflows.forEach(w=>{
      if(w.state==='bad')alerts.push({level:'red',title:'Falló '+w.title,detail:'La última automatización terminó con error.',href:'estado.html'});
      else if(w.state==='warn')alerts.push({level:'yellow',title:w.title+' necesita revisión',detail:w.label==='Antigua'?'La última sincronización es más antigua de lo esperado.':'No se pudo confirmar su estado.',href:'estado.html'});
    });
    if(state.data7){
      const err=Number(state.data7.errores&&state.data7.errores.total)||0;
      if(err>=5)alerts.push({level:'red',title:fmt(err)+' errores técnicos en 7 días',detail:'Revisa errores de imagen, multimedia o JavaScript.',href:'busquedas.html#estadisticas'});
      else if(err>0)alerts.push({level:'yellow',title:fmt(err)+' error(es) técnico(s) reciente(s)',detail:'Conviene revisar la sección de Estadísticas.',href:'busquedas.html#estadisticas'});
      const miss=Number(state.data7.busquedasSinResultadoPorSeccion&&state.data7.busquedasSinResultadoPorSeccion.totalBusquedas)||0;
      if(miss>0)alerts.push({level:'yellow',title:fmt(miss)+' búsquedas sin resultado esta semana',detail:'El Admin ordenó las palabras con mayor demanda más abajo.',href:'#pendientes'});
    }
    if(state.audit){
      if(state.audit.duplicates.length)alerts.push({level:'red',title:fmt(state.audit.duplicates.length)+' posible(s) duplicado(s)',detail:'Se detectaron palabras repetidas dentro de la misma sección/categoría.',href:'#salud'});
      if(state.audit.missingImage.length)alerts.push({level:'yellow',title:fmt(state.audit.missingImage.length)+' fichas sin imagen',detail:'Las fichas sin imagen no cuentan como contenido visual completo.',href:'#salud'});
      if(state.audit.missingEnglish.length)alerts.push({level:'yellow',title:fmt(state.audit.missingEnglish.length)+' términos sin traducción al inglés',detail:'Revisa las columnas de inglés del contenido en Google Sheets.',href:'#salud'});
      if(state.audit.missingCategory.length)alerts.push({level:'yellow',title:fmt(state.audit.missingCategory.length)+' fichas sin categoría',detail:'Conviene corregir la clasificación del contenido.',href:'#salud'});
    }
    if(state.repo&&(!state.repo.dev||!state.repo.main))alerts.push({level:'yellow',title:'Estado de ramas no comprobado',detail:'GitHub no devolvió ambas referencias.',href:'estado.html'});
    if(!state.contentPending&&!state.repoPending&&!alerts.some(a=>a.level==='red'||a.level==='yellow'))alerts.push({level:'green',title:'Sin alertas importantes',detail:'Las comprobaciones disponibles aparecen correctas.',href:'#salud'});
    state.alerts=alerts;
  }

  function renderAlerts(){
    const e=$('alertsList');
    if(!state.alerts.length){e.innerHTML='<div class="alert-empty">✅ No se detectaron alertas.</div>';return;}
    e.innerHTML=state.alerts.slice(0,8).map(a=>'<div class="alert-item '+a.level+'"><span class="alert-dot"></span><div class="alert-main"><b>'+esc(a.title)+'</b><span>'+esc(a.detail)+'</span></div><a class="alert-action" href="'+esc(a.href||'#')+'">Revisar →</a></div>').join('');
  }

  function renderTrends(){
    const e=$('trendGrid');
    if(state.analyticsErrors['30'])return;
    if(state.analyticsErrors['7']){
      e.innerHTML='<div class="notice notice-warn" style="grid-column:1/-1">Faltan los datos de 7 días. Actualiza el panel para volver a intentarlo.</div>';
      return;
    }
    if(!state.data7||!state.data30){e.innerHTML='<div class="skeleton h130"></div><div class="skeleton h130"></div><div class="skeleton h130"></div>';return;}
    const rows=trendItems(state.data7,state.data30);
    if(!rows.length){e.innerHTML='<div class="alert-empty" style="grid-column:1/-1">No hay suficiente actividad reciente para calcular tendencias.</div>';return;}
    e.innerHTML=rows.map((x,i)=>'<article class="card trend-card"><div class="trend-top"><div><div class="trend-rank">#'+(i+1)+'</div><div class="trend-word" title="'+esc(x.termino)+'">'+esc(x.termino)+'</div></div><span class="trend-badge '+(x.growth<0?'down':'')+'">'+(x.growth===null?(x.total30===x.busquedas?'Sin base previa':'Sin comparación'):x.growth===0?'Sin cambio':(x.growth>0?'↑ ':'↓ ')+pct(Math.abs(x.growth)))+'</span></div><div class="trend-meta"><b>'+fmt(x.busquedas)+'</b> búsquedas en 7 días · '+esc([...x.secciones].join(' / ')||'—')+'</div><div class="trend-actions"><button type="button" data-copy-term="'+encodeURIComponent(x.termino)+'">Copiar</button><button type="button" data-create-term="'+encodeURIComponent(x.termino)+'">➕ Crear</button></div></article>').join('');
    wireTermButtons(e);
  }

  function renderPending(){
    const box=$('pendingTable');
    if(!state.dataAll){box.innerHTML='<div class="loading-inline">Cargando historial completo de búsquedas…</div>';return;}
    const rows=buildPending(state.dataAll).slice(0,30);
    if(!rows.length){box.innerHTML='<div class="alert-empty">✅ No hay pendientes registrados.</div>';return;}
    box.innerHTML='<table class="pending-table"><thead><tr><th>#</th><th>Palabra</th><th>Sección</th><th>Búsquedas</th><th>Última búsqueda</th><th>Seguimiento</th><th>Prioridad</th><th></th></tr></thead><tbody>'+rows.map((x,i)=>{const hot=x.busquedas>=10||x.lastDays===0;const warm=x.busquedas>=4||x.trackedDays>=7;const cls=hot?'state-hot':warm?'state-warm':'state-normal';const label=hot?'Alta':warm?'Media':'Normal';return '<tr><td>'+(i+1)+'</td><td><strong>'+esc(x.termino)+'</strong></td><td>'+esc([...x.secciones].join(' / ')||'—')+'</td><td><strong>'+fmt(x.busquedas)+'</strong></td><td>'+esc(gaDateLabel(x.ultimaFecha))+(x.lastDays!=null?'<div class="metric-meta">hace '+fmt(x.lastDays)+' día(s)</div>':'')+'</td><td>'+fmt(x.trackedDays)+' día(s)<div class="metric-meta">desde que este Admin lo sigue</div></td><td><span class="state '+cls+'">'+label+'</span></td><td><button class="create-btn" type="button" data-create-term="'+encodeURIComponent(x.termino)+'">➕ Crear</button></td></tr>';}).join('')+'</tbody></table>';
    wireTermButtons(box);
  }

  function renderContent(){
    if(state.content){
    const cats=categories(state.content).slice(0,10),max=cats[0]?cats[0].count:1;
    $('categoryList').innerHTML=cats.map(x=>'<div class="metric-row"><div><div class="metric-name">'+esc(x.name)+'</div><div class="track"><span style="width:'+Math.max(4,(x.count/max)*100)+'%"></span></div></div><div class="metric-value">'+fmt(x.count)+'</div></div>').join('')||'<div class="metric-meta">Sin categorías.</div>';
    }
    const pages=(state.data30&&state.data30.paginas)||[];const maxP=pages[0]?Number(pages[0].vistas)||1:1;
    $('pageListHome').innerHTML=pages.slice(0,10).map(x=>'<div class="metric-row"><div><div class="metric-name" title="'+esc(x.pagina)+'">'+esc(x.pagina||'—')+'</div><div class="track"><span style="width:'+Math.max(4,((Number(x.vistas)||0)/maxP)*100)+'%"></span></div></div><div class="metric-value">'+fmt(x.vistas)+'</div></div>').join('')||'<div class="metric-meta">'+(state.analyticsErrors['30']?'Analytics no disponible.':state.data30?'Sin páginas registradas.':'Consultando…')+'</div>';
    if(!state.content)return;
    const a=state.audit||auditContent(state.content);const total=a.total;const imgOk=total-a.missingImage.length,vidOk=total-a.missingVideo.length;
    $('contentQuality').innerHTML='<div class="quality-box"><strong>'+fmt(state.content.dic.length)+'</strong><span>Diccionario</span><small>Registros del inventario</small></div><div class="quality-box"><strong>'+fmt(state.content.voc.length)+'</strong><span>Vocabulario</span><small>Registros del inventario</small></div><div class="quality-box"><strong>'+(total?Math.round(imgOk/total*100)+'%':'—')+'</strong><span>Con imagen</span><small>'+fmt(imgOk)+' de '+fmt(total)+'</small></div><div class="quality-box"><strong>'+(total?Math.round(vidOk/total*100)+'%':'—')+'</strong><span>Con video</span><small>'+fmt(vidOk)+' de '+fmt(total)+'</small></div>';
  }

  function renderFunnel(){
    const d=state.data30||{};const count=v=>v==null||v===''||!Number.isFinite(Number(v))?null:Number(v);const searches=count(d.busquedasPorSeccion?.totalBusquedas)??count(d.busquedasPopulares?.totalBusquedas);const misses=count(d.busquedasSinResultadoPorSeccion?.totalBusquedas);const useful=searches==null||misses==null||misses>searches?null:searches-misses;const ev=d.eventos||[];
    const opens=detectEvent(ev,[/open.*(?:word|ficha|entry)/i,/(?:word|ficha|entry).*open/i,/select_content/i,/view_item/i]);
    const videos=detectEvent(ev,[/video.*(?:play|start)/i,/(?:play|start).*video/i,/youtube.*(?:play|start)/i]);
    const step=(label,val,sub)=>'<div class="funnel-step"><div class="funnel-label">'+esc(label)+'</div><div class="funnel-value">'+(val==null?'—':fmt(val))+'</div><div class="funnel-sub">'+esc(sub)+'</div></div>';
    $('funnel').innerHTML=step('Búsquedas',searches,'Intentos registrados en 30 días')+step('Con resultado',useful,useful==null?'Datos insuficientes o inconsistentes para estimar':'Estimación: búsquedas menos búsquedas sin resultado')+step('Ficha abierta',opens,opens==null?'La telemetría actual no expone un evento inequívoco de apertura de ficha':'Evento detectado automáticamente')+step('Video reproducido',videos,videos==null?'La telemetría actual no expone un evento inequívoco de reproducción':'Evento detectado automáticamente');
  }

  function renderAudit(){
    if(!state.audit){$('auditGrid').innerHTML=state.contentError?'<div class="notice notice-warn" style="grid-column:1/-1">Inventario no disponible. Actualiza para volver a comprobar.</div>':'<div class="skeleton h130"></div><div class="skeleton h130"></div>';return;}
    const a=state.audit;
    const card=(title,n,cls,desc,items)=>'<article class="card audit-card"><h3>'+esc(title)+'</h3><strong class="'+cls+'">'+fmt(n)+'</strong><p>'+esc(desc)+'</p>'+(items&&items.length?'<ul class="audit-list">'+items.slice(0,5).map(x=>'<li>'+esc(x.palabra||wordOf(x.x)||String(x))+'</li>').join('')+'</ul>':'')+'</article>';
    $('auditGrid').innerHTML=card('Posibles duplicados',a.duplicates.length,a.duplicates.length?'bad':'good','Misma palabra, sección y categoría.',a.duplicates)+card('Sin imagen',a.missingImage.length,a.missingImage.length?'warn':'good','Fichas sin una ruta de imagen reconocible.',a.missingImage)+card('Sin video',a.missingVideo.length,a.missingVideo.length?'warn':'good','Puede ser válido en Diccionario; revisar según el tipo.',a.missingVideo)+card('Sin categoría',a.missingCategory.length,a.missingCategory.length?'bad':'good','Contenido que necesita clasificación.',a.missingCategory)+card('Diccionario sin definición',a.missingDefinition.length,a.missingDefinition.length?'bad':'good','Entradas sin concepto/definición detectable.',a.missingDefinition)+card('Filas sin palabra',a.brokenNames.length,a.brokenNames.length?'bad':'good','Registros sin nombre de contenido.',a.brokenNames)+card('Inglés pendiente',a.missingEnglish.length,a.missingEnglish.length?'warn':'good','Términos ingleses ausentes o con error: '+fmt(a.missingEnglish.length)+' de '+fmt(a.englishTotal)+' revisados.',a.missingEnglish);
  }

  function renderDeploy(){
    const r=state.repo;if(!r){$('deployGrid').innerHTML='<div class="notice notice-warn" style="grid-column:1/-1">No se pudo consultar GitHub.</div>';return;}
    const devSha=r.dev&&r.dev.commit&&r.dev.commit.sha||'';const mainSha=r.main&&r.main.commit&&r.main.commit.sha||'';const same=devSha&&mainSha&&devSha===mainSha;const source=r.pages&&r.pages.source?((r.pages.source.branch||'—')+' / '+(r.pages.source.path||'/')):'No confirmado';
    $('deployGrid').innerHTML='<article class="card deploy-card"><h3>develop</h3><strong class="deploy-sha">'+esc(devSha?devSha.slice(0,8):'—')+'</strong><p>Commit actual de trabajo.</p></article><article class="card deploy-card"><h3>main</h3><strong class="deploy-sha">'+esc(mainSha?mainSha.slice(0,8):'—')+'</strong><p class="'+(same?'good':'warn')+'">'+(!devSha||!mainSha?'No comprobado.':same?'Mismo commit.':'Ramas distintas; comprueba la publicación real.')+'</p></article><article class="card deploy-card"><h3>GitHub Pages</h3><strong style="font-size:14px">'+esc(source)+'</strong><p>Fuente de publicación detectada por GitHub.</p></article><article class="card deploy-card"><h3>PWA visible</h3><strong>'+esc(r.liveVersion)+'</strong><p>Versión detectada en el Service Worker servido por el sitio.</p></article><article class="card deploy-card"><h3>PWA develop</h3><strong>'+esc(r.devVersion)+'</strong><p class="'+(r.liveVersion===r.devVersion?'good':'warn')+'">'+(r.liveVersion===r.devVersion?'Coincide con la versión visible.':'La versión visible y develop no coinciden.')+'</p></article><article class="card deploy-card"><h3>Rama por defecto</h3><strong style="font-size:17px">'+esc(r.repo&&r.repo.default_branch||'—')+'</strong><p>Configuración del repositorio.</p></article>';
  }

  // Solo se comparan versiones de los dos catálogos. No se envían claves ni datos de Analytics.
  function compareCatalog(current,previous,id){
    function index(rows){
      if(!Array.isArray(rows)||!rows.length)throw new Error('El catálogo está vacío o no es una lista.');
      const result=new Map();
      for(const row of rows){
        const key=text(row?.[id]);
        if(!key||result.has(key)||typeof row.palabra!=='string')throw new Error('Hay fichas sin identificador, repetidas o de otro catálogo.');
        result.set(key,row);
      }
      return result;
    }
    const now=index(current),old=index(previous);
    const added=[],removed=[],changed=[];
    for(const [key,row] of now){
      if(!old.has(key)){added.push(row.palabra);continue;}
      const before=old.get(key);
      const fields=[...new Set([...Object.keys(before),...Object.keys(row)])].filter(f=>JSON.stringify(before[f])!==JSON.stringify(row[f]));
      if(fields.length)changed.push(row.palabra+' · '+fields.join(', '));
    }
    for(const [key,row] of old)if(!now.has(key))removed.push(row.palabra);
    return {added,removed,changed};
  }

  function installHistory(){
    const catalog=$('catalogName'),versions=$('catalogVersion'),status=$('catalogStatus'),result=$('catalogChanges');
    const list=$('catalogLoad'),compare=$('catalogCompare'),download=$('catalogDownload');
    const config={dic:['palabras','id'],voc:['vocabulario','idQuiz']};
    let selected=null,controller=null;
    function reset(){
      controller?.abort();controller=null;
      versions.replaceChildren();versions.disabled=false;versions.hidden=true;
      selected=null;list.disabled=false;compare.disabled=true;download.disabled=true;
      result.replaceChildren();status.textContent='';
    }
    async function get(url,signal){
      const timer=setTimeout(()=>{if(controller?.signal===signal)controller.abort();},16000);
      try{
        const r=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer'});
        if(!r.ok)throw new Error('GitHub no respondió correctamente. Intenta más tarde.');
        return await r.json();
      }finally{clearTimeout(timer);}
    }
    catalog.addEventListener('change',reset);
    versions.addEventListener('change',()=>{
      result.replaceChildren();status.textContent='';selected=null;download.disabled=true;
    });
    list.addEventListener('click',async()=>{
      reset();
      const run=controller=new AbortController(),file=config[catalog.value][0];
      status.textContent='Consultando versiones…';list.disabled=true;
      try{
        const items=await get('https://api.github.com/repos/'+REPO+'/commits?sha='+BRANCH_DEV+'&path=data/'+file+'.json&per_page=12',run.signal);
        if(controller!==run)return;
        for(const entry of items){
          if(!/^[a-f0-9]{40}$/.test(entry.sha))continue;
          const date=new Date(entry.commit.committer.date).toLocaleString('es-PE',{timeZone:'America/Lima',dateStyle:'medium',timeStyle:'short'});
          versions.add(new Option(date+' · '+entry.sha.slice(0,8),entry.sha));
        }
        if(!versions.length)throw Error();
        versions.hidden=false;compare.disabled=false;
        status.textContent='Elige una versión para compararla con la web. Horario de Perú.';
      }catch(_e){if(controller===run)status.textContent='No se pudo consultar el historial. Vuelve a intentarlo más tarde.';}
      finally{if(controller===run)list.disabled=false;}
    });
    compare.addEventListener('click',async()=>{
      const type=catalog.value,[file,id]=config[type],sha=versions.value;
      if(!state.content){status.textContent='Espera a que cargue el inventario o actualiza el panel.';return;}
      if(!/^[a-f0-9]{40}$/.test(sha))return;
      const run=controller=new AbortController();
      versions.disabled=true;compare.disabled=true;download.disabled=true;list.disabled=true;
      result.replaceChildren();status.textContent='Comparando fichas…';
      try{
        const previous=await get('https://raw.githubusercontent.com/'+REPO+'/'+sha+'/data/'+file+'.json',run.signal);
        if(controller!==run)return;
        const {added,removed,changed}=compareCatalog(state.content[type],previous,id);
        selected={file,sha,previous};
        status.textContent='Cambios desde esa versión hasta la web actual · '+added.length+' nuevas, '+removed.length+' retiradas y '+changed.length+' modificadas.';
        for(const [label,rows] of [['Nuevas',added],['Retiradas',removed],['Modificadas y campos que cambiaron',changed]]){
          if(!rows.length)continue;
          const group=document.createElement('details'),title=document.createElement('summary'),ul=document.createElement('ul');
          title.textContent=label+' ('+rows.length+')';
          for(const value of rows){const li=document.createElement('li');li.textContent=value;ul.appendChild(li);}
          group.append(title,ul);result.appendChild(group);
        }
        download.disabled=false;
      }catch(_e){if(controller===run)status.textContent='No se pudo leer o validar la versión. No se modificó el catálogo.';}
      finally{if(controller===run){list.disabled=false;versions.disabled=false;compare.disabled=false;}}
    });
    download.addEventListener('click',()=>{
      if(!selected||state.locked||!state.key)return;
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([JSON.stringify(selected.previous,null,2)],{type:'application/json'}));
      link.download=selected.file+'-'+selected.sha.slice(0,8)+'.json';
      link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    });
    return reset;
  }
  let resetHistory=null;

  let resourceRun=null;
  function stopAudit(){
    if(!resourceRun)return;
    resourceRun.abort();resourceRun=null;
    $('btnAuditResources').textContent='Revisar recursos';
    $('mediaStatus').textContent='Revisión cancelada. Puedes volver a iniciarla.';
  }
  function validYoutube(value){
    const id=/^[a-zA-Z0-9_-]{11}$/;
    if(id.test(value))return true;
    try{
      const u=new URL(value);
      if(u.protocol!=='https:'||u.username||u.password||u.port)return false;
      const pieces=u.pathname.split('/').filter(Boolean);
      if(u.hostname==='youtu.be')return pieces.length===1&&id.test(pieces[0]);
      if(!['www.youtube.com','youtube.com','m.youtube.com','www.youtube-nocookie.com'].includes(u.hostname))return false;
      if(u.pathname==='/watch')return id.test(u.searchParams.get('v')||'');
      return pieces.length===2&&['embed','shorts','live'].includes(pieces[0])&&id.test(pieces[1]);
    }catch(_e){return false;}
  }
  function mediaPlan(content,origin){
    const images=new Map(),issues=[];
    let videos=0,invalid=0;
    for(const [section,entries] of [['Diccionario',content.dic],['Vocabulario',content.voc]]){
      for(const item of entries){
        const label=section+' · '+(wordOf(item)||'Sin palabra')+' · '+categoryOf(item);
        const video=text(item.video);
        if(video){
          videos++;
          if(!validYoutube(video)){invalid++;issues.push(label+' · Revisar formato del video');}
        }
        // No interpretar las descripciones de ilustraciones como rutas de red.
        const src=text(item.imagen);
        if(!imageReal(src)&&! /^(?:img\/|\.\.?\/|\/|https?:\/\/)/i.test(src))continue;
        src.split(',').forEach((part,i)=>{
          const title=label+' · Imagen '+(i+1);
          try{
            const path=part.trim();
            if(!imageReal(path)){issues.push(title+' · Ruta no reconocida');return;}
            const url=new URL(path,origin+'/');
            if(url.origin!==origin||url.username||url.password||!url.pathname.startsWith('/img/')){
              issues.push(title+' · Fuera del catálogo local, sin comprobar');return;
            }
            url.hash='';
            if(!images.has(url.href))images.set(url.href,[]);
            images.get(url.href).push(title);
          }catch(_e){issues.push(title+' · Ruta inválida');}
        });
      }
    }
    return {images,issues,videos,invalid};
  }
  function loadImage(url,signal){
    return new Promise(resolve=>{
      const img=new Image();
      const finish=reason=>{
        clearTimeout(timer);
        signal.removeEventListener('abort',cancel);
        img.onload=img.onerror=null;
        if(reason)img.removeAttribute('src');
        resolve(reason);
      };
      const cancel=()=>finish('Cancelado');
      const timer=setTimeout(()=>finish('Tiempo agotado'),10000);
      signal.addEventListener('abort',cancel,{once:true});
      img.onload=()=>finish(img.naturalWidth&&img.naturalHeight?'':'Sin dimensiones');
      img.onerror=()=>finish('No se pudo cargar');
      img.referrerPolicy='no-referrer';
      img.src=url;
    });
  }
  async function testResources(){
    if(resourceRun){stopAudit();return;}
    const status=$('mediaStatus');
    if(!state.content){status.textContent='Inventario no disponible. Actualiza el panel e inténtalo de nuevo.';return;}
    const run=new AbortController();
    resourceRun=run;
    const btn=$('btnAuditResources'),bar=$('mediaProgress'),list=$('mediaIssues');
    btn.textContent='Cancelar revisión';
    $('mediaDetails').hidden=true;list.textContent='';
    try{
      const {images,issues,videos,invalid}=mediaPlan(state.content,location.origin);
      const jobs=[...images.entries()];
      let index=0,done=0,failed=0;
      bar.max=jobs.length||1;bar.value=0;bar.hidden=!jobs.length;
      status.textContent='Revisando '+fmt(jobs.length)+' imágenes…';
      async function worker(){
        while(index<jobs.length&&!run.signal.aborted){
          const [url,titles]=jobs[index++];
          const error=await loadImage(url,run.signal);
          if(run.signal.aborted)return;
          if(error){
            failed++;
            for(const title of titles)issues.push(title+' · '+error+' · '+new URL(url).pathname);
          }
          bar.value=++done;
          if(done%10===0)status.textContent=fmt(done)+' de '+fmt(jobs.length)+' imágenes revisadas';
        }
      }
      await Promise.all(Array.from({length:4},worker));
      if(resourceRun!==run)return;
      for(const issue of issues){
        const li=document.createElement('li');li.textContent=issue;list.appendChild(li);
      }
      $('mediaDetails').hidden=!issues.length;
      status.textContent=fmt(done-failed)+' de '+fmt(done)+' imágenes únicas cargadas. '+
        fmt(videos-invalid)+' de '+fmt(videos)+' videos con formato válido. '+
        (issues.length?fmt(issues.length)+' observaciones.':'Sin incidencias en los recursos revisados.');
    }catch(_e){
      if(resourceRun===run)status.textContent='No se pudo terminar la revisión. Vuelve a intentarlo.';
    }finally{
      if(resourceRun===run){resourceRun=null;btn.textContent='Revisar recursos';}
    }
  }

  function wireTermButtons(root){
    root.querySelectorAll('[data-copy-term]').forEach(b=>b.addEventListener('click',async()=>{const term=decodeURIComponent(b.dataset.copyTerm||'');try{await navigator.clipboard.writeText(term);b.textContent='✓ Copiado';setTimeout(()=>b.textContent='Copiar',900);}catch(_e){}}));
    root.querySelectorAll('[data-create-term]').forEach(b=>b.addEventListener('click',()=>openPublisher(decodeURIComponent(b.dataset.createTerm||''))));
  }

  async function openPublisher(term){
    state.publisherUrl=readPublisherUrl();
    if(!state.publisherUrl){openPublisherModal();return;}
    if(term){try{await navigator.clipboard.writeText(term);}catch(_e){}}
    let url=state.publisherUrl;
    try{const u=new URL(url);if(term)u.searchParams.set('lsp_prefill',term);url=u.toString();}catch(_e){}
    window.open(url,'_blank','noopener');
    if(term)setNotice('“'+term+'” fue copiada. Se abrió el Publicador para que puedas crearla.','ok');
  }

  function readPublisherUrl(){
    try{return text(localStorage.getItem(STORE_PUBLISHER));}catch(_e){return '';}
  }
  let publisherTrigger=null;
  function openPublisherModal(){
    publisherTrigger=document.activeElement;
    state.publisherUrl=readPublisherUrl();
    $('publisherUrl').value=state.publisherUrl;
    $('publisherModal').classList.remove('d-none');
    $('publisherUrl').focus();
  }
  function closePublisherModal(){
    $('publisherModal').classList.add('d-none');
    $('publisherUrl').value='';
    if(!state.locked)publisherTrigger?.focus();
    publisherTrigger=null;
  }
  function savePublisher(){const u=text($('publisherUrl').value);if(u&&!validApiUrl(u.split('?')[0])){alert('La URL debe ser una implementación /exec oficial de Google Apps Script.');return;}try{if(u)localStorage.setItem(STORE_PUBLISHER,u);else localStorage.removeItem(STORE_PUBLISHER);}catch(_e){alert('El navegador bloqueó el almacenamiento. No se guardaron los cambios.');return;}state.publisherUrl=u;closePublisherModal();setNotice(u?'URL privada del Publicador guardada solo en este navegador.':'Se quitó la URL del Publicador.','ok');}

  let lastActivity=Date.now();
  function markConnected(){
    $('adminKey').value='';
    document.body.classList.add('admin-ready');
    lastActivity=Date.now();
    window.dispatchEvent(new Event('lsp-admin-ready'));
  }
  function lock(){
    if(state.locked)return;
    const wasConnected=document.body.classList.contains('admin-ready');
    state.locked=true;
    accessVersion++;
    clearTimeout(lockTimer);
    stopAudit();
    resetHistory?.();
    closePublisherModal();
    state.key='';state.remember=false;
    $('adminKey').value='';$('rememberAccess').checked=false;
    $('btnConnect').disabled=false;$('btnConnect').textContent='Entrar';
    $('unlockKey').value='';$('unlockMessage').textContent='';
    $('btnUnlock').disabled=false;
    $('btnUnlock').textContent=wasConnected?'Desbloquear':'Volver al formulario';
    if(!wasConnected)$('accessStatus').textContent='Sin conectar';
    $('leaveSession').hidden=!wasConnected;
    if(!wasConnected)$('unlockMessage').textContent='No hay una sesión abierta. Vuelve al formulario para ingresar.';
    try{localStorage.removeItem(STORE_ACCESS);}catch(_e){}
    try{sessionStorage.removeItem(SESSION_KEY);}catch(_e){}
    cacheClear();
    $('lockScreen').classList.remove('d-none');
    $('lockScreen').showModal();
    $('unlockKey').focus();
  }
  function dismissLock(){
    $('lockScreen').close();
    $('lockScreen').classList.add('d-none');
    $('unlockKey').value='';state.locked=false;
  }
  async function unlock(){
    const btn=$('btnUnlock');
    if(!state.locked||btn.disabled)return;
    if(!document.body.classList.contains('admin-ready')){
      dismissLock();$('adminKey').focus();return;
    }
    const version=accessVersion,key=text($('unlockKey').value);
    if(!key){$('unlockMessage').textContent='Escribe la clave privada.';$('unlockKey').focus();return;}
    btn.disabled=true;btn.textContent='Comprobando…';$('unlockMessage').textContent='';
    try{
      await probeAccess(state.api,key);
      if(version!==accessVersion)return;
      sessionStorage.setItem(SESSION_KEY,key);
      state.key=key;dismissLock();
      lastActivity=Date.now();resetAutolock();
      $('btnLock').focus();
    }catch(e){
      if(version!==accessVersion)return;
      $('unlockKey').value='';
      $('unlockMessage').textContent=/clave incorrecta|unauthorized|no autorizado/i.test(e.message)
        ?'Clave incorrecta. Vuelve a intentarlo.':'No se pudo validar la sesión. Revisa la conexión y los permisos del navegador.';
      $('unlockKey').focus();
    }finally{
      if(version===accessVersion){btn.textContent='Desbloquear';btn.disabled=false;}
    }
  }
  let lockTimer=null;
  function resetAutolock(event){
    clearTimeout(lockTimer);
    if(state.locked||!state.key)return;
    const now=Date.now();
    if(now-lastActivity>=AUTOLOCK_MS){lock();return;}
    if(event?.isTrusted&&['pointerdown','keydown','touchstart','wheel'].includes(event.type))lastActivity=now;
    lockTimer=setTimeout(lock,AUTOLOCK_MS-(now-lastActivity));
  }

  async function connect(){
    if(state.locked||$('btnConnect').disabled)return;
    const api=text($('apiUrl').value),key=text($('adminKey').value),remember=$('rememberAccess').checked;
    if(!validApiUrl(api)){setNotice('La URL debe ser una implementación /exec oficial de Google Apps Script.','bad');return;}
    if(!key){setNotice('Escribe la clave privada del Admin.','bad');return;}
    const btn=$('btnConnect');
    btn.disabled=true;btn.textContent='Comprobando acceso…';
    $('accessStatus').textContent='Comprobando';
    setNotice('Validando la URL y la clave. Esto debe tomar solo unos segundos.','info');
    const version=++accessVersion;
    try{
      await probeAccess(api,key);
      if(version!==accessVersion)return;
      state.api=api;state.key=key;state.remember=remember;
      try{saveCredentials(api,key,remember);}catch(_e){
        state.key='';
        throw new Error('No se pudo guardar la sesión. Revisa los permisos de almacenamiento de este navegador.');
      }
      $('accessStatus').textContent='Conectado';
      $('accessPanel').classList.add('d-none');
      $('dashboard').classList.remove('d-none');
      markConnected();
      btn.textContent='Entrar';btn.disabled=false;
      setNotice('Acceso correcto. Cargando primero los indicadores esenciales…','info');
      // La carga pesada ocurre después de entrar y ya no bloquea el acceso.
      loadAll(false).catch(e=>{
        setNotice('El acceso es correcto, pero Analytics no pudo terminar de cargar: '+e.message,'bad');
        $('btnRefresh').disabled=false;
      });
    }catch(e){
      if(version!==accessVersion)return;
      btn.disabled=false;btn.textContent='Entrar';
      $('accessStatus').textContent='Sin conectar';
      const msg=String(e&&e.message||'No se pudo conectar.');
      if(/Clave incorrecta/i.test(msg))setNotice('La URL respondió, pero la clave privada no es correcta.','bad');
      else setNotice(msg,'bad');
    }
  }

  function progressMessage(){
    if(state.data7&&state.content&&!state.data30)return 'Indicadores esenciales listos. Cargando tendencias y páginas de 30 días…';
    if(state.data30&&!state.dataAll)return 'Resumen y tendencias listos. Cargando historial completo en segundo plano…';
    if(state.dataAll)return '✅ Panel actualizado. Los datos pesados se cargaron de forma progresiva y quedan en caché durante 5 minutos.';
    return 'Cargando primero los indicadores esenciales. Los análisis pesados aparecerán después.';
  }

  async function loadAll(force){
    const token=++state.loadToken;state.lastLoaded=Date.now();resetAutolock();
    $('btnRefresh').disabled=true;$('freshness').textContent='Actualizando…';setNotice('Cargando el panel…','info');
    state.repo=null;state.workflows=[];state.alerts=[];state.contentError='';state.analyticsErrors={};state.contentPending=true;state.repoPending=true;
    state.data7=null;state.data30=null;state.dataAll=null;state.content=null;state.audit=null;
    stopAudit();
    resetHistory?.();
    $('mediaStatus').textContent='Pulsa «Revisar recursos» para empezar.';
    $('mediaProgress').hidden=true;$('mediaDetails').hidden=true;
    setInventory(null);
    $('categoryList').textContent='Consultando…';$('pageListHome').textContent='Consultando…';$('contentQuality').textContent='';
    renderKpis();renderTrends();renderPending();renderAudit();$('funnel').textContent='Consultando…';

    // Contenido y estado del repositorio nunca deben depender de Analytics.
    const contentP=loadContent().then(c=>{if(token!==state.loadToken)return;state.contentPending=false;state.content=c;state.audit=auditContent(c);renderContent();setInventory(c);renderAudit();computeAlerts();renderAlerts();renderKpis();}).catch(()=>{if(token!==state.loadToken)return;state.contentPending=false;state.contentError='No disponible';$('categoryList').textContent='Inventario no disponible';$('contentQuality').textContent='';renderAudit();computeAlerts();renderAlerts();renderKpis();});
    const repoP=Promise.all([loadRepo(),loadWorkflows()]).then(([r,w])=>{if(token!==state.loadToken)return;state.repoPending=false;state.repo=r;state.workflows=w;renderDeploy();computeAlerts();renderAlerts();renderKpis();}).catch(()=>{if(token!==state.loadToken)return;state.repoPending=false;state.repo={};renderDeploy();computeAlerts();renderAlerts();renderKpis();});

    // Los tres períodos son independientes. Antes se ejecutaban uno detrás de
    // otro: si 7 días tardaba/fallaba, 30 días y el historial nunca aparecían.
    // En paralelo, cada bloque se muestra apenas su consulta termina.
    const p7=analytics('7',force).then(d=>{
      if(token!==state.loadToken)return;state.data7=d;renderTrends();renderKpis();computeAlerts();renderAlerts();
    }).catch(e=>{
      if(token!==state.loadToken)return;
      state.analyticsErrors['7']=true;renderTrends();renderKpis();setNotice('No se pudieron cargar los indicadores de 7 días: '+e.message,'warn');
    });
    const p30=analytics('30',force).then(d=>{
      if(token!==state.loadToken)return;state.data30=d;renderTrends();renderContent();renderFunnel();
    }).catch(e=>{
      if(token!==state.loadToken)return;
      state.analyticsErrors['30']=true;$('funnel').textContent='Analytics de 30 días no disponible.';
      $('trendGrid').innerHTML='<div class="notice notice-warn" style="grid-column:1/-1">No se pudo cargar el análisis de 30 días: '+esc(e.message)+'</div>';
    });
    const pAll=analytics('todo',force).then(d=>{
      if(token!==state.loadToken)return;state.dataAll=d;renderPending();if(state.content)renderReview();
    }).catch(e=>{
      if(token!==state.loadToken)return;
      state.analyticsErrors['todo']=true;if(state.content)renderReview();
      $('pendingTable').innerHTML='<div class="notice notice-warn">No se pudo cargar el historial completo: '+esc(e.message)+'</div>';
    });

    await Promise.allSettled([p7,p30,pAll,contentP,repoP]);
    if(token!==state.loadToken)return;
    computeAlerts();renderAlerts();renderKpis();renderContent();
    const analyticsOk=[state.data7,state.data30,state.dataAll].filter(Boolean).length;
    if(analyticsOk===3&&!state.contentError)setNotice('Panel actualizado. Todos los períodos de Analytics están disponibles.','ok');
    else if(analyticsOk===3)setNotice('Analytics actualizado, pero el inventario no respondió.','warn');
    else if(analyticsOk)setNotice('El panel cargó parcialmente: '+analyticsOk+' de 3 períodos de Analytics respondieron. Puedes pulsar Actualizar para reintentar lo que falta.','warn');
    else setNotice('El contenido del Admin cargó, pero Analytics no respondió. Pulsa Actualizar para reintentar.','bad');
    $('freshness').textContent='Actualizado '+new Intl.DateTimeFormat('es-PE',{hour:'2-digit',minute:'2-digit'}).format(new Date());
    $('btnRefresh').disabled=false;
  }

  function initEvents(){
    if($('editorial')){
      const resetReview=()=>{reviewPage=0;renderReview();};
      $('editorialSection').addEventListener('change',resetReview);
      $('editorialFilter').addEventListener('change',resetReview);
      $('editorialClear').addEventListener('click',()=>{
        $('editorialSection').value='';
        $('editorialFilter').value='';
        $('editorialQuery').value='';
        resetReview();
        $('editorialQuery').focus();
      });
      $('editorialQuery').addEventListener('input',resetReview);
      $('editorialPrev').addEventListener('click',()=>{reviewPage--;renderReview();});
      $('editorialNext').addEventListener('click',()=>{reviewPage++;renderReview();});
    }
    $('adminKey').addEventListener('keydown',e=>{
      if(e.key==='Enter'&&!e.isComposing&&!$('btnConnect').disabled){e.preventDefault();connect();}
    });
    document.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&!state.locked&&!$('publisherModal').classList.contains('d-none'))closePublisherModal();
    });
    resetHistory=installHistory();
    $('lockScreen').addEventListener('cancel',e=>e.preventDefault());
    $('leaveSession').addEventListener('click',()=>{
      location.replace(location.pathname);
    });
    $('btnConnect').addEventListener('click',connect);
    $('btnRefresh').addEventListener('click',()=>{cacheClear();loadAll(true);});
    $('btnClearCache').addEventListener('click',()=>{cacheClear();setNotice('Caché del Admin vaciada. La próxima actualización consultará Analytics otra vez.','ok');});
    $('btnForget').addEventListener('click',()=>{if(confirm('¿Olvidar la URL y la clave de Analytics en este navegador?')){forgetCredentials();location.replace(location.pathname);}});
    $('btnLock').addEventListener('click',lock);$('btnUnlock').addEventListener('click',unlock);$('unlockKey').addEventListener('keydown',e=>{if(e.key==='Enter')unlock();});
    $('btnPublisherSettings').addEventListener('click',openPublisherModal);$('btnOpenPublisher').addEventListener('click',()=>openPublisher(''));$('btnClosePublisherModal').addEventListener('click',closePublisherModal);$('btnSavePublisher').addEventListener('click',savePublisher);$('btnRemovePublisher').addEventListener('click',()=>{$('publisherUrl').value='';savePublisher();});$('publisherModal').addEventListener('click',e=>{if(e.target===$('publisherModal'))closePublisherModal();});
    $('btnAuditResources').addEventListener('click',testResources);
    ['pointerdown','keydown','wheel','touchstart'].forEach(ev=>window.addEventListener(ev,resetAutolock,{passive:true}));
    window.addEventListener('pageshow',resetAutolock);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')resetAutolock();});
  }

  async function init(){
    initEvents();state.publisherUrl=readPublisherUrl();
    const c=readCredentials();state.api=c.api;state.key=c.key;state.remember=c.remember;
    $('apiUrl').value=c.api;$('adminKey').value='';$('rememberAccess').checked=c.remember;
    if(c.api&&c.key&&validApiUrl(c.api)){
      $('accessPanel').classList.remove('d-none');$('dashboard').classList.add('d-none');
      $('accessStatus').textContent='Comprobando';
      $('btnConnect').disabled=true;$('btnConnect').textContent='Comprobando acceso…';
      const version=++accessVersion;
      try{
        await probeAccess(c.api,c.key);
        if(version!==accessVersion)return;
        $('accessStatus').textContent='Conectado';
        $('accessPanel').classList.add('d-none');$('dashboard').classList.remove('d-none');
        markConnected();
        $('btnConnect').disabled=false;$('btnConnect').textContent='Entrar';
        loadAll(false).catch(e=>{setNotice('El acceso es correcto, pero Analytics no pudo terminar de cargar: '+e.message,'bad');$('btnRefresh').disabled=false;});
      }catch(e){
        if(version!==accessVersion)return;
        $('btnConnect').disabled=false;$('btnConnect').textContent='Entrar';
        state.key='';
        $('accessStatus').textContent='Sin conectar';
        $('accessPanel').classList.remove('d-none');$('dashboard').classList.add('d-none');
        setNotice(String(e&&e.message||'No se pudo conectar.'),'bad');
      }
    }else{
      $('accessPanel').classList.remove('d-none');$('dashboard').classList.add('d-none');
    }
    resetAutolock();
  }

  init();
})();
