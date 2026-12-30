/* Navegación real del aula, con una cuenta y contenidos ficticios. Nunca usa Supabase. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp'};
const server=http.createServer((req,res)=>{
 let f=path.join(root,decodeURIComponent(new URL(req.url,'http://localhost').pathname));
 if(fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,'index.html');
 if(!f.startsWith(root+path.sep)||!fs.existsSync(f)){res.writeHead(404);res.end();return}
 res.setHeader('Content-Type',types[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res);
});
const mockApi=`(()=>{
 const courses=[{id:'c',title:'Curso de prueba',subtitle:'Accesibilidad',published:true}];
 const modules=[{id:'m1',course_id:'c',title:'Fundamentos',position:1,published:true},{id:'m2',course_id:'c',title:'Práctica',position:2,published:true}];
 const lessons=[{id:'a',module_id:'m1',title:'Primera lección',position:1,published:true,main_url:'https://example.invalid/a.mp4'},{id:'b',module_id:'m1',title:'Segunda lección',position:2,published:true,main_url:'https://example.invalid/b.mp4'},{id:'c3',module_id:'m2',title:'Tercera lección',position:1,published:true}];
 let progress=[];window.mockProgressCalls=[];
 window.LspCourseAPI={load:async()=>({user:'test-student',admin:false,courseOnly:true,courses,modules,lessons,resources:[],enrollments:[],progress:progress.slice()}),ownProfile:async()=>({name:'Estudiante de prueba',email:'test@example.invalid',role:'student'}),progress:async(id,completed)=>{window.mockProgressCalls.push({id,completed});const row={lesson_id:id,completed};progress=progress.filter(x=>x.lesson_id!==id).concat(row);return row},asset:async()=>'',safeLink:()=>'',logout:async()=>{}};
 })();`;
const playerStub='window.LspPlayer={setIdentity(){},clear(){},load(){},pause(){},restart(){return true}};';
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch(process.env.LSPEDIA_TEST_CHROMIUM?{headless:true,executablePath:process.env.LSPEDIA_TEST_CHROMIUM,args:['--no-sandbox']}:{headless:true});
 try {
  for(const mobile of [false,true]){
   const context=await browser.newContext({serviceWorkers:'block',viewport:mobile?{width:390,height:844}:{width:1440,height:1000},isMobile:mobile,hasTouch:mobile});
   const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await context.route('**/*',route=>{
    const u=route.request().url();
    if(!u.startsWith(base))return route.abort();
    if(u.includes('/miembros/aula-v2-api.js'))return route.fulfill({body:mockApi,contentType:'text/javascript'});
    if(u.includes('/miembros/cursos-player-v4.js'))return route.fulfill({body:playerStub,contentType:'text/javascript'});
    return route.continue();
   });
   await page.goto(base+'/aula/cursos/',{waitUntil:'domcontentloaded'});
   await page.getByRole('button',{name:'Abrir curso →'}).click();
   await page.waitForFunction(()=>document.getElementById('lessonTitle').textContent==='Primera lección');
   assert.equal(await page.locator('#progressNum').textContent(),'0%');
   const toggle=page.locator('#courseContentsToggle');
   assert.equal(await toggle.isVisible(),mobile);
   if(mobile){
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    assert.equal(await page.locator('#courseContentsLabel').textContent(),'Ver contenido del curso');
    assert.equal(await page.locator('#courseContentsGlyph').textContent(),'+');
    assert.equal(await page.locator('#moduleList').isVisible(),false);
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    assert.equal(await page.locator('#courseContentsLabel').textContent(),'Ocultar temario');
    assert.equal(await page.locator('#courseContentsGlyph').textContent(),'−');
    assert.equal(await page.locator('#moduleList').isVisible(),true);
    await toggle.click();
    assert.equal(await page.locator('#moduleList').isVisible(),false);
    assert.equal(await page.locator('#progressNum').isVisible(),true);
   }
   assert.equal(await page.locator('#navAvatar').isVisible(),true);
   await page.locator('#profileNav').click();
   await page.locator('#avatarOptions').waitFor({state:'visible'});
   assert.equal(await page.locator('#avatarOptions button').count(),7);
   await page.locator('[data-avatar-choice=woman2]').click();
   assert.equal(await page.locator('#navAvatar').getAttribute('data-avatar'),'woman2');
   assert.equal(await page.locator('[data-avatar-choice=woman2]').getAttribute('aria-pressed'),'true');
   assert.equal(await page.evaluate(()=>localStorage.getItem('lsp-profile-avatar:test-student')),'woman2');
   await page.locator('#closeProfile').click();
   if(mobile){
    assert.equal(await page.locator('#inlineProgress').isVisible(),true);
    assert.match(await page.locator('#inlineProgress').innerText(),/Faltan 3 lecciones/);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),true,'sin desplazamiento horizontal');
   }
   assert.match(await page.locator('#nextStudyCard').innerText(),/Segunda lección/);
   await page.locator('#complete').click();
   await page.waitForFunction(()=>document.getElementById('progressNum').textContent==='33%');
   assert.match(await page.locator('#celebration').innerText(),/¡Lección completada!/);
   assert.equal(await page.locator('#undoComplete').isVisible(),true);
   assert.match(await page.locator('#repeatLesson').innerText(),/Volver al inicio sin perder tu avance/);
   assert.match(await page.locator('#undoComplete').innerText(),/Marcar como pendiente/);
   if(mobile)assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),true);
   await page.locator('#undoComplete').click();
   await page.waitForFunction(()=>document.getElementById('progressNum').textContent==='0%');
   assert.equal(await page.locator('#celebration').isVisible(),false);
   await page.locator('#complete').click();
   await page.waitForFunction(()=>document.getElementById('progressNum').textContent==='33%');
   await page.locator('#nextStudyCard button').click();
   await page.waitForFunction(()=>document.getElementById('lessonTitle').textContent==='Segunda lección');
   await page.locator('#complete').click();
   await page.waitForFunction(()=>document.getElementById('progressNum').textContent==='67%');
   assert.match(await page.locator('#celebration').innerText(),/Módulo completado/);
   assert.match(await page.locator('#nextStudyCard').innerText(),/En preparación/);
   assert.deepEqual(await page.evaluate(()=>window.mockProgressCalls),[{id:'a',completed:true},{id:'a',completed:false},{id:'a',completed:true},{id:'b',completed:true}]);
   if(mobile)await page.locator('#courseContentsToggle').click();
   assert.equal(await page.locator('.module-complete').first().isVisible(),true);
   assert.equal(await page.locator('.mod.done').count(),2);
   assert.deepEqual(errors,[]);
   await context.close();console.log('PASS: aula, completar/desmarcar, progreso y siguiente lección ('+(mobile?'móvil':'escritorio')+')');
  }
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exit(1)});
