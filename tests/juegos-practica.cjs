const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright');
const html = fs.readFileSync('index.html','utf8');
const section = html.match(/<section id="seccionQuiz"[\s\S]*?<\/section>/)[0].replace('mb-5 d-none','mb-5');
assert(!html.includes('caras-gestos.html'));
assert(fs.readFileSync('juegos/caras-gestos.html','utf8').includes('url=../?vista=herramientas-jugar'));
(async()=>{
 const browser = await chromium.launch();
 try {
  for(const width of [320,390,1366]){
   const page = await browser.newPage({viewport:{width,height:820},reducedMotion:'reduce'});
   page.setDefaultTimeout(5000);
   await page.route('**/*', r=>r.abort());
   await page.setContent('<main class="container">'+section+'</main>');
   for(const path of ['vendor/bootstrap/5.3.7/css/bootstrap.min.css','css/quiz.css']) await page.addStyleTag({path});
   await page.addScriptTag({path:'js/lazy-modules.js'});
   for(const [group,n] of Object.entries({senas:3,palabras:4,numeros:2,todos:8})){
    await page.locator('[data-grupo='+group+']').click();
    assert.equal(await page.locator('.menu-juego-col:visible').count(),n);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   }
   // Aislar una ronda determinista de dos preguntas sin cargar YouTube.
   const source = fs.readFileSync('js/quiz.js','utf8');
   await page.addScriptTag({content:source.replace('    function iniciar() {','    window.game={estado,enlazarEventos,iniciarPreguntas,iniciarModoMemoria,mostrarIntro}; function iniciar() {')});
   await page.evaluate(()=>{
    const g=window.game;
    g.enlazarEventos();
    g.estado.banco=['Casa','Auto','Libro','Gato'].map(palabra=>({palabra,nivel:'Medio',video:'',categoria:'Test',modoPregunta:'1'}));
    g.estado.ronda.preguntas=g.estado.banco.slice(0,2);
    g.iniciarPreguntas();
   });
   const answer = word=>page.locator('.quiz-opcion-btn',{hasText:word}).click();
   const next = page.locator('#btnSiguientePregunta');
   await answer('Libro');
   await page.waitForTimeout(1550);
   assert(await next.isVisible());
   assert(await page.locator('#quizBtnPlayPause').isEnabled());
   await next.click();
   await answer('Auto');
   await next.click();
   const filtro = page.locator('#quizSoloErrores');
   await filtro.click();
   assert.equal(await page.locator('.quiz-revision-item:visible').count(),1);
   assert.match(await page.locator('.quiz-revision-item.fail').innerText(),/Casa/);
   await filtro.click();
   assert.equal(await page.locator('.quiz-revision-item:visible').count(),2);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.locator('#btnQuizRepasar').click();
   assert.equal(await page.locator('#quizProgreso').innerText(),'Pregunta 1 de 1');
   await answer('Casa');
   await next.click();
   assert(await page.locator('#btnQuizRepasar').isHidden());
   assert.equal(await page.locator('#statPorcentaje').innerText(),'100%');
   await page.evaluate(()=>game.mostrarIntro());
   await page.locator('#quizSinTiempo').check();
   await page.evaluate(()=>game.iniciarPreguntas());
   assert(await page.locator('#quizBarraTiempo').isHidden());
   await answer('Casa');
   assert(await page.evaluate(()=>game.estado.temporizador.id===null && game.estado.avanceAutomatico.id===null));
   assert.equal(await page.locator('#quizBarraProgreso').getAttribute('aria-valuenow'),'100');
   assert.equal(await page.evaluate(()=>game.estado.ronda.puntaje),20);
   await next.click();
   await page.evaluate(()=>{
    game.estado.banco.push({...game.estado.banco[0],palabra:'CASA'});
    game.iniciarModoMemoria();
   });
   const cards = page.locator('button.quiz-memoria-carta');
   assert.equal(await cards.count(),8);
   await cards.first().press('Enter');
   assert(await cards.first().evaluate(el=>el.classList.contains('volteada')));
   await page.evaluate(()=>{
    const primera=game.estado.memoria.primeraSeleccion.carta;
    const otra=game.estado.memoria.cartas.find(x=>x.parejaId===primera.parejaId && x.id!==primera.id);
    document.querySelector('.quiz-memoria-carta[data-id="'+otra.id+'"]').click();
    window.QuizV2.salir();
    game.iniciarModoMemoria();
   });
   await page.waitForTimeout(850);
   assert.equal(await page.evaluate(()=>game.estado.memoria.aciertos),0);
   assert.equal(await page.locator('.quiz-memoria-carta.volteada').count(),0);
   // Preguntas con nombres largos y una respuesta de la API posterior a la salida.
   await page.evaluate(()=>{
    window.QuizV2.salir();
    window.asegurarApiYouTube=()=>{};
    game.estado.banco.pop(); // retirar el duplicado de Memoria para mantener cuatro opciones
    game.estado.banco.forEach((p,i)=>p.video='video'+i);
    game.estado.banco[0].palabra='Una expresión de varias palabras con <ejemplo>';
    game.estado.ronda.preguntas=[{...game.estado.banco[0],modoPregunta:'2'},{...game.estado.banco[1],modoPregunta:'3'}];
    game.iniciarPreguntas();
   });
   assert.match(await page.locator('.quiz-palabra-destacada').innerText(),/<ejemplo>/);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.locator('.quiz-video-opcion[data-video="video1"]').click();
   assert.equal(await page.locator('.quiz-video-opcion.correcta').getAttribute('data-video'),'video0');
   await next.click();
   assert(await page.locator('#btnQuizVerdadero').isVisible());
   assert.equal(await page.evaluate(()=>{
    let creados=0;
    window.QuizV2.salir();
    window.YT={Player:function(){creados++}};
    window.onYouTubeIframeAPIReady();
    return creados;
   }),0);
   console.log(width,'OK');
   await page.close();
  }
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
