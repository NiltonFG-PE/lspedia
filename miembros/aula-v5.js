(()=>{'use strict';
const $=id=>document.getElementById(id),api=window.LspCourseAPI,player=window.LspPlayer;
let data=null,course=null,module=null,lesson=null,view='catalog',tab='description',adminCourse=null,openModules=new Set(),generation=0,noticeTimer, editorSave=null;
const plans={grabado:'Curso grabado',asesorias:'Grabado + asesorías'};
function el(tag,txt='',cls=''){const n=document.createElement(tag);n.textContent=txt??'';if(cls)n.className=cls;return n}
function button(txt,fn,cls='outline'){const n=el('button',txt,cls);n.type='button';n.onclick=async()=>{n.disabled=true;try{await fn()}catch(e){notify(e.message)}finally{n.disabled=false}};return n}
function notify(msg){$('notice').textContent=msg;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('notice').textContent='',6000)}
const resumeKey=()=> 'lsp-last-lesson:'+data.user;
function resumeFor(c){const ls=allLessons(c.id);let id;try{id=localStorage.getItem(resumeKey()+':'+c.id)||localStorage.getItem(resumeKey())}catch{}return ls.find(x=>x.id===id&&!done(x.id)&&contentReady(x))||ls.find(x=>!done(x.id)&&contentReady(x))||ls.find(x=>x.id===id&&!done(x.id))||ls.find(x=>!done(x.id))||ls.find(x=>x.id===id)||ls[0]||null}
function resumeTarget(){if(!data)return null;let id;try{id=localStorage.getItem(resumeKey())}catch{}const available=data.courses.filter(c=>c.published||data.admin);const c=available.find(c=>allLessons(c.id).some(l=>l.id===id&&!done(l.id)&&contentReady(l)))||available.find(c=>allLessons(c.id).some(l=>!done(l.id)&&contentReady(l)))||available.find(c=>allLessons(c.id).some(l=>!done(l.id)))||available.find(c=>allLessons(c.id).length)||available[0];return c?{c,l:resumeFor(c)}:null}
const counts=(m,l)=>m+(m===1?' módulo':' módulos')+' · '+l+(l===1?' lección':' lecciones');
let focusMode=false,progressSaving=false,progressRevision=0;
function setFocusMode(value){focusMode=value;$('lessonView').classList.toggle('focus-mode',value);$('focusMode').setAttribute('aria-pressed',String(value));$('focusMode').textContent=value?'Mostrar módulos':'Ampliar ↗'}
$('focusMode').onclick=()=>setFocusMode(!focusMode);
function show(next){if(next!=='lesson'){generation++;player.clear();setFocusMode(false);clearCelebration()}view=next;for(const [id,v] of [['catalogView','catalog'],['lessonView','lesson'],['adminView','admin']])$(id).classList.toggle('hidden',v!==next);$('catalogNav').classList.toggle('active',next!=='admin');$('adminNav').classList.toggle('active',next==='admin');if(next==='admin'){$('catalogNav').removeAttribute('aria-current');$('adminNav').setAttribute('aria-current','page')}else{$('catalogNav').setAttribute('aria-current','page');$('adminNav').removeAttribute('aria-current')}}
const historyKey='lspediaAulaView';
function recordView(screen,cid=null,lid=null,replace=false){
  const prev=history.state?.[historyKey];
  if(!replace&&prev?.screen===screen&&prev?.courseId===cid&&prev?.lessonId===lid)return;
  const state={...(history.state||{}),[historyKey]:{screen,courseId:cid,lessonId:lid}};
  try{history[replace?'replaceState':'pushState'](state,'',location.href)}catch(_){}
}
function navigateCatalog(){if(!data)return;showCatalog();recordView('catalog');window.scrollTo(0,0)}
function navigateAdmin(){if(!data?.admin)return;show('admin');renderAdmin(adminCourse?.id);recordView('admin');window.scrollTo(0,0)}
async function restoreView(state){
  if(!data)return;
  if($('profileDialog').open)closeProfile();
  if($('resourceDialog').open)$('resourceDialog').close();
  if($('editor').open)$('editor').close();
  const target=state?.[historyKey];
  if(target?.screen==='lesson'&&data.courses.some(c=>c.id===target.courseId&&(c.published||data.admin))){
    if(view==='lesson'&&course?.id===target.courseId&&lesson?.id===target.lessonId)return;
    await openCourse(target.courseId,target.lessonId,false);
  }else if(target?.screen==='admin'&&data.admin){
    show('admin');renderAdmin(adminCourse?.id);
  }else{
    showCatalog();if(target?.screen!=='catalog')recordView('catalog',null,null,true)
  }
}
window.addEventListener('popstate',e=>restoreView(e.state).catch(err=>notify(err.message)));
function byPos(a,b){return a.position-b.position||String(a.title).localeCompare(String(b.title),'es')}
const modules=c=>data.modules.filter(m=>m.course_id===c&&(data.admin||m.published)).sort(byPos);
const lessons=m=>data.lessons.filter(l=>l.module_id===m&&(data.admin||l.published)).sort(byPos);
const allLessons=c=>modules(c).flatMap(m=>lessons(m.id));
const done=id=>data.progress.some(p=>p.lesson_id===id&&p.completed);
const hasVideo=l=>!!(l&&(l.main_url||l.main_path));
function contentReady(l){return !!l&&(hasVideo(l)||data.resources.some(r=>r.lesson_id===l.id&&r.published&&(r.kind==='text'?String(r.body||'').trim():r.url||r.storage_path)))}
function pendingCount(c){return allLessons(c).filter(l=>!contentReady(l)).length}

// Favoritos y buscador: datos de la sesión actual; no se indexan cursos sin acceso.
let catalogQuery='',courseQuery='',favoritesOnly=false;
const normalizeSearch=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const termsOf=value=>normalizeSearch(value).split(/\s+/).filter(Boolean);
function favoriteKey(){return data?'lsp-aula-favoritos-v1:'+encodeURIComponent(data.user):null}
function favorites(){const key=favoriteKey();if(!key)return new Set();try{const rows=JSON.parse(localStorage.getItem(key)||'[]');return new Set(Array.isArray(rows)?rows.filter(x=>typeof x==='string'):[])}catch{return new Set()}}
function lessonEntries(courseId=null){
 if(!data)return [];
 return data.courses.filter(c=>(c.published||data.admin)&&(!courseId||c.id===courseId)).flatMap(c=>
  modules(c.id).filter(m=>m.published||data.admin).flatMap(m=>lessons(m.id).filter(l=>l.published||data.admin).map(l=>({c,m,l}))));
}
function rankEntry(entry,query){
 const terms=termsOf(query);if(!terms.length)return 0;
 const title=normalizeSearch(entry.l.title),moduleName=normalizeSearch(entry.m.title),courseName=normalizeSearch(entry.c.title),q=terms.join(' ');
 const full=[title,moduleName,courseName].join(' ');if(!terms.every(t=>full.includes(t)))return -1;
 return title===q?100:title.startsWith(q)?80:title.includes(q)?60:terms.every(t=>title.includes(t))?50:moduleName.includes(q)?30:courseName.includes(q)?20:10;
}
function matchingEntries(entries,query){
 return entries.map((entry,index)=>({entry,index,rank:rankEntry(entry,query)})).filter(x=>x.rank>=0).sort((a,b)=>b.rank-a.rank||a.index-b.index).map(x=>x.entry)
}
function resultState(entry){
 if(data.admin&&(!entry.c.published||!entry.m.published||!entry.l.published))return ['Borrador','pending-state'];
 if(done(entry.l.id))return ['Completada','complete-state'];
 if(contentReady(entry.l))return ['Disponible','available-state'];
 return ['Contenido pendiente','pending-state']
}
function setFavoriteButton(b,entry,saved,large=false){
 const word=saved?'Quitar de favoritos':'Añadir a favoritos';
 b.type='button';b.classList.toggle('is-favorite',saved);b.setAttribute('aria-pressed',String(saved));b.setAttribute('aria-label',word+': '+entry.l.title);b.title=word;
 const icon=el('span',saved?'★':'☆','favorite-star');icon.setAttribute('aria-hidden','true');
 b.replaceChildren(icon);if(large)b.append(el('span',saved?'Guardado':'Guardar'))
}
function resultRow(entry,ids,compact=false){
 const status=resultState(entry),row=el('article','','search-result'+(compact?' compact-result':''));
 const open=button('',async()=>{const match=lessonEntries().find(x=>x.l.id===entry.l.id);if(!match){notify('Esta lección ya no está disponible.');refreshFinders();return}
  if(compact&&view==='lesson'&&course?.id===match.c.id){if(lesson?.id!==match.l.id){openModules.add(match.m.id);await loadLesson(match.m,match.l)}if(matchMedia('(max-width:920px)').matches)setContentsExpanded(false);focusLesson()}
  else{await openCourse(match.c.id,match.l.id);focusLesson()}
 },'result-open');
 open.dataset.finderKey='open-'+entry.l.id;
 const copy=el('div','','result-copy'),title=el('strong',entry.l.title),meta=el('small',(compact?'':entry.c.title+' · ')+entry.m.title,'result-path');
 copy.append(title,meta);const state=el('span',status[0],'result-status '+status[1]);state.setAttribute('aria-label',status[0]);copy.append(state);
 const arrow=el('span','→','result-arrow');arrow.setAttribute('aria-hidden','true');open.append(copy,arrow);
 const star=el('button','','result-favorite');star.dataset.finderKey='favorite-'+entry.l.id;setFavoriteButton(star,entry,ids.has(entry.l.id));
 star.onclick=()=>toggleFavorite(entry.l.id);
 row.append(open,star);return row
}
function restoreFinderFocus(root,key,fallback){
 if(!key)return;const target=Array.from(root.querySelectorAll('[data-finder-key]')).find(n=>n.dataset.finderKey===key);
 (target||fallback)?.focus({preventScroll:true})
}
function resultCount(n){return n===1?'1 lección':n+' lecciones'}
function renderCatalogSearch(){
 if(!data)return;
 const ids=favorites(),entries=lessonEntries(),saved=entries.filter(x=>ids.has(x.l.id)),active=termsOf(catalogQuery).length>0||favoritesOnly;
 $('catalogSearchClear').hidden=!catalogQuery;
 $('favoritesCount').textContent=String(saved.length);$('favoritesFilter').setAttribute('aria-pressed',String(favoritesOnly));$('favoritesFilter').classList.toggle('selected',favoritesOnly);$('favoritesFilterIcon').textContent=favoritesOnly?'★':'☆';
 $('catalog').hidden=active;$('continueCard').hidden=active||!$('continueCard').childElementCount;$('catalogSearchResults').hidden=!active;
 const root=$('catalogMatches'),focused=document.activeElement?.dataset?.finderKey;root.replaceChildren();
 if(!active)return;
 const matches=matchingEntries(favoritesOnly?saved:entries,catalogQuery);
 $('resultsTitle').textContent=favoritesOnly?'Mis favoritos':'Resultados de búsqueda';
 $('catalogResultCount').textContent=resultCount(matches.length);
 if(!matches.length){const box=el('div','','search-empty');box.append(el('strong',favoritesOnly&&!saved.length?'Aún no tienes favoritos':'No encontramos lecciones'),el('p',favoritesOnly&&!saved.length?'Abre una lección y pulsa Guardar para encontrarla aquí.':'Prueba otra palabra o busca por el nombre de un módulo.'));root.append(box)}
 else for(const entry of matches)root.append(resultRow(entry,ids));
 restoreFinderFocus(root,focused,favoritesOnly?$('favoritesFilter'):$('catalogSearch'));
}
function renderCourseSearch(){
 if(!data||!course||view!=='lesson')return;
 const active=termsOf(courseQuery).length>0;$('courseSearchClear').hidden=!courseQuery;
 $('moduleList').hidden=active;$('courseMatches').hidden=!active;const root=$('courseMatchList'),focused=document.activeElement?.dataset?.finderKey;root.replaceChildren();
 if(!active)return;
 const ids=favorites(),matches=matchingEntries(lessonEntries(course.id),courseQuery);
 $('courseResultCount').textContent=resultCount(matches.length)+' en este curso';
 if(!matches.length)root.append(el('p','No hay lecciones que coincidan.','search-empty-compact'));
 else for(const entry of matches)root.append(resultRow(entry,ids,true));
 restoreFinderFocus(root,focused,$('courseSearch'));
}
function renderLessonFavorite(selected){
 const b=$('lessonFavorite');const entry=selected&&lessonEntries(course?.id).find(x=>x.l.id===selected.id);b.hidden=!entry;
 if(entry)setFavoriteButton(b,entry,favorites().has(entry.l.id),true)
}
function refreshFinders(){
 if(!data)return;
 if(view==='catalog')renderCatalogSearch();
 else if(view==='lesson'&&course)renderCurriculum();
}
function toggleFavorite(id){
 const entry=lessonEntries().find(x=>x.l.id===id),key=favoriteKey();if(!entry||!key)return;
 const ids=favorites(),removing=ids.has(id);if(removing)ids.delete(id);else ids.add(id);
 try{localStorage.setItem(key,JSON.stringify([...ids]))}catch{notify('No se pudo guardar en este navegador.');return}
 refreshFinders();notify(removing?'Lección quitada de favoritos.':'Lección guardada en favoritos.')
}
function clearCatalogSearch(){catalogQuery='';$('catalogSearch').value='';renderCatalogSearch();$('catalogSearch').focus()}
function clearCourseSearch(){courseQuery='';$('courseSearch').value='';renderCourseSearch();$('courseSearch').focus()}
$('catalogSearch').addEventListener('input',e=>{catalogQuery=e.target.value;renderCatalogSearch()});
$('courseSearch').addEventListener('input',e=>{courseQuery=e.target.value;renderCourseSearch()});
$('catalogSearchClear').onclick=clearCatalogSearch;
$('courseSearchClear').onclick=clearCourseSearch;
$('catalogSearch').addEventListener('keydown',e=>{if(e.key==='Escape'&&catalogQuery){e.preventDefault();clearCatalogSearch()}});
$('courseSearch').addEventListener('keydown',e=>{if(e.key==='Escape'&&courseQuery){e.preventDefault();clearCourseSearch()}});
$('favoritesFilter').onclick=()=>{favoritesOnly=!favoritesOnly;renderCatalogSearch()};
$('lessonFavorite').onclick=()=>{if(lesson)toggleFavorite(lesson.id)};
window.addEventListener('storage',e=>{if(data&&(e.key===favoriteKey()||e.key===null))refreshFinders()});

function availabilityText(total,pending){const available=total-pending;return available+(available===1?' disponible':' disponibles')+' · '+pending+(pending===1?' pendiente':' pendientes')}
function clearCelebration(){const n=$('celebration');n.hidden=true;n.className='achievement';n.replaceChildren();$('achievementAnnouncement').textContent=''}
function celebrate(l,cid,mid,before){
 const p=progress(cid),ml=trackableLessons(cid).filter(x=>x.module_id===mid),moduleComplete=ml.length>0&&ml.every(x=>done(x.id)),courseComplete=p.total>0&&!p.remaining;
 const n=$('celebration'),kind=courseComplete?'course':moduleComplete?'module':'lesson';
 n.className='achievement achievement-'+kind;n.replaceChildren();
 const icon=el('span','✓','achievement-icon');icon.setAttribute('aria-hidden','true');
 const words=el('div','','achievement-copy'),title=courseComplete?'¡Felicitaciones! Terminaste el curso':moduleComplete?'¡Módulo completado!':'¡Lección completada!';
 const detail=courseComplete?'Ya completaste todas las lecciones. Puedes repasarlas cuando quieras.':moduleComplete?'Terminaste «'+(modules(cid).find(x=>x.id===mid)?.title||'este módulo')+'». Sigue a tu ritmo.':'Completaste «'+l.title+'». Tu progreso se guardó.';
 words.append(el('strong',title),el('p',detail));
 const stat=el('div','','achievement-progress'),amount=el('strong',p.percent+'%'),caption=el('span',p.count+' de '+p.total+' completadas · '+remainingText(p));
 const meter=el('div','','achievement-meter'),fill=el('span');meter.append(fill);
 fill.style.width=(before??p.percent)+'%';stat.append(amount,caption,meter);
 n.append(icon,words,stat);n.hidden=false;n.tabIndex=-1;
 $('achievementAnnouncement').textContent=title+' '+detail+' '+p.percent+' por ciento del curso. '+remainingText(p);
 n.focus({preventScroll:true});
 requestAnimationFrame(()=>{if(n.hidden)return;fill.style.width=p.percent+'%';const rect=n.getBoundingClientRect();if(rect.bottom>window.innerHeight-8)n.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})});
}
function animateLesson(){const n=$('lessonTitle');if(n.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches){n.getAnimations().forEach(a=>a.cancel());n.animate([{opacity:.5,transform:'translateY(4px)'},{opacity:1,transform:'translateY(0)'}],{duration:210,easing:'ease-out'})}}
function focusLesson(){const n=$('lessonTitle');n.focus({preventScroll:true});n.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}
function trackableLessons(c){return allLessons(c).filter(l=>l.published&&modules(c).find(m=>m.id===l.module_id)?.published)}
function summarizeProgress(ls){
 const count=ls.filter(l=>done(l.id)).length,total=ls.length,remaining=total-count;
 const waiting=ls.filter(l=>!done(l.id)&&!contentReady(l)).length;
 return {count,total,remaining,waiting,ready:remaining-waiting,percent:total?(remaining?Math.min(99,Math.round(count/total*100)):100):0}
}
function progress(c){return summarizeProgress(trackableLessons(c))}
function remainingText(p){return !p.total?'Todavía no hay lecciones publicadas':!p.remaining?'¡Curso completado!':p.remaining===1?'Falta 1 lección':'Faltan '+p.remaining+' lecciones'}
function nextStudyTarget(cid,currentId){
 const ls=trackableLessons(cid),i=ls.findIndex(l=>l.id===currentId);
 const ordered=i<0?ls:ls.slice(i+1).concat(ls.slice(0,i));
 return ordered.find(l=>!done(l.id)&&contentReady(l))||ordered.find(l=>!done(l.id))||null
}
function renderNextStudy(p){
 const box=$('nextStudyCard');box.replaceChildren();box.hidden=!lesson||!p.total;if(box.hidden)return;
 const target=nextStudyTarget(course.id,lesson.id),current=trackableLessons(course.id).find(l=>l.id===lesson.id);
 const icon=el('span',p.remaining?'→':'✓','study-next-icon');icon.setAttribute('aria-hidden','true');
 const copy=el('div','','study-next-copy');
 if(!p.remaining){copy.append(el('strong','¡Terminaste el curso!'),el('small','Puedes volver a cualquier lección para repasar.'));box.append(icon,copy);return}
 if(!target){copy.append(el('strong',current&&!done(current.id)?'Esta es tu última lección pendiente':'No hay otra lección disponible'),el('small',current&&!contentReady(current)?'El contenido todavía está en preparación.':'Completa la lección cuando estés listo.'));box.append(icon,copy);return}
 const ready=contentReady(target),m=modules(course.id).find(x=>x.id===target.module_id);
 copy.append(el('small',ready?'Siguiente por estudiar':'Próxima lección · En preparación','study-next-kicker'),el('strong',target.title),el('small',m?.title||''));
 const go=button(ready?'Ir a la lección →':'Ver lección →',async()=>{const fresh=trackableLessons(course.id).find(l=>l.id===target.id);if(!fresh)return;const freshModule=modules(course.id).find(x=>x.id===fresh.module_id);if(!freshModule)return;openModules.add(freshModule.id);await loadLesson(freshModule,fresh);focusLesson()},'study-next-button');
 box.append(icon,copy,go)
}
function materials(m,l){return data.resources.filter(r=>r.module_id===m&&(!r.lesson_id||r.lesson_id===l)).sort(byPos)}
function enrollment(c){return data.enrollments.find(e=>e.course_id===c&&e.user_id===data.user)}
const avatarChoices=['person','man1','man2','man3','woman1','woman2','woman3'];
function avatarKey(){return data?.user?'lsp-profile-avatar:'+data.user:null}
function selectedAvatar(){let value='person';try{const key=avatarKey();if(key)value=localStorage.getItem(key)||'person'}catch{}return avatarChoices.includes(value)?value:'person'}
function renderAvatar(){const value=selectedAvatar();$('navAvatar').dataset.avatar=value;$('profileAvatarPreview').dataset.avatar=value;for(const option of $('avatarOptions').querySelectorAll('button[data-avatar-choice]'))option.setAttribute('aria-pressed',String(option.dataset.avatarChoice===value))}
for(const option of $('avatarOptions').querySelectorAll('button[data-avatar-choice]'))option.onclick=()=>{const key=avatarKey(),value=option.dataset.avatarChoice;if(!key||!avatarChoices.includes(value))return;try{localStorage.setItem(key,value);renderAvatar();$('avatarStatus').textContent='Avatar actualizado.'}catch{$('avatarStatus').textContent='No se pudo guardar en este dispositivo.'}};
function accessNav(){ renderAvatar(); $('adminNav').hidden=!data?.admin; $('memberBackLink').hidden=!data||data.courseOnly; $('profileNav').hidden=!data; $('courseLogout').hidden=!!data; $('catalogTools').hidden=!data; }
async function reload(){data=await api.load();player.setIdentity(data.user);accessNav()}
function expiryLabel(e){const times=[e?.expires_at,data?.expiresAt].filter(Boolean).map(Date.parse).filter(Number.isFinite);return times.length?'Acceso hasta '+new Intl.DateTimeFormat('es-PE',{dateStyle:'medium',timeZone:'America/Lima'}).format(new Date(Math.min(...times)-1)):'Sin fecha de vencimiento'}
function showCatalog(){show('catalog');const list=$('catalog'),nextCard=$('continueCard');list.replaceChildren();nextCard.replaceChildren();nextCard.hidden=true;
 const courses=data?.courses||[];$('catalogCount').textContent=courses.length+(courses.length===1?' curso disponible':' cursos disponibles');
 if(!courses.length){const empty=el('section','','panel courseempty');empty.append(el('h2','Aún no tienes cursos autorizados'),el('p','Contacta al administrador de LSPedia si necesitas acceso.'));list.append(empty);renderCatalogSearch();return}
 for(const c of courses){const card=el('article','','coursecard'),cover=el('div','','cover'),body=el('div','','coursebody'),p=progress(c.id),bar=el('div','','progress'),fill=el('div'),e=enrollment(c.id),available=c.published||data.admin,target=resumeFor(c);
  const logo=el('img','','cover-logo');logo.src='/img/lspedia.png';logo.alt='';logo.setAttribute('aria-hidden','true');const titleInitials=(c.title||'Curso').trim().split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]).join('').toUpperCase();const artwork=el('div','','cover-artwork');artwork.append(el('div',/^IA(?:\s|$)/i.test(c.title)?'IA.':titleInitials+'.','cover-code'),el('p','Aprende a tu ritmo.','cover-label'));cover.append(logo,artwork);
  if(c.cover_path||c.cover_url){const image=el('img','','course-cover-img');image.alt=c.cover_alt||'';image.loading='lazy';api.asset(c.cover_url,c.cover_path).then(src=>{if(src&&card.isConnected){image.onload=()=>{if(card.isConnected){cover.prepend(image);cover.classList.add('has-cover')}};image.src=src}}).catch(()=>{});}
  body.append(el('h2',c.title));if(c.subtitle)body.append(el('p',c.subtitle,'course-subtitle'));const meta=el('div','','course-meta');meta.append(el('span',counts(modules(c.id).length,allLessons(c.id).length)));if(data.admin&&!c.published)meta.append(el('span','Borrador','coursepending'));if(e?.plan)meta.append(el('span',plans[e.plan]||'Curso'));else if(data.admin)meta.append(el('span','Administrador'));body.append(meta);if(available&&pendingCount(c.id)>0)body.append(el('p',availabilityText(allLessons(c.id).length,pendingCount(c.id)),'course-readiness'));
  if(!available){body.append(el('p','Tu acceso está autorizado. El curso estará disponible cuando se publique.'));const wait=el('button','Aún no disponible','outline');wait.disabled=true;body.append(wait)}else{
   const label=el('div','','progresslabel');label.append(el('span',p.count+' de '+p.total+' completadas · '+remainingText(p)),el('strong',p.percent+'%'));bar.setAttribute('role','progressbar');bar.setAttribute('aria-label','Progreso de '+c.title);bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax','100');bar.setAttribute('aria-valuenow',p.percent);fill.style.width=p.percent+'%';bar.append(fill);body.append(label,bar);
   const action=el('div','','course-action');if(e)action.append(el('small',expiryLabel(e),'courseexpiry'));else action.append(el('small','Vista de administrador','courseplan'));let started=p.count>0;try{started=started||!!localStorage.getItem(resumeKey()+':'+c.id)}catch{}action.append(button(p.total&&p.count===p.total?'Repasar curso →':started?'Continuar curso →':'Abrir curso →',()=>openCourse(c.id,target?.id),'primary'));body.append(action);
  }card.append(cover,body);list.append(card)
 }
 const t=resumeTarget();if(t?.l){const icon=el('span','▷','next-icon');icon.setAttribute('aria-hidden','true');const info=el('div','','next-info'),finished=allLessons(t.c.id).every(l=>done(l.id)),m=modules(t.c.id).find(m=>m.id===t.l.module_id);info.append(el('span',finished?'Repasar una lección':contentReady(t.l)?'Siguiente lección':'Próxima lección · Pendiente','eyebrow'),el('h3',t.l.title),el('small',(courses.length>1?t.c.title+' · ':'')+(m?'Módulo '+(modules(t.c.id).indexOf(m)+1):''),'muted'));nextCard.append(icon,info,button('Ir a la lección →',()=>openCourse(t.c.id,t.l.id),'outline'));nextCard.hidden=false}
 renderCatalogSearch();
}
async function signOut(){player.clear();player.setIdentity('');$('courseLogout').disabled=true;$('profileLogout').disabled=true;try{await api.logout()}finally{location.replace('/aula/')}}
$('courseLogout').onclick=$('profileLogout').onclick=signOut;
let profileGeneration=0;
function clearProfile(){profileGeneration++;$('avatarStatus').textContent='';$('profileContents').hidden=true;$('profileStatus').textContent='';$('profileResetStatus').textContent='';for(const id of ['profileName','profileEmail','profileRole','profileExpiry'])$(id).textContent=''}
function closeProfile(){if($('profileDialog').open)$('profileDialog').close();clearProfile()}
$('closeProfile').onclick=closeProfile;$('profileDialog').addEventListener('close',()=>{if(!$('profileDialog').open)clearProfile()});
$('profileNav').onclick=async()=>{if(!data)return;player.pause();clearProfile();const req=profileGeneration;$('profileStatus').textContent='Cargando tus datos…';$('profileDialog').showModal();try{const p=await api.ownProfile();if(req!==profileGeneration||!$('profileDialog').open||!data)return;$('profileName').textContent=p.name||'Sin nombre registrado';$('profileEmail').textContent=p.email||'Sin correo registrado';$('profileRole').textContent=p.role==='admin'?'Administrador':'Estudiante';$('profileExpiry').textContent=p.role==='admin'?'Sin vencimiento por cuenta':p.expiresAt?expiryLabel({expires_at:p.expiresAt}):'Sin vencimiento por cuenta';$('profileContents').hidden=false;renderAvatar();$('profileStatus').textContent='';$('profileReset').disabled=!p.email}catch(e){if(req===profileGeneration)$('profileStatus').textContent=e.message}};
$('profileReset').onclick=async()=>{if(!data||!$('profileDialog').open)return;const req=profileGeneration,b=$('profileReset');b.disabled=true;$('profileResetStatus').textContent='Enviando…';try{await api.sendPasswordReset();if(req===profileGeneration)$('profileResetStatus').textContent='Si el correo está registrado, recibirás un enlace. Revisa tu bandeja de entrada y Spam.'}catch(e){if(req===profileGeneration)$('profileResetStatus').textContent=e.message}finally{if(req===profileGeneration)b.disabled=false}};
async function openCourse(id,resumeId,record=true){if(course?.id!==id){courseQuery='';$('courseSearch').value=''}course=data.courses.find(c=>c.id===id);if(!course||(!data.admin&&!course.published)){showCatalog();return}show('lesson');setContentsExpanded(false);window.scrollTo(0,0);$('courseName').textContent=course.title;const ms=modules(id),ls=allLessons(id);openModules=new Set();if(!ms.length){module=null;lesson=null;renderCurriculum();await loadLesson(null,null,record);return}const l=ls.find(x=>x.id===resumeId)||ls.find(x=>!done(x.id))||ls[0]||null,m=l?ms.find(x=>x.id===l.module_id):ms[0];openModules.add(m.id);await loadLesson(m,l,record)}
const contentsToggle=$('courseContentsToggle');
function setContentsExpanded(expanded){contentsToggle.setAttribute('aria-expanded',String(expanded));$('courseContentsLabel').textContent=expanded?'Ocultar temario':'Ver contenido del curso';$('courseContentsGlyph').textContent=expanded?'−':'+';contentsToggle.closest('.sidebar').classList.toggle('expanded',expanded)}
contentsToggle.onclick=()=>setContentsExpanded(contentsToggle.getAttribute('aria-expanded')!=='true');
function renderCurriculum(revealActive=false,animateModule=null,justCompleted=null){
 const ms=modules(course.id),ls=allLessons(course.id),p=progress(course.id),waiting=pendingCount(course.id);
 $('counts').textContent=counts(ms.length,ls.length);$('progressCaption').textContent=p.count+' de '+p.total+' completadas';$('progressNum').textContent=p.percent+'%';$('progressRemaining').textContent=remainingText(p);$('progressTrack').setAttribute('aria-valuetext',p.percent+'% completado. '+remainingText(p));$('progressBar').style.width=p.percent+'%';$('progressTrack').setAttribute('aria-valuenow',p.percent);
 $('inlineProgress').hidden=!p.total;$('inlineProgressLabel').textContent=p.percent+'% completado';$('inlineProgressRemaining').textContent=remainingText(p);$('inlineProgressFill').style.width=p.percent+'%';$('inlineProgress').classList.toggle('all-complete',p.total>0&&!p.remaining);
 $('curriculumAvailable').textContent=waiting?availabilityText(ls.length,waiting)+' de contenido':'';$('curriculumAvailable').hidden=!waiting;
 const root=$('moduleList'),scroll=root.scrollTop,focused=document.activeElement?.dataset?.curriculumKey,ids=favorites(),suggested=nextStudyTarget(course.id,lesson?.id);root.replaceChildren();
 for(const [i,m] of ms.entries()){
  const ll=lessons(m.id),mp=summarizeProgress(ll.filter(l=>m.published&&l.published)),finished=mp.total>0&&!mp.remaining,expanded=openModules.has(m.id),b=el('div','','moduleblock'+(finished?' module-complete':'')+(m.id===module?.id?' module-current':''));
  const head=button('',()=>{if(openModules.has(m.id))openModules.delete(m.id);else openModules.add(m.id);renderCurriculum(false,openModules.has(m.id)?m.id:null)},'modulehead'+(m.id===module?.id?' active':'')+(finished?' module-finished':''));
  head.dataset.curriculumKey='m-'+m.id;const label=el('span',m.title+(data.admin&&!m.published?' · Borrador':''),'module-name');
  label.append(el('small',finished?'Módulo completado':mp.total?mp.count+' de '+mp.total+' completadas':'Sin lecciones publicadas'));
  const meter=el('span','','module-meter'),fill=el('span');fill.style.width=mp.percent+'%';meter.append(fill);meter.setAttribute('aria-hidden','true');if(mp.total)label.append(meter);
  const index=el('span',finished?'✓':String(i+1).padStart(2,'0'),'num');index.setAttribute('aria-hidden','true');
  const chevron=el('span','⌄','module-chevron');chevron.setAttribute('aria-hidden','true');head.append(index,label,chevron);head.setAttribute('aria-expanded',String(expanded));head.setAttribute('aria-controls','lessons-'+m.id);b.append(head);
  const children=el('div','','modulechildren'+(animateModule===m.id?' opening':''));children.id='lessons-'+m.id;children.hidden=!expanded;
  if(!ll.length)children.append(el('div','Sin lecciones publicadas','empty-message'));
  for(const l of ll){
   const active=l.id===lesson?.id,finishedLesson=done(l.id),ready=contentReady(l),isNext=suggested?.id===l.id&&ready;
   const x=button('',async()=>{if(l.id===lesson?.id){if(matchMedia('(max-width:920px)').matches)setContentsExpanded(false);focusLesson();return}await loadLesson(m,l);if(matchMedia('(max-width:920px)').matches)setContentsExpanded(false);focusLesson()},'mod'+(active?' active':'')+(finishedLesson?' done':'')+(!ready&&!finishedLesson?' pending':'')+(isNext?' study-next-row':'')+(justCompleted===l.id?' just-completed':''));
   x.dataset.curriculumKey='l-'+l.id;
   const name=el('span',l.title,'modtext'),status=data.admin&&(!m.published||!l.published)?'Borrador':finishedLesson?(active?'Completada · Estás aquí':'Completada'):!ready?'En preparación':active?'Estás aquí':isNext?'Siguiente por estudiar':'Por estudiar';
   const meta=[status,l.duration_minutes?l.duration_minutes+' min':''].filter(Boolean).join(' · ');if(meta)name.append(el('small',meta,'lesson-row-status'));
   const marker=el('span',finishedLesson?'✓':!ready?'·':active?'▶':isNext?'→':'○','num');marker.setAttribute('aria-hidden','true');
   x.append(marker,name);if(ids.has(l.id)){const star=el('span','★','syllabus-favorite');star.title='Favorito';star.setAttribute('aria-label','Favorito');x.append(star)}x.setAttribute('aria-current',active?'step':'false');children.append(x)
  }
  b.append(children);root.append(b)
 }
 root.scrollTop=scroll;
 if(revealActive){const active=root.querySelector('.mod.active');if(active&&root.clientHeight){const a=active.getBoundingClientRect(),r=root.getBoundingClientRect();if(a.bottom>r.bottom)root.scrollTop+=a.bottom-r.bottom+8;else if(a.top<r.top)root.scrollTop-=r.top-a.top+8}}
 if(focused){Array.from(root.querySelectorAll('[data-curriculum-key]')).find(n=>n.dataset.curriculumKey===focused)?.focus({preventScroll:true})}
 const ix=ls.findIndex(l=>l.id===lesson?.id),selected=lesson&&ls.find(l=>l.id===lesson.id),ready=contentReady(selected),completed=!!selected&&done(selected.id);
 $('prev').disabled=ix<=0;
 $('next').disabled=ix<0;$('next').textContent=ix>=0&&ix===ls.length-1?'Mis cursos →':'Siguiente →';$('next').classList.toggle('next-ready',completed);
 $('complete').disabled=!selected||completed||!ready||progressSaving||!selected.published;
 $('complete').textContent=progressSaving?'Guardando…':completed?'✓ Lección completada':!ready?'Contenido pendiente':'✓ Completar lección';$('complete').setAttribute('aria-pressed',String(completed));$('complete').setAttribute('aria-busy',String(progressSaving));
 $('repeatLesson').hidden=!ready;$('repeatLesson').disabled=progressSaving;$('repeatLessonLabel').textContent=hasVideo(selected)?'Repetir lección':'Repasar material';$('repeatLessonHint').textContent=hasVideo(selected)?'Volver al inicio sin perder tu avance':'Abrir el material de estudio';
 $('undoComplete').hidden=!completed;$('undoComplete').disabled=progressSaving;$('undoComplete').setAttribute('aria-label','Desmarcar lección completada');renderNextStudy(p);
 const state=$('lessonAvailability');state.hidden=!selected;state.textContent=completed?'Completada':ready?'Disponible':'Contenido pendiente';state.className='lesson-state '+(completed?'complete-state':ready?'available-state':'pending-state');renderLessonFavorite(selected);renderCourseSearch()
}
async function loadLesson(m,l,record=true){if(l)try{localStorage.setItem(resumeKey(),l.id);localStorage.setItem(resumeKey()+':'+course.id,l.id)}catch{}const req=++generation;clearCelebration();module=m;lesson=l;if(record)recordView('lesson',course.id,l?.id||null);tab='description';player.clear();$('moduleNumber').textContent=m?'Módulo '+(modules(course.id).findIndex(x=>x.id===m.id)+1)+' · '+m.title:'';$('lessonTitle').textContent=l?.title||m?.title||course.title;animateLesson();$('lessonDesc').textContent=l?'':'Contenido del módulo';const ls=allLessons(course.id);$('lessonIndex').textContent=l?'Lección '+(ls.findIndex(x=>x.id===l.id)+1)+' de '+ls.length:'';$('mediaTag').textContent='';renderCurriculum(true);renderDetails();$('emptyTitle').textContent=l?(contentReady(l)&&!hasVideo(l)?'Material de aprendizaje':'Grabación pendiente'):'Todavía no hay lecciones disponibles';$('emptyDescription').textContent=l?(contentReady(l)&&!hasVideo(l)?'Consulta la pestaña Materiales para repasar la lección.':'Esta lección todavía está en preparación.'):'Consulta los materiales del módulo, si están disponibles.';if(!l){setFocusMode(false);$('playerStatus').textContent='';return;}try{const [main,sign,vtt]=await Promise.all([api.asset(l.main_url,l.main_path),api.asset(l.sign_url,l.sign_path),api.asset(l.caption_url,l.caption_path)]);if(req!==generation||view!=='lesson')return;if(!main)setFocusMode(false);player.load({main,sign,vtt,offset:l.sign_offset,lessonId:l.id,source:l.main_path?'file:'+l.main_path:l.main_url?'url:'+l.main_url:''});if(!main&&contentReady(l))$('playerStatus').textContent=''}catch(e){if(req===generation){setFocusMode(false);notify(e.message)}}}
function renderDetails(){const r=$('lessonDetails');r.replaceChildren();$('descTab').classList.toggle('selected',tab==='description');$('materialsTab').classList.toggle('selected',tab==='materials');$('descTab').setAttribute('aria-selected',String(tab==='description'));$('materialsTab').setAttribute('aria-selected',String(tab==='materials'));r.setAttribute('aria-labelledby',tab==='description'?'descTab':'materialsTab');const resources=module?materials(module.id,lesson?.id):[];$('materialsTab').textContent='Materiales ('+resources.length+')';if(tab==='description'){r.append(el('h2',lesson?'Acerca de esta lección':'Objetivo del módulo'),el('p',lesson?.description||module?.description||'Aún no se ha añadido una descripción.','plain'));return}r.append(el('h2','Materiales de aprendizaje'));if(!resources.length)r.append(el('p','Todavía no hay materiales disponibles.','muted'));for(const x of resources){const b=button('',()=>openResource(x),'resource'),info=el('span','','resource-info');info.append(el('strong',x.title),el('small',({pdf:'Documento PDF',image:'Imagen',text:'Texto',link:'Enlace'})[x.kind]+(x.lesson_id?' · Lección':' · Módulo')));b.append(el('span',({pdf:'PDF',image:'IMG',text:'TXT',link:'URL'})[x.kind],'resource-icon'),info,el('span','Abrir'));r.append(b)}}
async function openResource(x){const body=$('resourceBody');body.replaceChildren();$('resourceTitle').textContent=x.title;if(x.kind==='text'){body.append(el('p',x.body,'plain'))}else{const url=await api.asset(x.url,x.storage_path);if(!url)throw Error('El material todavía no tiene archivo o enlace válido.');if(x.kind==='image'&&x.storage_path){const img=el('img','','resource-image');img.src=url;img.alt=x.body||x.title;body.append(img)}else if(x.kind==='image'&&/\.(png|jpe?g|webp|gif)(\?|$)/i.test(url)){const img=el('img','','resource-image');img.alt=x.body||x.title;img.src=url;body.append(img)}else if(x.body)body.append(el('p',x.body,'plain'));const a=el('a',x.kind==='pdf'?'Abrir PDF':x.kind==='image'?'Abrir imagen':'Abrir enlace','outline');a.href=url;a.target='_blank';a.rel='noopener noreferrer';body.append(a)}$('resourceDialog').showModal()}
$('closeResource').onclick=()=>$('resourceDialog').close();
$('descTab').onclick=()=>{tab='description';renderDetails()};$('materialsTab').onclick=()=>{tab='materials';renderDetails()};
async function step(delta){const ls=allLessons(course.id),i=ls.findIndex(l=>l.id===lesson?.id)+delta,l=ls[i];if(l){const m=modules(course.id).find(x=>x.id===l.module_id);openModules.add(m.id);await loadLesson(m,l);focusLesson()}else if(delta===1&&i===ls.length)navigateCatalog()}
$('prev').onclick=()=>step(-1);$('next').onclick=()=>step(1);
async function saveProgress(completed){
 if(!lesson||!data||progressSaving)return;const selected=allLessons(course.id).find(l=>l.id===lesson.id);
 if(!selected||completed&&(!contentReady(selected)||!selected.published)||completed===done(selected.id))return;
 const id=selected.id,cid=course.id,mid=selected.module_id,user=data.user,before=progress(cid).percent;progressSaving=true;progressRevision++;renderCurriculum();
 try{const saved=await api.progress(id,completed);if(data?.user!==user)return;data.progress=data.progress.filter(x=>x.lesson_id!==id).concat(saved);
  if(view==='lesson'&&lesson?.id===id){if(completed)celebrate(selected,cid,mid,before);else{clearCelebration();notify('Lección desmarcada. Tu avance se actualizó.');$('achievementAnnouncement').textContent='Lección desmarcada. '+remainingText(progress(cid));}}else notify('Tu progreso se guardó correctamente.');
 }catch(e){notify(e.message)}finally{progressSaving=false;progressRevision++;if(data&&view==='lesson'){renderCurriculum(false,null,completed&&done(id)?id:null);if(!completed&&lesson?.id===id&&!done(id))$('complete').focus({preventScroll:true})}else if(data&&view==='catalog')showCatalog()}
}
$('complete').onclick=()=>saveProgress(true);
$('undoComplete').onclick=()=>saveProgress(false);
$('repeatLesson').onclick=()=>{if(!lesson||!data)return;const selected=allLessons(course.id).find(l=>l.id===lesson.id);if(!contentReady(selected))return;if(hasVideo(selected)){if(!player.restart()){notify('Espera a que el video termine de cargarse.');return}const stage=$('player');stage.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});notify('Volviste al inicio. Tu progreso se conserva.')}else{tab='materials';renderDetails();$('materialsTab').focus({preventScroll:true});$('lessonDetails').scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}};

