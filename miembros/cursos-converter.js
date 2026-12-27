(()=>{'use strict';
/** Local conversion: no server, no audio for the interpreter, preserves green screen. */
async function convertInterpreter(file,{height=480,onProgress=()=>{},signal}={}){
 if(!file||!file.type.startsWith('video/'))throw Error('Selecciona un video válido.');
 if(!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream)throw Error('Usa Chrome o Edge en computadora para convertir a WebM.');
 const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
 if(!mime)throw Error('Este navegador no puede crear WebM. Usa Chrome o Edge.');
 const v=document.createElement('video'),url=URL.createObjectURL(file);v.muted=true;v.playsInline=true;v.preload='auto';
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false});
 let stream,rec,raf=0,cleanupAbort;
 try{
   await new Promise((resolve,reject)=>{v.onloadedmetadata=resolve;v.onerror=()=>reject(Error('No se puede leer este video.'));v.src=url;});
   if(signal?.aborted)throw Error('Conversión cancelada.');
   if(!Number.isFinite(v.duration)||v.duration<=0||!v.videoWidth)throw Error('No se pudo conocer la duración del video.');
   const scale=Math.min(1,height/v.videoHeight,960/v.videoWidth);
   canvas.width=Math.max(2,Math.round(v.videoWidth*scale/2)*2);canvas.height=Math.max(2,Math.round(v.videoHeight*scale/2)*2);
   const budget=Math.floor(22e6*8/v.duration),rate=Math.min(height<=360?360000:650000,budget);
   if(rate<160000)throw Error('Este video es demasiado largo para mantener las señas legibles en 25 MB. Divídelo en clips o usa un enlace directo WebM.');
   stream=canvas.captureStream(25);rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:rate});
   const chunks=[];let stopped=false;
   const result=new Promise((resolve,reject)=>{
     rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
     rec.onerror=()=>reject(Error('El navegador no pudo codificar el WebM.'));
     rec.onstop=()=>{stopped=true;resolve(new File(chunks,file.name.replace(/\.[^.]+$/,'')+'-lsp.webm',{type:'video/webm'}))};
   });
   function frame(){if(stopped||signal?.aborted)return;ctx.drawImage(v,0,0,canvas.width,canvas.height);onProgress(Math.min(99,Math.round(v.currentTime/v.duration*100)));raf=requestAnimationFrame(frame);}
   const abort=()=>{v.pause();if(rec.state!=='inactive')rec.stop();};
   signal?.addEventListener('abort',abort,{once:true});cleanupAbort=()=>signal?.removeEventListener('abort',abort);
   const finish=()=>{if(rec.state!=='inactive')rec.stop();};v.onended=finish;
   rec.start(1000);await v.play();frame();const f=await result;if(signal?.aborted)throw Error('Conversión cancelada.');if(!f.size)throw Error('El archivo convertido está vacío.');onProgress(100);return f;
 }finally{cleanupAbort?.();cancelAnimationFrame(raf);v.pause();if(rec?.state&&rec.state!=='inactive')rec.stop();stream?.getTracks().forEach(t=>t.stop());v.removeAttribute('src');v.load();URL.revokeObjectURL(url);}
}
window.LspConvertInterpreter=convertInterpreter;
})();
