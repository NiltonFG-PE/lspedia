/* npm run test:adivina-browser — real images, isolated new game, no external services. */
const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), http=require('node:http');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const C=require('../js/adivina-core.js');
const sources=[['vocabulario','vocabulario'],['adivina-extras','extra'],['adivina-palabras','palabras']];
const bank=sources.flatMap(([file,source])=>C.cards(JSON.parse(fs.readFileSync(path.join(root,'data',file+'.json'),'utf8')),source));
const fallbackBank=bank.filter(card=>card.source!=='vocabulario');
const count=(deck,category='',pool=bank)=>C.select(pool,deck,category).length;
const countText=number=>number+' tarjetas';
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png'};
const server=http.createServer((req,res)=>{const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return;}res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${server.address().port}`;
 const browser=await chromium.launch({headless:true,...(process.env.LSPEDIA_TEST_CHROMIUM?{executablePath:process.env.LSPEDIA_TEST_CHROMIUM}:{}),args:['--no-sandbox']});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/juegos/adivina-que-soy.html');
  await page.waitForFunction(()=>!document.getElementById('start').disabled);
  assert.ok(count('todos')>0);assert.equal(await page.locator('#total').innerText(),countText(count('todos')));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  // The manual rounds shouldn't depend on device motion or pending sensor timers.
  if(await page.locator('#motion').getAttribute('aria-checked')==='true')await page.locator('#motion').click();
  await page.locator('[data-orientation="portrait"]').click();
  await page.locator('[data-deck="vocabulario"]').click();await page.selectOption('#category','Colores');
  assert.ok(count('vocabulario','Colores')>=3);assert.equal(await page.locator('#total').innerText(),countText(count('vocabulario','Colores')));
  await page.locator('#start').click();await page.locator('#begin').waitFor({state:'visible'});
  await page.clock.install();await page.locator('#begin').click();await page.clock.runFor(3100);
  assert.equal(await page.locator('#card-category').innerText(),'Colores');
  assert.ok(await page.locator('#card-image').evaluate(i=>i.complete&&i.naturalWidth>0));
  const firstColor=await page.locator('#card').evaluate(e=>getComputedStyle(e).backgroundImage);
  assert.ok(await page.locator('#card-word').evaluate(e=>parseFloat(getComputedStyle(e).fontSize)>=32 && e.scrollWidth<=e.clientWidth+1),'Color con texto grande y sin recorte en 390px');
  await page.locator('#correct').click();await page.clock.runFor(900);assert.notEqual(await page.locator('#card').evaluate(e=>getComputedStyle(e).backgroundImage),firstColor);assert.equal(await page.locator('#score').innerText(),'✓ 1');
  await page.locator('#pass').click();await page.clock.runFor(900);
  await page.locator('#pause').click();const time=await page.locator('#time').innerText();await page.clock.runFor(15000);assert.equal(await page.locator('#time').innerText(),time);
  await page.locator('#resume').click();await page.clock.runFor(61000);await page.locator('#results').waitFor({state:'visible'});
  assert.equal(await page.locator('#final-correct').innerText(),'1');assert.equal(await page.locator('#final-pass').innerText(),'1');
  console.log('PASS: mobile vocabulary category, real images, correct/pass, pause freezes timer, timeout results');
  await page.locator('#menu').click();await page.waitForFunction(()=>history.state?.adivinaScreen!=='turn');
  await page.locator('[data-orientation="landscape"]').click();
  assert.equal(await page.locator('[data-orientation="landscape"]').getAttribute('aria-pressed'),'true');
  await page.locator('[data-deck="Profesiones"]').click();
  const professions=Math.min(30,count('Profesiones'));
  assert.ok(professions>=3);assert.equal(await page.locator('#total').innerText(),countText(count('Profesiones')));
  await page.locator('[data-seconds="0"]').click();await page.locator('#start').click();await page.locator('#begin').click();await page.clock.runFor(3100);
  await page.setViewportSize({width:844,height:390});
  for(let i=0;i<professions;i++){
   const image=page.locator('#card-image'),emoji=page.locator('#card-emoji');
   if(await image.isVisible())assert.ok(await image.evaluate(i=>i.complete&&i.naturalWidth>0));
   else {assert.equal(await emoji.isVisible(),true);assert.ok((await emoji.innerText()).trim());}
   assert.equal(await page.locator('#card-category').innerText(),'Profesiones');
   await page.locator('#correct').click();await page.clock.runFor(900);
  }
  assert.equal(await page.locator('#final-correct').innerText(),String(professions));assert.match(await page.locator('#end-reason').innerText(),/todas/);
  assert.equal(new Set(await page.locator('.review-word').allTextContents()).size,professions);
  console.log('PASS: explicit landscape mode, unlimited round, unique profession cards (images or emojis), deck exhaustion');
  await page.locator('#menu').click();await page.waitForFunction(()=>history.state?.adivinaScreen!=='turn');await page.locator('#motion').click();await page.clock.runFor(4100);assert.match(await page.locator('#sensor-status').innerText(),/No llegan datos/);
  // Send orientation readings as a real device would; verify gate through the UI.
  await page.locator('#motion').click();
  async function sensor(beta,gamma=0){await page.evaluate(({beta,gamma})=>{const e=new Event('deviceorientation');Object.defineProperties(e,{beta:{value:beta},gamma:{value:gamma}});window.dispatchEvent(e);},{beta,gamma});}
  const samples=async(beta,gamma=0,n=6,step=100)=>{for(let i=0;i<n;i++){await sensor(beta,gamma);await page.clock.runFor(step);}};
  await sensor(90);await page.locator('#start').click();await page.locator('#begin').click();await page.clock.runFor(3100);
  // Neutral samples arm the gate; sustained tilt counts once, even when held.
  await samples(90);await samples(140,0,5);assert.equal(await page.locator('#score').innerText(),'✓ 1');
  // Return to center while feedback is visible; the next sustained tilt counts.
  await samples(90,0,8);await samples(140,0,5);assert.equal(await page.locator('#score').innerText(),'✓ 2');
  await samples(140,0,12);assert.equal(await page.locator('#score').innerText(),'✓ 2');
  // Re-arm in the other orientation and tilt the opposite direction.
  await samples(0,90,8);await samples(0,40,6);await page.clock.runFor(900);
  await page.locator('#pause').click();await page.locator('#finish').click();assert.equal(await page.locator('#final-pass').innerText(),'1');
  console.log('PASS: missing sensor fallback, simulated down/up, duplicate tilt rejected, both orientations');
  await page.goBack();await page.locator('#home').waitFor({state:'visible'});
  assert.equal(await page.locator('#results').isVisible(),false);
  await page.locator('#start').click();await page.locator('#begin').click();await page.goBack();
  await page.locator('#home').waitFor({state:'visible'});await page.clock.runFor(5000);
  assert.equal(await page.locator('#countdown').isVisible(),false);assert.equal(await page.locator('#play').isVisible(),false);
  await page.locator('#start').click();await page.locator('#begin').click();await page.clock.runFor(3100);await page.locator('#pause').click();
  await page.goBack();await page.locator('#home').waitFor({state:'visible'});assert.equal(await page.locator('#pause-dialog').isVisible(),false);
  await page.goForward();assert.equal(await page.locator('#play').isVisible(),false);
  console.log('PASS: card colors, larger word, quick neutral during feedback, Back to menu cancels countdown/paused round, Forward cannot revive timer');
  await context.close();
  const failed=await browser.newContext({viewport:{width:360,height:740}}),p=await failed.newPage();
  await p.route('**/data/vocabulario.json',r=>r.abort());
  await p.goto(base+'/juegos/adivina-que-soy.html');await p.waitForFunction(()=>!document.getElementById('start').disabled);assert.match(await p.locator('#notice').innerText(),/No se pudo cargar Vocabulario/);assert.equal(await p.locator('#total').innerText(),countText(count('todos','',fallbackBank)));
  // Cuando no hay imágenes disponibles, un mazo solo de imágenes debe
  // fallar de forma recuperable; el banco nuevo también admite emojis.
  const imageDeck=C.select(fallbackBank,'Personajes');
  assert.ok(imageDeck.length>0&&imageDeck.every(card=>card.image));
  await p.locator('[data-deck="Personajes"]').click();
  await p.route('**/img/**',r=>r.abort());
  await p.locator('#start').click();await p.waitForFunction(()=>document.getElementById('notice').textContent.includes('No pudimos cargar'));assert.equal(await p.locator('#play').isVisible(),false);
  await p.unroute('**/img/**');
  await p.locator('#start').click();await p.locator('#begin').waitFor({state:'visible'});
  console.log('PASS: vocabulary network failure, no blank image round, image retry recovers');
  await p.goBack();await p.locator('#home').waitFor({state:'visible'});
  await p.locator('[data-deck="Acciones"]').click();
  await p.route('**/img/**',r=>r.abort());
  await p.locator('#start').click();await p.locator('#begin').waitFor({state:'visible'});
  await p.clock.install();await p.locator('#begin').click();await p.clock.runFor(3100);
  assert.equal(await p.locator('#card-image').isVisible(),false);
  assert.equal(await p.locator('#card-emoji').isVisible(),true);
  assert.ok((await p.locator('#card-emoji').innerText()).trim());
  console.log('PASS: emoji-only cards work even when images and vocabulary are unavailable');
  await failed.close();
  const loadingContext=await browser.newContext(), q=await loadingContext.newPage();
  await q.goto(base+'/juegos/adivina-que-soy.html');await q.waitForFunction(()=>!document.getElementById('start').disabled);
  await q.locator('[data-deck="vocabulario"]').click();
  let unblock;const blocked=new Promise(r=>unblock=r);
  await q.route('**/img/vocabulario/**',async r=>{await blocked;await r.continue();});
  await q.locator('#start').click();await q.goBack();await q.locator('#home').waitFor({state:'visible'});unblock();
  await q.waitForTimeout(300);assert.equal(await q.locator('#ready').isVisible(),false);
  await loadingContext.close();assert.deepEqual(errors,[]);
  console.log('PASS: Back cancels pending preparation; late images never reopen game');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