$('catalogNav').onclick=$('backCatalog').onclick=navigateCatalog;
$('homeBrand').onclick=e=>{if(data&&e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){e.preventDefault();navigateCatalog()}};
$('adminNav').onclick=navigateAdmin;
$('newCourse').onclick=()=>editCourse(null);
function renderAdmin(id){if(!data.admin)return;const list=$('adminCourses'),root=$('adminDetail');list.replaceChildren();root.replaceChildren();adminCourse=data.courses.find(x=>x.id===id)||data.courses[0]||null;for(const c of data.courses)list.append(button(c.title+(c.published?'':' · Borrador'),()=>renderAdmin(c.id),c.id===adminCourse?.id?'primary':'outline'));if(!adminCourse){root.append(el('p','Crea tu primer curso.'));return}const c=adminCourse;const head=el('div','','horizontal'),actions=el('div','','actions');actions.append(button('Editar curso',()=>editCourse(c)),button('Ver aula',()=>openCourse(c.id)));head.append(el('h2',c.title),actions);root.append(head,el('p',c.subtitle,'muted'));const mh=el('div','','horizontal section-gap');mh.append(el('h2','Módulos y materiales'),button('Añadir módulo',()=>editModule(null,c),'primary'));root.append(mh);for(const m of modules(c.id)){const sec=el('section','','editor-section'),top=el('div','','horizontal'),ms=el('div'),ma=el('div','','actions');ms.append(el('h3',m.position+'. '+m.title),el('small',m.published?'Publicado':'Borrador'));ma.append(button('Editar',()=>editModule(m,c)),button('+ Lección',()=>editLesson(null,m,c)),button('+ Material',()=>editResource(null,m,c)));top.append(ms,ma);sec.append(top,el('h4','Lecciones'));const ll=lessons(m.id);if(!ll.length)sec.append(el('p','No hay lecciones registradas.','muted'));for(const l of ll)sec.append(item(l.title,(l.published?'Publicada':'Borrador')+' · '+(l.main_path?'Archivo privado':l.main_url?'Enlace externo':'Sin archivo'),()=>editLesson(l,m,c)));sec.append(el('h4','Materiales del módulo'));const rr=data.resources.filter(x=>x.module_id===m.id).sort(byPos);if(!rr.length)sec.append(el('p','Puedes añadir PDF, imagen, texto o enlace.','muted'));for(const r of rr)sec.append(item(r.title,r.kind.toUpperCase()+' · '+(r.published?'Publicado':'Borrador')+(r.lesson_id?' · Lección':' · Módulo'),()=>editResource(r,m,c)));root.append(sec)}const eh=el('div','','horizontal section-gap');eh.append(el('h2','Inscripciones y planes'),button('Autorizar estudiante',()=>editEnrollment(null,c),'primary'));root.append(eh);const en=data.enrollments.filter(e=>e.course_id===c.id);if(!en.length)root.append(el('p','Todavía no hay inscripciones.','muted'));else{const container=el('div');root.append(container);api.users().then(users=>{if(adminCourse?.id!==c.id||view!=='admin')return;for(const e of en){const u=users.find(x=>x.user_id===e.user_id);container.append(item(u?.email||e.user_id,plans[e.plan]+' · '+(e.active?'Activo':'Suspendido')+(e.expires_at?' · vence '+e.expires_at.slice(0,10):''),()=>editEnrollment(e,c)))}}).catch(e=>container.append(el('p',e.message,'error')))}}
function item(title,sub,edit){const row=el('div','','itemline'),info=el('div','','resource-info');info.append(el('strong',title),el('small',sub));row.append(info,button('Editar',edit));return row}
function field(name,{type='text',value='',required=false,options=[],hint='',accept='',min,step}={}){const l=el('label',name,'wide'),input=el(type==='textarea'?'textarea':type==='select'?'select':'input');if(type==='select'){for(const [v,t] of options){const o=el('option',t);o.value=v;input.append(o)}}else if(type!=='textarea')input.type=type;input.required=required;if(type==='checkbox'){input.checked=!!value;l.className='checkfield wide';l.prepend(input)}else{if(type!=='file')input.value=value??'';if(type==='textarea')input.rows=4;if(accept)input.accept=accept;if(min!==undefined)input.min=min;if(step!==undefined)input.step=step;l.append(input)}if(hint)l.append(el('small',hint,'muted'));$('editorFields').append(l);return input}
const val=f=>f.value.trim(), num=f=>Number(f.value)||0;
function startEditor(title){$('editorFields').replaceChildren();$('editorTitle').textContent=title;$('editorError').textContent='';$('editor').showModal()}
function publish(v){return field('Publicar (visible para estudiantes autorizados)',{type:'checkbox',value:v})}
function titleField(v){return field('Título',{value:v,required:true})}
function desc(v){return field('Descripción',{type:'textarea',value:v})}
function order(v){return field('Orden',{type:'number',value:v,min:0,step:1,required:true})}
function link(f){const v=val(f);if(v&&!api.safeLink(v))throw Error('Usa un enlace HTTPS válido.');return v||null}
async function persisted(n,values,id,c){await api.save(n,values,id);await reload();renderAdmin(c||adminCourse?.id);notify('Cambios guardados.')}
function editCourse(c){startEditor(c?'Editar curso':'Nuevo curso');const t=titleField(c?.title),s=field('Subtítulo',{value:c?.subtitle}),d=desc(c?.description),a=assets('Imagen de portada',c?.cover_url,c?.cover_path,'image'),alt=field('Descripción de la portada (accesibilidad)',{value:c?.cover_alt}),p=publish(c?.published);editorSave=async()=>{const id=c?.id||crypto.randomUUID(),img=await getAsset(a,id);await persisted('s',{...(c?{}:{id}),title:val(t),subtitle:val(s),description:val(d),cover_url:img.url,cover_path:img.path,cover_alt:val(alt),published:p.checked},c?.id,id)}}
function editModule(m,c){startEditor(m?'Editar módulo':'Añadir módulo');const t=titleField(m?.title),d=desc(m?.description),o=order(m?.position??modules(c.id).length+1),p=publish(m?.published);editorSave=async()=>persisted('_modules',{course_id:c.id,title:val(t),description:val(d),position:num(o),published:p.checked},m?.id,c.id)}
function assets(title,url,path,kind){const isSign=title==='Interpretación LSP',isMain=title==='Video principal';const u=field(title+' — enlace HTTPS',{type:'url',value:url,hint:isMain?'YouTube no listado o MP4/WebM directo.':isSign?'WebM/MP4 directo; YouTube y Drive no son archivos directos.':'Usa un enlace directo compatible.'}),f=field(title+' — subir archivo (hasta 25 MB)',{type:'file',accept:kind==='video'?'video/*':kind==='vtt'?'.vtt':kind==='image'?'image/jpeg,image/png,image/webp,image/gif':'',hint:path?'Hay un archivo privado guardado. Selecciona otro para reemplazarlo.':''}),clear=path?field('Quitar archivo privado actual de '+title,{type:'checkbox'}):null;const result={u,f,path,clear,kind,converted:null};if(isSign){const box=el('div','','convertbox wide'),status=el('small','Convierte localmente a WebM sin gastos. Mantén esta pestaña abierta.','muted'),quality=el('select');for(const [n,t] of [[480,'480p · mejor detalle'],[360,'360p · más ligero']]){const o=el('option',t);o.value=n;quality.append(o)}let controller;const convert=button('Convertir a WebM',async()=>{if(!f.files[0])throw Error('Selecciona primero el video del intérprete.');controller=new AbortController();$('saveEditor').disabled=true;cancel.hidden=false;try{const file=await window.LspConvertInterpreter(f.files[0],{height:+quality.value,signal:controller.signal,onProgress:n=>status.textContent='Convirtiendo: '+n+'%'});result.converted=file;status.textContent='WebM listo: '+(file.size/1e6).toFixed(1)+' MB'+(file.size>25000000?' · supera 25 MB':'');const dl=el('a','Descargar WebM');dl.href=URL.createObjectURL(file);dl.download=file.name;box.querySelector('a')?.remove();box.append(dl);}finally{cancel.hidden=true;$('saveEditor').disabled=false}},'outline'),cancel=button('Cancelar conversión',()=>controller?.abort());cancel.hidden=true;f.onchange=()=>{result.converted=null;box.querySelector('a')?.remove();status.textContent='Archivo seleccionado. Puedes convertirlo a WebM.'};box.append(quality,convert,cancel,status);$('editorFields').append(box)}return result}
async function getAsset(a,c){if(a.converted||a.f.files[0])return {url:null,path:await api.upload(c,a.converted||a.f.files[0],a.kind)};const url=link(a.u);return {url,path:url||a.clear?.checked?null:a.path||null}}
function editLesson(l,m,c){startEditor(l?'Editar lección':'Añadir lección');const t=titleField(l?.title),d=desc(l?.description),o=order(l?.position??lessons(m.id).length+1),dur=field('Duración (minutos)',{type:'number',min:0,value:l?.duration_minutes}),a=assets('Video principal',l?.main_url,l?.main_path,'video'),b=assets('Interpretación LSP',l?.sign_url,l?.sign_path,'video'),v=assets('Subtítulos VTT',l?.caption_url,l?.caption_path,'vtt'),off=field('Desfase LSP (segundos)',{type:'number',step:.1,value:l?.sign_offset??0}),p=publish(l?.published);editorSave=async()=>{const aa=await getAsset(a,c.id),bb=await getAsset(b,c.id),vv=await getAsset(v,c.id);await persisted('_lessons',{module_id:m.id,title:val(t),description:val(d),position:num(o),duration_minutes:dur.value?num(dur):null,published:p.checked,main_url:aa.url,main_path:aa.path,sign_url:bb.url,sign_path:bb.path,caption_url:vv.url,caption_path:vv.path,sign_offset:num(off)},l?.id,c.id)}}
function editResource(r,m,c){startEditor(r?'Editar material':'Añadir material');const t=titleField(r?.title),type=field('Tipo de material',{type:'select',value:r?.kind||'text',options:[['text','Texto'],['pdf','PDF'],['image','Imagen'],['link','Enlace']]}),l=field('Vincular a',{type:'select',value:r?.lesson_id||'',options:[['','Módulo completo'],...lessons(m.id).map(x=>[x.id,x.title])]}),b=field('Texto o descripción del material',{type:'textarea',value:r?.body,hint:'Para una imagen escribe una descripción accesible.'}),u=field('Enlace HTTPS, por ejemplo de Google Drive',{type:'url',value:r?.url,hint:'Los enlaces externos dependen de los permisos del servicio.'}),f=field('Subir PDF o imagen desde tu dispositivo (hasta 25 MB)',{type:'file',accept:'application/pdf,image/jpeg,image/png,image/webp,image/gif',hint:r?.storage_path?'Hay un archivo privado guardado. Selecciona otro para reemplazarlo.':''}),o=order(r?.position??data.resources.filter(x=>x.module_id===m.id).length+1),p=publish(r?.published);function visibility(){u.parentElement.hidden=type.value==='text';f.parentElement.hidden=!['pdf','image'].includes(type.value)}type.onchange=visibility;visibility();editorSave=async()=>{const k=type.value;let url=k==='text'?null:link(u),path=k===r?.kind&&!url?r?.storage_path||null:null;if(k==='text'&&!val(b))throw Error('Escribe el contenido del material.');if(['pdf','image'].includes(k)&&f.files[0]){path=await api.upload(c.id,f.files[0],k);url=null}if(k!=='text'&&!url&&!path)throw Error('Selecciona un archivo o añade un enlace.');await persisted('_resources',{module_id:m.id,lesson_id:l.value||null,title:val(t),kind:k,body:val(b),url,storage_path:path,position:num(o),published:p.checked},r?.id,c.id)}}
async function editEnrollment(e,c){const users=await api.users();startEditor(e?'Editar inscripción':'Autorizar estudiante');const choices=users.filter(u=>u.role!=='admin'&&u.status==='active'||u.user_id===e?.user_id).map(u=>[u.user_id,(u.email||u.user_id)+' · '+u.status]);const u=field('Estudiante',{type:'select',required:true,value:e?.user_id,options:[['','Selecciona una cuenta activa'],...choices]}),p=field('Modalidad',{type:'select',value:e?.plan||'grabado',options:Object.entries(plans)}),a=field('Acceso habilitado',{type:'checkbox',value:e?.active??true}),expiry=field('Vencimiento opcional (hora local)',{type:'datetime-local',value:e?.expires_at?localDate(e.expires_at):''});u.disabled=!!e;editorSave=async()=>{if(!u.value)throw Error('Selecciona una cuenta.');await api.upsert('_enrollments',{course_id:c.id,user_id:u.value,plan:p.value,active:a.checked,expires_at:expiry.value?new Date(expiry.value).toISOString():null},'course_id,user_id');await reload();renderAdmin(c.id);notify('Inscripción guardada.')}}
function localDate(x){const d=new Date(x);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}
$('closeEditor').onclick=$('cancelEditor').onclick=()=>{if(!$('saveEditor').disabled)$('editor').close()};
$('editorForm').onsubmit=async e=>{e.preventDefault();$('saveEditor').disabled=true;$('editorError').textContent='';try{await editorSave();$('editor').close()}catch(err){$('editorError').textContent=err.message}finally{$('saveEditor').disabled=false}};
let interval,checking=false;
function locked(err){closeProfile();$('continueCard').hidden=true;$('catalogCount').textContent='';clearInterval(interval);player.clear();player.setIdentity('');generation++;data=null;catalogQuery='';courseQuery='';favoritesOnly=false;$('catalogSearch').value='';$('courseSearch').value='';$('catalogSearchResults').hidden=true;$('catalogMatches').replaceChildren();$('courseMatchList').replaceChildren();$('catalog').hidden=false;$('lessonFavorite').hidden=true;show('catalog');accessNav();$('courseLogout').hidden=false;$('catalog').replaceChildren(el('div',err.message,'panel'),button('Volver a LSPedia Academy',()=>location.href='/aula/','primary'));if($('editor').open)$('editor').close();if($('resourceDialog').open)$('resourceDialog').close()}
async function checkAccess(){if(checking||!data)return;checking=true;const revision=progressRevision;try{const next=await api.load();if(!data)return;if(next.user!==data.user){locked(Error('Tu sesión cambió. Vuelve a ingresar.'));return}const inaccessible=course&&!next.courses.some(c=>c.id===course.id&&(next.admin||c.published));const hiddenLesson=lesson&&!next.lessons.some(l=>l.id===lesson.id);const wasAdmin=data.admin;if(progressSaving||revision!==progressRevision)next.progress=data.progress;data=next;accessNav();if($('profileDialog').open&&wasAdmin!==data.admin)closeProfile();if(view==='lesson'&&(inaccessible||hiddenLesson)){if($('resourceDialog').open)$('resourceDialog').close();showCatalog();recordView('catalog',null,null,true);notify('Tu acceso al contenido cambió.')}else if(view==='admin'&&wasAdmin&&!data.admin){if($('editor').open)$('editor').close();showCatalog();recordView('catalog',null,null,true)}else if(view==='catalog')showCatalog();else if(view==='lesson')renderCurriculum()}catch(e){locked(e)}finally{checking=false}}
async function init(){try{await reload();if(history.state?.[historyKey])await restoreView(history.state);else{showCatalog();recordView('catalog',null,null,true)}interval=setInterval(()=>{if(!document.hidden)checkAccess()},30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkAccess()});window.addEventListener('focus',checkAccess)}catch(e){locked(e)}}
init();
})();


