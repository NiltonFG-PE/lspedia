(()=>{'use strict';const $=id=>document.getElementById(id);let current={},ccOn=false,cues=[],vttGeneration=0,hasMedia=false,signMedia=false,canvasFailed=false,scrubbing=false,frameId=0;const defaults=()=>({show:true,size:28,key:true,x:.72,y:.60,signLeft:false});
const state={prefs:defaults()};
let account='',tracking=null;
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
function readLocal(key){try{return JSON.parse(localStorage.getItem(key)||'null')}catch{return null}}
function putLocal(key,value){try{if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,JSON.stringify(value));return true}catch{return false}}
function prefKey(){return 'lsp-aula-lsp-v1:'+encodeURIComponent(account)}
function cleanPrefs(v){const d=defaults();if(!v||typeof v!=='object')return d;for(const k of ['show','key','signLeft'])if(typeof v[k]==='boolean')d[k]=v[k];for(const [k,min,max] of [['size',18,55],['x',0,1],['y',0,1]])if(typeof v[k]==='number'&&Number.isFinite(v[k]))d[k]=clamp(v[k],min,max);return d}
function save(){if(account)putLocal(prefKey(),state.prefs)}
function setIdentity(id){
 const next=typeof id==='string'?id:'';
 if(next===account)return;
 if(account||hasMedia)loadMedia({});
 account=next;state.prefs=account?cleanPrefs(readLocal(prefKey())):defaults();
 applyPrefs()
}
function sourceSignature(source){let h=2166136261;for(let i=0;i<source.length;i++){h^=source.charCodeAt(i);h=Math.imul(h,16777619)}return (h>>>0).toString(36)}
function trackKey(id){return 'lsp-aula-video-v1:'+encodeURIComponent(account)+':'+encodeURIComponent(id)}
function savedTime(lessonId,source,start=0){
 if(!account||!lessonId||!source)return 0;
 const r=readLocal(trackKey(lessonId));
 return r?.source===sourceSignature(source)&&Number.isFinite(r.seconds)&&r.seconds>=start+2&&r.seconds<=86400?Math.floor(r.seconds):0
}
function beginTracking(m,start){
 tracking=null;
 if(!account||!m.lessonId||!m.source)return 0;
 const resume=savedTime(m.lessonId,m.source,start);
 tracking={key:trackKey(m.lessonId),source:sourceSignature(m.source),start,resume,engaged:false,last:resume||0,writtenAt:0,expected:null,expectedFrom:null,seekStarted:0};
 return resume
}
function hideResume(){ $('resumeVideo').hidden=true;$('resumeVideoButton').disabled=true }
function showResume(t){if(!t){hideResume();return}$('resumeVideoButton').textContent='Continuar desde '+fmt(t)+' →';$('resumeVideoButton').disabled=true;$('resumeVideo').hidden=false}
function resetPosition(){if(tracking){putLocal(tracking.key,null);tracking.resume=0;tracking.last=0;tracking.writtenAt=0;tracking.engaged=false;tracking.expected=null}hideResume()}
function capturePosition(force=false){
 const t=tracking;
 if(!t?.engaged||!hasMedia||(!force&&Date.now()-t.writtenAt<4000))return;
 try{
  if(ytMode?(!ytReady||!yt):main.readyState<1||(!force&&main.seeking))return;
  const pos=mainTime();
  if(!Number.isFinite(pos)||pos<0||pos>86400)return;
  if(t.expected!==null){if(Math.abs(pos-t.expected)>3&&Math.abs(pos-t.expectedFrom)<3&&Date.now()-t.seekStarted<3000)return;t.expected=null}
  // The YouTube embed can briefly report 0 on startup. Preserve a valid saved position.
  if(ytMode&&pos<t.start+.5&&t.resume>=t.start+2&&t.last===t.resume&&Date.now()-t.seekStarted<3000)return;
  const value=pos>=t.start+2?Math.floor(pos):0;
  if(value===t.last)return;
  if(putLocal(t.key,value?{source:t.source,seconds:value}:null)){t.last=value;t.writtenAt=Date.now()}
 }catch{}
}
function engage(){
 if(tracking){if(!tracking.engaged)tracking.seekStarted=Date.now();tracking.engaged=true;hideResume()}
}
function onYoutubeState(code){
 if(code===1)engage();
 else if(code===2)capturePosition(true);
 else if(code===0)resetPosition();
}
function loadedNative(){
 if(tracking?.resume){const target=tracking.resume;
  if(Number.isFinite(main.duration)&&target>=main.duration-1)resetPosition();
  else {try{main.currentTime=target;$('resumeVideoButton').disabled=false}catch{hideResume()}}
 }
 updateTime();sync(true)
}
function resumeVideo(){
 if(!tracking?.resume||!hasMedia)return;
 const target=tracking.resume;
 try{
  if(ytMode){if(!ytReady||!yt)return;tracking.expected=target;tracking.expectedFrom=mainTime();tracking.seekStarted=Date.now();yt.seekTo(target,true);yt.playVideo()}
  else{if(main.readyState<1)return;main.currentTime=target;main.play().catch(()=>{$('playerStatus').textContent='Pulsa Reproducir para continuar.'})}
  engage();sync(true);updateTime()
 }catch{$('playerStatus').textContent='Espera a que el video termine de cargarse.'}
}
$('resumeVideoButton').onclick=resumeVideo;
window.addEventListener('pagehide',()=>capturePosition(true));
document.addEventListener('visibilitychange',()=>{if(document.hidden)capturePosition(true)});
const main=$('mainVideo'),sign=$('signVideo'),stage=$('stage'),overlay=$('overlay'),canvas=$('signCanvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
let yt=null,ytReady=false,ytMode=false,ytEpoch=0,ytLoader=null;
const ytWrap=$('ytWrap'),ytSign=$('ytSignArea');
function youtubeId(value){try{const u=new URL(value),h=u.hostname.toLowerCase();if(u.protocol!=='https:')return '';let id='';if(h==='youtu.be')id=u.pathname.split('/')[1];else if(['youtube.com','www.youtube.com','m.youtube.com','www.youtube-nocookie.com','youtube-nocookie.com'].includes(h))id=u.pathname==='/watch'?u.searchParams.get('v'):u.pathname.match(/^\/(embed|shorts|live)\/([^/]+)/)?.[2];return /^[a-zA-Z0-9_-]{11}$/.test(id||'')?id:'';}catch{return ''}}
function ytApi(){if(window.YT?.Player)return Promise.resolve();if(!ytLoader)ytLoader=new Promise((resolve,reject)=>{const original=window.onYouTubeIframeAPIReady;window.onYouTubeIframeAPIReady=()=>{try{original?.()}finally{resolve()}};const script=document.createElement('script');script.src='https://www.youtube.com/iframe_api';script.async=true;script.onerror=()=>{ytLoader=null;reject(Error('No se pudo cargar YouTube.'))};document.head.append(script);setTimeout(()=>{if(!window.YT?.Player){ytLoader=null;reject(Error('YouTube no respondió. Comprueba tu conexión.'))}},15000)});return ytLoader}
function stopYouTube(){ytEpoch++;ytReady=false;if(yt){try{yt.destroy()}catch{}yt=null}ytWrap.replaceChildren()}
function youtubeStart(value){try{const u=new URL(value),t=u.searchParams.get("start")||u.searchParams.get("t")||"";if(/^\d+s?$/.test(t))return Math.min(86400,parseInt(t,10));const m=t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);return m?Math.min(86400,(+m[1]||0)*3600+(+m[2]||0)*60+(+m[3]||0)):0}catch{return 0}}
function prepareYouTube(id,start){const gen=ytEpoch;const target=document.createElement('div');ytWrap.replaceChildren(target);ytApi().then(()=>{if(!ytMode||gen!==ytEpoch)return;yt=new YT.Player(target,{host:'https://www.youtube-nocookie.com',videoId:id,playerVars:{playsinline:1,controls:1,rel:0,hl:'es',cc_lang_pref:'es',origin:location.origin,start:start||0},events:{onReady:e=>{if(gen!==ytEpoch)return;ytReady=true;e.target.getIframe().title='Video de la lección en YouTube';$('playerStatus').textContent='';const duration=Number(e.target.getDuration());if(tracking?.resume&&duration>0&&tracking.resume>=duration-1){resetPosition();e.target.cueVideoById({videoId:id,startSeconds:youtubeStart(current.main||'')})}else if(tracking?.resume)$('resumeVideoButton').disabled=false;sync(true)},onStateChange:e=>{if(gen===ytEpoch){onYoutubeState(e.data);sync(true);drawKey();showCaption()}},onPlaybackRateChange:()=>{if(gen===ytEpoch)sync(true)},onError:()=>{if(gen===ytEpoch){sign.pause();hideResume();$('playerStatus').textContent='Este video no permite reproducirse aquí. Verifica que el video sea no listado y permita inserción.'}}}})}).catch(e=>{if(gen===ytEpoch)$('playerStatus').textContent=e.message})}
function mainTime(){return ytMode?(ytReady?Number(yt?.getCurrentTime()||0):0):main.currentTime}
function mainRate(){return ytMode?(ytReady?Number(yt?.getPlaybackRate()||1):1):main.playbackRate}
function mainPlaying(){return ytMode?ytReady&&yt?.getPlayerState()===1:!main.paused&&!main.seeking&&main.readyState>=3}
function setVideo(v,src){v.pause();v.removeAttribute('src');if(src){v.src=src;}v.load()}
function loadMedia(m){capturePosition(true);tracking=null;hideResume();stopYouTube();current=m;const a=m.main||'',b=m.sign||'',id=youtubeId(a);ytMode=!!id;const start=ytMode?youtubeStart(a):0,resume=a?beginTracking(m,start):0;showResume(resume);stage.classList.toggle('youtube-mode',ytMode);$('player').classList.toggle('youtube-player',ytMode);ytWrap.hidden=!ytMode;ytSign.hidden=!ytMode;if(ytMode)ytSign.append(overlay);else stage.insertBefore(overlay,$('captionText'));canvas.width=0;canvas.height=0;hasMedia=!!a;signMedia=!!b;canvasFailed=false;$('player').classList.toggle('no-media',!hasMedia);$('player').closest('.playercard').classList.toggle('no-media',!hasMedia);$('player').closest('.playercard').classList.toggle('has-sign',hasMedia&&signMedia);const external=$('youtubeExternal');external.hidden=!ytMode;if(ytMode)external.href='https://www.youtube.com/watch?v='+id+(youtubeStart(a)?'&t='+youtubeStart(a)+'s':'');else external.removeAttribute('href');$('mediaTag').textContent=signMedia?'Interpretación LSP':hasMedia?'Video':'Grabación pendiente';setVideo(main,ytMode?'':a);if(ytMode)prepareYouTube(id,resume||start);sign.removeAttribute('crossorigin');if(b&&/^https?:/i.test(b))sign.crossOrigin='anonymous';setVideo(sign,b);sign.muted=true;main.playbackRate=Number($('speed').value);sign.playbackRate=main.playbackRate;$('emptyStage').style.display=hasMedia?'none':'block';$('play').disabled=!hasMedia;$('seek').disabled=!hasMedia;$('playerStatus').textContent=hasMedia?'':'Esta lección aún no tiene grabación.';$('captionText').style.display='none';loadCaptions(ytMode?'':m.vtt||'');applyPrefs();updateTime()}
function applyPrefs(){const p=state.prefs;$('lsp').disabled=!signMedia||!hasMedia;$('size').disabled=!signMedia||!hasMedia;$('position').disabled=!signMedia||!hasMedia;$('keyToggle').disabled=!signMedia||!hasMedia;$('resetLsp').disabled=!signMedia||!hasMedia;$('lsp').classList.toggle('on',p.show&&signMedia);$('lsp').setAttribute('aria-pressed',p.show);$('keyToggle').setAttribute('aria-pressed',p.key);$('keyToggle').textContent=p.key?'Fondo verde: quitar':'Fondo verde: mostrar';$('size').value=p.size;stage.style.setProperty('--sign-width',p.size+'%');if(ytMode){ytSign.hidden=!(p.show&&signMedia);stage.classList.toggle('side-sign',p.show&&signMedia);stage.classList.toggle('sign-left',p.signLeft);}overlay.style.width=p.size+'%';overlay.style.display=p.show&&signMedia&&hasMedia?'block':'none';canvas.style.display=p.key&&!canvasFailed?'block':'none';sign.style.visibility=p.key&&!canvasFailed?'hidden':'visible';placeOverlay(p.x,p.y)}
function placeOverlay(x,y,remember=false){
 if(ytMode)return;const w=stage.clientWidth,h=stage.clientHeight;if(!w||!h)return;
 const ow=w*state.prefs.size/100,oh=overlay.offsetHeight||ow,nx=clamp(x,0,Math.max(0,(w-ow)/w)),ny=clamp(y,0,Math.max(0,(h-oh)/h));
 if(remember){state.prefs.x=nx;state.prefs.y=ny}
 overlay.style.left=nx*100+'%';overlay.style.top=ny*100+'%'
}
let dragging=null;overlay.addEventListener('pointerdown',e=>{if(ytMode)return;overlay.setPointerCapture(e.pointerId);dragging={x:e.clientX,y:e.clientY,ox:parseFloat(overlay.style.left)/100||0,oy:parseFloat(overlay.style.top)/100||0};e.preventDefault()});overlay.addEventListener('pointermove',e=>{if(dragging)placeOverlay(dragging.ox+(e.clientX-dragging.x)/stage.clientWidth,dragging.oy+(e.clientY-dragging.y)/stage.clientHeight,true)});overlay.addEventListener('pointerup',()=>{dragging=null;save()});overlay.addEventListener('pointercancel',()=>{dragging=null;save()});window.addEventListener('resize',()=>placeOverlay(state.prefs.x,state.prefs.y));
$('size').oninput=e=>{state.prefs.size=+e.target.value;applyPrefs();save()};
$('lsp').onclick=()=>{state.prefs.show=!state.prefs.show;save();applyPrefs();sync(true);drawKey()};
$('keyToggle').onclick=()=>{state.prefs.key=!state.prefs.key;canvasFailed=false;save();applyPrefs();drawKey()};
$('position').onclick=()=>{const p=state.prefs;if(ytMode){p.signLeft=!p.signLeft}else{p.x=p.x>.35?0.02:0.98;p.y=0.98}save();applyPrefs()};
$('resetLsp').onclick=()=>{state.prefs=defaults();save();applyPrefs();sync(true);drawKey()};
function fmt(t){if(!Number.isFinite(t))return'0:00';return Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')}
function updateTime(){const dur=Number.isFinite(main.duration)?main.duration:0;$('time').textContent=fmt(main.currentTime)+' / '+fmt(dur);if(!scrubbing)$('seek').value=dur?Math.round(main.currentTime/dur*1000):0;showCaption()}
function sync(force=false){if(!signMedia||sign.readyState<1)return;const off=Number(current.offset||0),target=mainTime()+off;const valid=target>=0&&(!Number.isFinite(sign.duration)||target<sign.duration);if(!valid){sign.pause();return}if((force||Math.abs(sign.currentTime-target)>.18)&&Number.isFinite(target)){try{sign.currentTime=target}catch{}}sign.playbackRate=mainRate();if(!mainPlaying()||!state.prefs.show){sign.pause()}else if(sign.paused){sign.play().catch(()=>{})}}
function drawKey(){if(!state.prefs.show||!state.prefs.key||!signMedia||sign.readyState<2||canvasFailed)return;const vw=sign.videoWidth,vh=sign.videoHeight;if(!vw||!vh||!ctx)return;const scale=Math.min(1,480/Math.max(vw,vh)),w=Math.round(vw*scale),h=Math.round(vh*scale);if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}try{ctx.drawImage(sign,0,0,w,h);const f=ctx.getImageData(0,0,w,h),d=f.data;for(let i=0;i<d.length;i+=4){const r=d[i],g=d[i+1],b=d[i+2];if(g>65&&g>r*1.28&&g>b*1.25){d[i+3]=Math.max(0,Math.min(255,255-(g-Math.max(r,b))*4));}}ctx.putImageData(f,0,0)}catch(e){canvasFailed=true;canvas.style.display='none';sign.style.visibility='visible';$('playerStatus').textContent='El origen del video no permite aplicar chroma key. Prueba con un archivo local o un alojamiento compatible.'}}
function tick(){if(ytMode){sync();if(mainPlaying())drawKey();else if(sign.readyState>=2)drawKey();showCaption()}else if(!main.paused&&!main.seeking){sync();drawKey()}frameId=requestAnimationFrame(tick)}frameId=requestAnimationFrame(tick);setInterval(()=>{if(hasMedia)capturePosition()},4000);
$('play').onclick=()=>{if(!hasMedia)return;if(main.paused){main.play().catch(()=>{$('playerStatus').textContent='No se pudo reproducir este video. Comprueba que es un archivo MP4 o WebM válido.'})}else main.pause()};
main.addEventListener('play',()=>{$('play').textContent='Ⅱ';$('play').setAttribute('aria-label','Pausar');$('play').title='Pausar';if(!ytMode)engage();sync(true)});main.addEventListener('pause',()=>{$('play').textContent='▶';$('play').setAttribute('aria-label','Reproducir');$('play').title='Reproducir';if(!ytMode)capturePosition(true);sign.pause()});main.addEventListener('waiting',()=>sign.pause());main.addEventListener('playing',()=>sync(true));main.addEventListener('seeked',()=>{sync(true);updateTime();if(!ytMode&&!scrubbing)capturePosition(true)});main.addEventListener('seeking',()=>sign.pause());main.addEventListener('timeupdate',updateTime);main.addEventListener('loadedmetadata',()=>{if(!ytMode)loadedNative()});sign.addEventListener('loadeddata',()=>{sync(true);drawKey()});sign.addEventListener('seeked',drawKey);main.addEventListener('ended',()=>{sign.pause();if(!ytMode)resetPosition()});main.addEventListener('error',()=>{if(hasMedia&&!ytMode){hideResume();$('playerStatus').textContent='No se pudo cargar el video principal. Usa un archivo local o enlace directo compatible.'}});sign.addEventListener('error',()=>{if(signMedia&&sign.hasAttribute('crossorigin')){const src=sign.getAttribute('src');sign.removeAttribute('crossorigin');canvasFailed=true;applyPrefs();setVideo(sign,src);$('playerStatus').textContent='La pista de interpretación no permite procesamiento de color; se mostrará su fondo original.';}else if(signMedia)$('playerStatus').textContent='No se pudo cargar la pista de interpretación.';});
$('seek').addEventListener('pointerdown',()=>scrubbing=true);$('seek').addEventListener('pointerup',()=>{scrubbing=false;sync(true);capturePosition(true)});$('seek').addEventListener('pointercancel',()=>{scrubbing=false;capturePosition(true)});$('seek').oninput=e=>{if(!ytMode&&Number.isFinite(main.duration)){engage();main.currentTime=main.duration*(+e.target.value/1000);sync(true);if(!scrubbing)capturePosition(true)}};$('speed').onchange=e=>{main.playbackRate=+e.target.value;sign.playbackRate=main.playbackRate;sync(true)};
$('fullscreen').onclick=()=>{const p=$('player');try{if(document.fullscreenElement)document.exitFullscreen();else if(p.requestFullscreen)p.requestFullscreen().catch(()=>{$('playerStatus').textContent='La pantalla completa no está disponible en este navegador.'});else $('playerStatus').textContent='La pantalla completa no está disponible en este navegador.'}catch{}};document.addEventListener('fullscreenchange',()=>placeOverlay(state.prefs.x,state.prefs.y));
function seconds(v){const p=v.trim().replace(',','.').split(':').map(Number);return p.reduce((a,b)=>a*60+b,0)}
function captionControl(available){const b=$('cc');available=!!available&&!ytMode;b.hidden=!available;b.disabled=!available;b.classList.toggle('on',available&&ccOn);b.setAttribute('aria-pressed',String(available&&ccOn));b.title='Activar o desactivar subtítulos';b.setAttribute('aria-label',b.title);$('captionHelp').hidden=!ytMode;}
async function loadCaptions(url){cues=[];ccOn=false;captionControl(false);const req=++vttGeneration;if(!url){showCaption();return}try{const res=await fetch(url);if(!res.ok)throw Error();const text=await res.text();if(req!==vttGeneration)return;for(const part of text.replace(/\r/g,'').split(/\n\n+/)){const lines=part.trim().split('\n'),i=lines.findIndex(x=>x.includes('-->'));if(i<0)continue;const [a,b]=lines[i].split('-->');const start=seconds(a),end=seconds(b.trim().split(/\s+/)[0]);if(Number.isFinite(start)&&Number.isFinite(end))cues.push({start,end,text:lines.slice(i+1).join(' ').replace(/<[^>]*>/g,'')})}captionControl(cues.length>0);if(!cues.length)$('playerStatus').textContent='El archivo VTT no contiene subtítulos válidos.';showCaption()}catch{if(req===vttGeneration)$('playerStatus').textContent='No se pudieron cargar los subtítulos. Comprueba el archivo o el enlace.'}}
function showCaption(){const c=cues.find(c=>mainTime()>=c.start&&mainTime()<c.end);$('captionText').textContent=c?.text||'';$('captionText').style.display=ccOn&&c?'block':'none'}
$('cc').onclick=()=>{if(!cues.length)return;ccOn=!ccOn;$('cc').classList.toggle('on',ccOn);$('cc').setAttribute('aria-pressed',ccOn);if(ccOn&&!cues.length)$('playerStatus').textContent='Los subtítulos de esta lección aún no están disponibles.';showCaption()};

function restartLesson(){
 if(!hasMedia)return false;
 try{
  sign.pause();
  if(ytMode){if(!ytReady||!yt)return false;const start=youtubeStart(current.main||''),before=mainTime();yt.seekTo(start,true);resetPosition();if(tracking){tracking.expected=start;tracking.expectedFrom=before;tracking.seekStarted=Date.now()}yt.playVideo();sync(true);drawKey();return true}
  if(main.readyState<1)return false;
  main.currentTime=0;resetPosition();sync(true);updateTime();main.play().catch(()=>{$('playerStatus').textContent='El video está al inicio. Pulsa Reproducir.'});return true
 }catch{return false}
}
window.LspPlayer={load:loadMedia,clear:()=>loadMedia({}),setIdentity,pause:()=>{capturePosition(true);if(ytMode&&ytReady)yt.pauseVideo();else main.pause();sign.pause()},restart:restartLesson};})();
