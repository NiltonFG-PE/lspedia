/* El paisaje es decorativo; el login conserva su código de autenticación. */
(() => {
  const logo=document.querySelector('#loginPanel .login-brand-link');
  logo?.addEventListener('click',e=>{if(e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){const back=document.getElementById('exitMembers');if(back){e.preventDefault();back.click()}}});
  try{
    const ctx=document.querySelector('#loginLandscape')?.getContext('2d');if(!ctx)return;
    ctx.fillStyle='#ffd463';ctx.beginPath();ctx.arc(630,180,102,0,7);ctx.fill();
    for(let i=0;i<5;i++){ctx.fillStyle='#ffe6a0';ctx.fillRect(480+i*45,175+i*14,230-i*27,3)}
    for(const [i,color] of ['#76b9bc','#469396','#286c80','#164766','#102f4e'].entries()){
      ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(0,460);
      for(let x=0;x<=900;x+=3){let y=175+56*i+58*Math.sin(x/152+i*2)+17*Math.sin(x/47+i)+4*Math.sin(x/8);ctx.lineTo(x,y)}
      ctx.lineTo(900,460);ctx.fill();
    }
    ctx.strokeStyle='#dceff0';ctx.lineWidth=3;
    for(const [x,y] of [[260,68],[320,40],[370,78]]){ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+16,y,x+24,y+11);ctx.quadraticCurveTo(x+30,y-4,x+50,y-6);ctx.stroke()}
  }catch(_){}
})();
