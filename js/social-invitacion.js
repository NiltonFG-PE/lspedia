/* Invitación a seguir y apoyar a LSPedia (hasta 4 veces al día, después de consultar una ficha). */
(function(){
    'use strict';

    if(window.__LSPEDIA_SOCIAL_INVITE_RUNNING__) return;
    window.__LSPEDIA_SOCIAL_INVITE_RUNNING__=true;

    const VERSION='4';
    const DAY_COUNT_KEY='lsp_social_invite_day_count_v'+VERSION;
    const NEXT_KEY='lsp_social_invite_next_v'+VERSION;
    const VISIT_KEY='lsp_social_invite_social_visit_v'+VERSION;
    let fichaVista=false;
    const MAX_DIARIO=4;
    const ESPERA_ENTRE_APARICIONES=2*60*60*1000;
    const INICIO=Date.now();
    const MODO_PRUEBA=(function(){
        try{return new URLSearchParams(window.location.search).get('socialtest')==='1';}
        catch(_e){return false;}
    })();

    const PAUSA_ACTIVIDAD=3000;
    let fichaAbierta=false;
    let ultimaActividad=INICIO;
    let puntos=0;
    let scrollContado=false;
    let busquedaContada=false;
    let navegacionContada=false;
    let visible=false;
    let temporizador=0;
    let tarjeta=null;
    let visitoRed=false;
    let mostradoEnPrueba=false;

    const REDES=[
        {id:'tiktok',nombre:'TikTok',href:'https://www.tiktok.com/@lspedia',clase:'lsp-social-tiktok',svg:'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.6 5.82c-.7-.77-1.14-1.75-1.24-2.82h-3.1v13.44c0 1.5-1.22 2.72-2.72 2.72a2.72 2.72 0 0 1-2.72-2.72 2.72 2.72 0 0 1 2.72-2.72c.29 0 .56.04.82.12v-3.14a5.9 5.9 0 0 0-.82-.06A5.86 5.86 0 0 0 3.68 16.5a5.86 5.86 0 0 0 5.86 5.86 5.86 5.86 0 0 0 5.86-5.86V9.01a8.9 8.9 0 0 0 5.2 1.67V7.58a5.8 5.8 0 0 1-4-1.76z"/></svg>'},
        {id:'instagram',nombre:'Instagram',href:'https://www.instagram.com/lspedia_sign',clase:'lsp-social-instagram',svg:'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.16c3.2 0 3.58.01 4.85.07 1.17.05 1.8.25 2.23.41.55.22.95.47 1.37.89.42.42.67.82.89 1.37.16.42.36 1.06.41 2.23.06 1.27.07 1.65.07 4.85s-.01 3.58-.07 4.85c-.05 1.17-.25 1.8-.41 2.23-.22.55-.47.95-.89 1.37-.42.42-.82.67-1.37.89-.42.16-1.06.36-2.23.41-1.27.06-1.65.07-4.85.07s-3.58-.01-4.85-.07c-1.17-.05-1.8-.25-2.23-.41a3.69 3.69 0 0 1-1.37-.89 3.69 3.69 0 0 1-.89-1.37c-.16-.42-.36-1.06-.41-2.23-.06-1.27-.07-1.65-.07-4.85s.01-3.58.07-4.85c.05-1.17.25-1.8.41-2.23.22-.55.47-.95.89-1.37.42-.42.82-.67 1.37-.89.42-.16 1.06-.36 2.23-.41 1.27-.06 1.65-.07 4.85-.07M12 0C8.74 0 8.33.01 7.05.07c-1.28.06-2.15.26-2.91.56-.79.31-1.46.72-2.13 1.38A5.86 5.86 0 0 0 .63 4.14c-.3.76-.5 1.63-.56 2.91C.01 8.33 0 8.74 0 12s.01 3.67.07 4.95c.06 1.28.26 2.15.56 2.91.31.79.72 1.46 1.38 2.13.66.66 1.34 1.07 2.13 1.38.76.3 1.63.5 2.91.56C8.33 23.99 8.74 24 12 24s3.67-.01 4.95-.07c1.28-.06 2.15-.26 2.91-.56.79-.31 1.46-.72 2.13-1.38a5.86 5.86 0 0 0 1.38-2.13c.3-.76.5-1.63.56-2.91.06-1.28.07-1.69.07-4.95s-.01-3.67-.07-4.95c-.06-1.28-.26-2.15-.56-2.91a5.86 5.86 0 0 0-1.38-2.13A5.86 5.86 0 0 0 19.86.63c-.76-.3-1.63-.5-2.91-.56C15.67.01 15.26 0 12 0z"/><path fill="currentColor" d="M12 5.84A6.16 6.16 0 1 0 18.16 12 6.16 6.16 0 0 0 12 5.84zm0 10.16A4 4 0 1 1 16 12a4 4 0 0 1-4 4zM18.41 4.15a1.44 1.44 0 1 0 1.44 1.44 1.44 1.44 0 0 0-1.44-1.44z"/></svg>'},
        {id:'youtube',nombre:'YouTube',href:'https://www.youtube.com/@LSPedia-sign',clase:'lsp-social-youtube',svg:'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M23.5 6.19a3.02 3.02 0 0 0-2.12-2.14C19.51 3.5 12 3.5 12 3.5s-7.51 0-9.38.55A3.02 3.02 0 0 0 .5 6.19 31.6 31.6 0 0 0 0 12a31.6 31.6 0 0 0 .5 5.81 3.02 3.02 0 0 0 2.12 2.14c1.87.55 9.38.55 9.38.55s7.51 0 9.38-.55a3.02 3.02 0 0 0 2.12-2.14A31.6 31.6 0 0 0 24 12a31.6 31.6 0 0 0-.5-5.81zM9.6 15.6V8.4l6.27 3.6z"/></svg>'},
        {id:'facebook',nombre:'Facebook',href:'https://www.facebook.com/lspedia.sign',clase:'lsp-social-facebook',svg:'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.414c0-3.025 1.792-4.697 4.533-4.697 1.313 0 2.686.236 2.686.236v2.971h-1.513c-1.49 0-1.956.931-1.956 1.887v2.262h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073z"/></svg>'}
    ];

    const TEXTOS={
        es:{
            title:'Tu apoyo mantiene vivo este espacio',
            text:'Síguenos para conocer las novedades de LSPedia. Comparte nuestro contenido para que llegue a más personas.',
            follow:'Síguenos en redes',
            support:'Donar al proyecto',
            detail:'Tu aporte ayuda a que LSPedia siga siendo gratis.',
            later:'Ahora no',
            close:'Cerrar invitación',
            network:'LSPedia en '
        },
        en:{
            title:'Your support keeps this space alive',
            text:'Follow us to stay up to date with LSPedia news. Share our content so it reaches more people.',
            follow:'Follow us',
            support:'Donate to the project',
            detail:'Your contribution helps keep LSPedia free.',
            later:'Not now',
            close:'Close invitation',
            network:'LSPedia on '
        }
    };

    function idioma(){
        try{
            if(window.LSPediaIdioma&&typeof window.LSPediaIdioma.obtener==='function') return window.LSPediaIdioma.obtener()==='en'?'en':'es';
            return localStorage.getItem('lspedia_idioma_v1')==='en'?'en':'es';
        }catch(_e){return'es';}
    }
    function ahora(){return Date.now();}
    function guardarLocal(clave,valor){try{localStorage.setItem(clave,String(valor));}catch(_e){}}
    function leerLocalNumero(clave){try{const n=Number(localStorage.getItem(clave)||0);return Number.isFinite(n)?n:0;}catch(_e){return 0;}}
    function medianocheManana(){const fecha=new Date(ahora());fecha.setHours(24,0,0,0);return fecha.getTime();}
    function claveDiaLocal(){const fecha=new Date(ahora());return DAY_COUNT_KEY+'_'+fecha.getFullYear()+'-'+fecha.getMonth()+'-'+fecha.getDate();}
    function aparicionesHoy(){return Math.min(MAX_DIARIO,Math.max(0,leerLocalNumero(claveDiaLocal())));}
    function registrarAparicionHoy(){const n=Math.min(MAX_DIARIO,aparicionesHoy()+1);guardarLocal(claveDiaLocal(),n);return n;}
    function limiteDiarioAlcanzado(){return aparicionesHoy()>=MAX_DIARIO;}
    function programarProxima(conteo){
        const limiteDia=medianocheManana();
        const siguiente=(conteo>=MAX_DIARIO)?limiteDia:Math.min(limiteDia,ahora()+ESPERA_ENTRE_APARICIONES);
        guardarLocal(NEXT_KEY,siguiente);
    }

    function registrarGA(nombre,parametros){
        try{if(typeof window.gtag==='function')window.gtag('event',nombre,Object.assign({feature:'social_invite',test:MODO_PRUEBA?1:0},parametros||{}));}catch(_e){}
    }

    function elementoVisible(el){
        if(!el)return false;
        try{const estilo=window.getComputedStyle(el);if(!estilo||estilo.display==='none'||estilo.visibility==='hidden'||estilo.opacity==='0')return false;return!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);}catch(_e){return false;}
    }
    function tecladoVirtualVisible(){
        const activo=document.activeElement;
        if(!activo||!/^(INPUT|TEXTAREA|SELECT)$/.test(activo.tagName))return false;
        const vv=window.visualViewport;if(!vv)return false;
        const diferencia=Math.max(0,(window.innerHeight||0)-vv.height);
        return diferencia>Math.max(120,(window.innerHeight||0)*0.16);
    }
    function editando(){
        const activo=document.activeElement;
        return !!(activo&&(/^(INPUT|TEXTAREA|SELECT)$/.test(activo.tagName)||activo.isContentEditable));
    }
    function consultandoResultados(){
        return ['resultado','resultadoCategorias','resultadoCategoriasDiccionario'].some(function(id){
            const el=document.getElementById(id);
            return elementoVisible(el)&&!!String(el.textContent||'').trim();
        });
    }
    function usandoVideo(){
        // Los reproductores externos no siempre exponen su estado.
        // Mientras estén visibles, esperar también si están pausados o cargando.
        const externos=document.querySelectorAll('iframe[src*="youtube.com"],iframe[src*="youtube-nocookie.com"],iframe[src*="youtu.be"],iframe[src*="vimeo.com"]');
        if(Array.from(externos).some(elementoVisible))return true;
        return Array.from(document.querySelectorAll('video,audio')).some(function(el){
            // No contar el logo ni los avatares decorativos automáticos.
            const decorativo=el.matches('.lsp-ios-alpha-video,.avatar-hero-img')||/^(Personaje|Logo) de LSPedia/.test(el.getAttribute('aria-label')||'');
            return elementoVisible(el)&&!decorativo&&!el.paused&&!el.ended;
        });
    }
    function registrarActividad(e){
        if(tarjeta&&e.target&&tarjeta.contains(e.target))return;
        if(e.type==='keydown'&&e.key==='Tab')return;
        ultimaActividad=ahora();
        // Al volver de otra app, el navegador puede restaurar el foco o el scroll.
        if(visible)return;
        evaluar();
    }

    function bloqueadoTemporalmente(){
        if(document.hidden||document.fullscreenElement)return true;
        if(editando()||consultandoResultados()||usandoVideo())return true;
        if(ahora()-ultimaActividad<PAUSA_ACTIVIDAD)return true;
        const splash=document.getElementById('splashScreen');
        if(splash&&!splash.classList.contains('splash-oculto')&&elementoVisible(splash))return true;
        if(document.body.classList.contains('modal-open')){
            const modalVisible=document.querySelector('.modal.show,.offcanvas.show');
            if(modalVisible&&elementoVisible(modalVisible))return true;
        }
        const overlays=Array.from(document.querySelectorAll('.modal.show,.offcanvas.show,[aria-modal="true"]'));
        if(overlays.some(function(el){return!el.classList.contains('lsp-social-invite')&&elementoVisible(el);}))return true;
        return tecladoVirtualVisible();
    }

    function detectarFicha(){
        if(document.hidden || visible)return;
        if(limiteDiarioAlcanzado()||leerLocalNumero(NEXT_KEY)>ahora())return;
        const titulos=document.querySelectorAll('#resultado .card-body h3.fw-bold, #resultadoCategorias .card-body h3.fw-bold, #resultadoCategoriasDiccionario .card-body h3.fw-bold');
        const abierta=Array.from(titulos).some(elementoVisible);
        if(abierta){
            fichaVista=true;
            fichaAbierta=true;
        }else if(fichaAbierta){
            fichaAbierta=false;
            ultimaActividad=ahora();
        }
        if(fichaVista)evaluar();
    }

    function elegible(){
        if(!MODO_PRUEBA&&(!fichaVista||fichaAbierta))return false;
        if(visible||tarjeta||bloqueadoTemporalmente())return false;
        if(MODO_PRUEBA){
            if(mostradoEnPrueba)return false;
        }else if(limiteDiarioAlcanzado()||leerLocalNumero(NEXT_KEY)>ahora()){
            return false;
        }
        const transcurrido=ahora()-INICIO;
        return transcurrido>=PAUSA_ACTIVIDAD;
    }

    function actualizarTextos(){
        if(!tarjeta)return;
        const t=TEXTOS[idioma()];
        tarjeta.querySelectorAll('[data-social-i18n]').forEach(function(el){
            el.textContent=t[el.dataset.socialI18n];
        });
        tarjeta.querySelector('.lsp-social-invite-close').setAttribute('aria-label',t.close);
        tarjeta.querySelectorAll('.lsp-social-link').forEach(function(el){
            el.setAttribute('aria-label',t.network+el.querySelector('.lsp-social-link-name').textContent);
        });
    }

    function registrarVisitaRed(redId){
        visitoRed=true;
        registrarGA('social_invite_click',{network:redId,appearance:aparicionesHoy()});
        if(MODO_PRUEBA)return;
        guardarLocal(VISIT_KEY,ahora());
        programarProxima(aparicionesHoy());
    }

    function devolverFoco(){
        const destinos=['#btnToggleAccesos','#mobileBottomNav .mbn-item.active','#btnInicio','#btnCategorias'];
        for(const selector of destinos){
            const destino=document.querySelector(selector);
            if(!elementoVisible(destino))continue;
            destino.focus({preventScroll:true});
            if(document.activeElement===destino)return;
        }
        const contenido=document.getElementById('contenidoPrincipalApp');
        if(contenido){
            contenido.setAttribute('tabindex','-1');
            contenido.focus({preventScroll:true});
        }
    }

    function cerrar(motivo){
        if(!visible||!tarjeta)return;
        visible=false;
        if(!MODO_PRUEBA)programarProxima(aparicionesHoy());
        registrarGA('social_invite_close',{reason:motivo||'dismiss',appearance:aparicionesHoy()});

        const cerrada=tarjeta;
        tarjeta=null;
        cerrada.close();
        cerrada.remove();
        if(document.activeElement===document.body)devolverFoco();
    }

    function obtenerUrlWhatsappApoyo(){
        const enlace=document.querySelector('#modalDonacion a[data-whatsapp-usuario]');
        return(enlace&&enlace.href)||'https://wa.me/lspedia.site';
    }

    function abrirApoyo(){
        registrarGA('social_invite_support',{appearance:aparicionesHoy()});
    }

    function crear(){
        if(tarjeta)return tarjeta;
        const cont=document.createElement('dialog');
        cont.className='lsp-social-invite';
        cont.setAttribute('aria-labelledby','lspSocialInviteTitle');
        cont.setAttribute('aria-describedby','lspSocialInviteText');
        cont.innerHTML=`
            <div class="lsp-social-invite-card">
                <div class="lsp-social-invite-head">
                    <div class="lsp-social-invite-brand">
                        <img src="img/favicon.png" width="30" height="30" alt="">
                    </div>
                    <h2 id="lspSocialInviteTitle" class="lsp-social-invite-title" tabindex="-1" autofocus data-social-i18n="title"></h2>
                    <button type="button" class="lsp-social-invite-close"><span aria-hidden="true">×</span></button>
                </div>
                <div class="lsp-social-invite-inner">
                    <p id="lspSocialInviteText" class="lsp-social-invite-text" data-social-i18n="text"></p>
                    <p id="lspSocialFollow" class="lsp-social-invite-follow" data-social-i18n="follow"></p>
                    <div class="lsp-social-invite-grid" role="group" aria-labelledby="lspSocialFollow"></div>
                    <div class="lsp-social-invite-foot">
                        <a class="lsp-social-support" href="${obtenerUrlWhatsappApoyo()}" target="_blank" rel="noopener noreferrer" aria-labelledby="lspSocialSupportLabel" aria-describedby="lspSocialSupportDetail">
                            <span aria-hidden="true">❤️</span>
                            <span class="lsp-social-support-copy">
                                <strong id="lspSocialSupportLabel" data-social-i18n="support"></strong>
                                <small id="lspSocialSupportDetail" data-social-i18n="detail"></small>
                            </span>
                        </a>
                        <button type="button" class="lsp-social-later" data-social-i18n="later"></button>
                    </div>
                </div>
            </div>`;

        const grid=cont.querySelector('.lsp-social-invite-grid');
        REDES.forEach(function(red){
            const a=document.createElement('a');
            a.className='lsp-social-link '+red.clase;
            a.href=red.href;
            a.target='_blank';
            a.rel='noopener noreferrer';
            a.dataset.red=red.id;
            a.innerHTML='<span class="lsp-social-link-icon">'+red.svg+'</span><span class="lsp-social-link-name">'+red.nombre+'</span>';
            a.addEventListener('click',function(){registrarVisitaRed(red.id);});
            grid.appendChild(a);
        });
        cont.querySelector('.lsp-social-invite-close').addEventListener('click',function(){cerrar('close');});
        cont.querySelector('.lsp-social-later').addEventListener('click',function(){cerrar('later');});
        cont.querySelector('.lsp-social-support').addEventListener('click',abrirApoyo);
        cont.addEventListener('cancel',function(e){
            e.preventDefault();
            cerrar('close');
        });
        cont.addEventListener('click',function(e){
            if(e.target===cont)cerrar('backdrop');
        });
        document.body.appendChild(cont);
        tarjeta=cont;
        actualizarTextos();
        return cont;
    }

    function mostrar(){
        if(!elegible())return false;
        let numero=1;
        if(MODO_PRUEBA){
            mostradoEnPrueba=true;
        }else{
            numero=registrarAparicionHoy();
            programarProxima(numero);
        }
        visible=true;
        const el=crear();
        fichaVista=false;
        el.showModal();
        el.classList.add('is-visible');

        registrarGA('social_invite_view',{points:puntos,seconds:Math.round((ahora()-INICIO)/1000),appearance:numero});
        return true;
    }

    function evaluar(){
        clearTimeout(temporizador);
        if(!MODO_PRUEBA&&!fichaVista)return;
        if(mostrar())return;
        if((MODO_PRUEBA?mostradoEnPrueba:limiteDiarioAlcanzado())||visible)return;
        if(!MODO_PRUEBA&&leerLocalNumero(NEXT_KEY)>ahora())return;
        const restante=PAUSA_ACTIVIDAD-(ahora()-ultimaActividad);
        temporizador=setTimeout(evaluar,restante>0?restante:1000);
    }

    function sumarPunto(tipo){
        if(tipo==='scroll'&&scrollContado)return;
        if(tipo==='search'&&busquedaContada)return;
        if(tipo==='nav'&&navegacionContada)return;
        if(tipo==='scroll')scrollContado=true;
        if(tipo==='search')busquedaContada=true;
        if(tipo==='nav')navegacionContada=true;
        puntos=Math.min(5,puntos+1);
        evaluar();
    }

    function observarInteres(){
        ['focusin','input','keydown','pointerdown','click','play'].forEach(function(tipo){
            document.addEventListener(tipo,registrarActividad,true);
        });
        window.addEventListener('scroll',registrarActividad,{passive:true});
        let scrollRaf=0;
        window.addEventListener('scroll',function(){
            if(scrollRaf)return;
            scrollRaf=requestAnimationFrame(function(){
                scrollRaf=0;
                const doc=document.documentElement,total=Math.max(1,doc.scrollHeight-window.innerHeight);
                if((window.scrollY||0)/total>=.34)sumarPunto('scroll');
            });
        },{passive:true});
        document.addEventListener('input',function(e){
            const el=e.target;
            if(el&&(el.id==='buscar'||el.id==='buscarCategorias')&&String(el.value||'').trim().length>=2)sumarPunto('search');
        },true);
        document.addEventListener('click',function(e){
            const target=e.target.closest&&e.target.closest('.categoria-card,.categoria-dicc-card,.lsp-nueva-palabra,#resultado a,#resultado button,#resultadoCategorias a,#resultadoCategorias button,.nav-link,.mobile-bottom-item');
            if(target)sumarPunto('nav');
            const social=e.target.closest&&e.target.closest('.footer-red-tiktok,.footer-red-instagram,.footer-red-youtube,.footer-red-facebook,.stat2-red-tiktok,.stat2-red-instagram,.stat2-red-youtube,.stat2-red-facebook');
            if(social&&!MODO_PRUEBA){
                guardarLocal(VISIT_KEY,ahora());
                programarProxima(aparicionesHoy());
            }
        },true);
        document.addEventListener('visibilitychange',function(){if(!document.hidden){detectarFicha();evaluar();}});
        document.addEventListener('lspedia:idiomaCambiado',actualizarTextos);
        if(window.visualViewport)window.visualViewport.addEventListener('resize',function(){if(!tecladoVirtualVisible())evaluar();},{passive:true});
    }

    function esMovilOTablet(){
        try{
            var ua=navigator.userAgent||'';
            var esIpadOS=(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
            return document.documentElement.classList.contains('modo-movil-real')
                || /Mobi|Android|iPhone|iPad|iPod/i.test(ua)
                || esIpadOS;
        }catch(_e){return false;}
    }

    function cargarRepeticionInstalacion(){
        if(!esMovilOTablet())return;
        if(document.querySelector('script[data-lspedia-pwa-repeat]'))return;
        const s=document.createElement('script');
        s.src='js/pwa-repeat.js?v=20261002-1';
        s.async=true;
        s.dataset.lspediaPwaRepeat='1';
        document.head.appendChild(s);
    }

    function iniciar(){
        cargarRepeticionInstalacion();
        observarInteres();
        if(!MODO_PRUEBA){
            // Mantener la detección en pestañas abiertas durante la espera.
            const observer=new MutationObserver(detectarFicha);
            for(const id of ['resultado','resultadoCategorias','resultadoCategoriasDiccionario']){
                const zona=document.getElementById(id);
                if(zona)observer.observe(zona,{childList:true,attributes:true,attributeFilter:['class','style','hidden']});
            }
            detectarFicha();
        }else temporizador=setTimeout(evaluar,PAUSA_ACTIVIDAD);
    }

    window.LSPediaSocialInvite={
        mostrar:function(){puntos=5;return mostrar();},
        cerrar:cerrar,
        estado:function(){return{puntos:puntos,visible:visible,apariciones:aparicionesHoy(),maximo:MAX_DIARIO,proxima:leerLocalNumero(NEXT_KEY),prueba:MODO_PRUEBA,bloqueado:bloqueadoTemporalmente(),visitoRed:visitoRed};}
    };

    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',iniciar,{once:true});
    else iniciar();
})();