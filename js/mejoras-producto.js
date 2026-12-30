/* LSPedia — cargador de mejoras de producto.
   Mantiene intacta la base existente y carga mejoras como módulos independientes.
   La publicación vive en script.js/Vocabulario público; security.js queda solo para seguridad. */
(function(){
    'use strict';

    // ------------------------------------------------------------------
    // DESCUBRE (tarjeta de la palabra del día)
    // Se ve en Vocabulario y en Diccionario y alterna palabras de las dos
    // fuentes: los días pares muestra una palabra del Diccionario y los
    // impares una de Vocabulario (ayer y hoy suelen ser de fuentes
    // distintas). Solo entran palabras con video. Para que la palabra de
    // hoy no cambie sola mientras se cargan los datos, la fuente se decide
    // por la fecha y no por lo que ya haya llegado.
    // ------------------------------------------------------------------
    const DESFASE_PERU_MS = 5 * 60 * 60 * 1000;
    const TEXTO_SIN_DEFINICION = 'Mira la seña en video y descubre cómo se dice.';
    let offsetDescubre = 0;
    let palabraDescubre = null;
    let fuenteDescubre = 'diccionario';

    function tieneVideo(palabra){
        const video = String((palabra && palabra.video) || '').trim();
        if(!video) return false;
        if(typeof window.extraerIdYouTube === 'function') return !!window.extraerIdYouTube(video);
        return true;
    }

    function ocultarDescubre(){
        const tarjeta = document.getElementById('senalDelDia');
        if(tarjeta) tarjeta.style.display = 'none';
    }

    function abrirDescubreEnDiccionario(palabra){
        if(!palabra) return;
        if(typeof window.irAlBuscador === 'function'){
            window.irAlBuscador({ sinEnfoque: true, irArriba: false });
        }
        ocultarDescubre();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        if(typeof window.mostrarPalabra === 'function') window.mostrarPalabra(palabra, { enCategorias: false });
    }

    function abrirDescubreEnVocabulario(palabra){
        if(!palabra) return;
        const referencia = typeof window.obtenerIdPalabra === 'function'
            ? window.obtenerIdPalabra(palabra)
            : palabra.palabra;
        ocultarDescubre();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        // Lleva solo a la sección de Vocabulario si la persona estaba en Diccionario.
        if(typeof window.mostrarPalabraVocabularioPorReferencia === 'function'
            && window.mostrarPalabraVocabularioPorReferencia(referencia)) return;
        window.location.href = window.location.pathname
            + '?vista=vocabulario&p=' + encodeURIComponent(referencia || palabra.palabra)
            + '&fuente=vocabulario';
    }

    function fijarNavegacionDescubre(){
        if(!palabraDescubre) return;
        const palabra = palabraDescubre;
        const abrir = function(evento){
            if(evento){ evento.preventDefault(); evento.stopPropagation(); }
            if(fuenteDescubre === 'vocabulario') abrirDescubreEnVocabulario(palabra);
            else abrirDescubreEnDiccionario(palabra);
        };
        const boton = document.getElementById('btnVerDelDia');
        if(boton) boton.onclick = abrir;
        const miniatura = document.getElementById('miniaturaDelDiaWrap');
        if(miniatura){
            miniatura.onclick = abrir;
            miniatura.onkeypress = function(evento){ if(evento.key === 'Enter') abrir(evento); };
        }
    }

    // Indica de qué sección es la palabra y deja un texto útil si no tiene definición.
    function completarTarjetaDescubre(palabra, fuente){
        const insignia = document.getElementById('categoriaDelDia');
        if(insignia){
            const categoria = String(palabra.categoria || '').trim();
            const seccion = fuente === 'vocabulario' ? 'Vocabulario' : 'Diccionario';
            insignia.textContent = categoria ? seccion + ' · ' + categoria : seccion;
        }
        const descripcion = document.getElementById('descripcionDelDia');
        if(descripcion && !String(descripcion.textContent || '').trim()){
            descripcion.textContent = TEXTO_SIN_DEFINICION;
        }
    }

    function activarDescubreMezclado(){
        const original = window.mostrarSenalDelDia;
        if(typeof original !== 'function' || original.__lspediaDescubreMezclado) return;

        function mostrarDescubreMezclado(offset){
            const app = window.App;
            if(!app || !Array.isArray(app.datos) || !app.datos.length) return original.apply(this, arguments);
            if(typeof offset === 'number') offsetDescubre = offset;

            const numeroDia = Math.floor((Date.now() - DESFASE_PERU_MS) / 86400000) - offsetDescubre;
            const esDiaVocabulario = (((numeroDia % 2) + 2) % 2) === 1;

            const api = window.LSPediaVocabularioPublico;
            const estadoVocabulario = api && typeof api.estado === 'function' ? api.estado() : 'error';
            const delDiccionario = app.datos.filter(tieneVideo);
            const delVocabulario = estadoVocabulario === 'listo' ? api.obtener().filter(tieneVideo) : [];

            // Hoy toca Vocabulario pero aún se está descargando: se espera (el aviso
            // "listo/error" vuelve a llamar a esta función) en vez de mostrar otra palabra.
            if(esDiaVocabulario && estadoVocabulario === 'cargando'){
                if(api && typeof api.cargar === 'function') api.cargar();
                return;
            }

            let fuente = esDiaVocabulario ? 'vocabulario' : 'diccionario';
            let lista = fuente === 'vocabulario' ? delVocabulario : delDiccionario;
            if(!lista.length){
                fuente = fuente === 'vocabulario' ? 'diccionario' : 'vocabulario';
                lista = fuente === 'vocabulario' ? delVocabulario : delDiccionario;
            }
            if(!lista.length){
                ocultarDescubre();
                return;
            }

            const posicion = Math.floor(numeroDia / 2);
            const palabra = lista[((posicion % lista.length) + lista.length) % lista.length];
            palabraDescubre = palabra;
            fuenteDescubre = fuente;

            // El original elige por fecha dentro de App.datos: se le entrega solo la
            // palabra ya elegida para que dibuje exactamente esa.
            const datosCompletos = app.datos;
            app.datos = [palabra];
            try {
                const resultado = original.call(this, offsetDescubre);
                completarTarjetaDescubre(palabra, fuente);
                fijarNavegacionDescubre();
                return resultado;
            }
            finally { app.datos = datosCompletos; }
        }

        mostrarDescubreMezclado.__lspediaDescubreMezclado = true;
        window.mostrarSenalDelDia = mostrarDescubreMezclado;

        // Cuando Vocabulario termina de cargar (o falla) se repinta para usar sus palabras.
        const repintar = function(){
            if(window.App && Array.isArray(window.App.datos) && window.App.datos.length) mostrarDescubreMezclado();
        };
        document.addEventListener('lspedia:vocabularioPublicoListo', repintar);
        document.addEventListener('lspedia:vocabularioPublicoError', repintar);
        repintar();
    }

    function activarAutoScrollIndiceDiccionario(){
        const indice = document.getElementById('indiceAlfabetico');
        if(!indice || indice.dataset.autoScrollResultados === '1') return;
        indice.dataset.autoScrollResultados = '1';
        indice.querySelectorAll('.btn-abc').forEach(function(boton){
            boton.addEventListener('click', function(){
                requestAnimationFrame(function(){
                    const destino = document.getElementById('resultado');
                    if(!destino || !destino.innerHTML.trim()) return;
                    if(typeof window.scrollAlPrimerResultado === 'function') window.scrollAlPrimerResultado(destino);
                    else destino.scrollIntoView({behavior:'smooth',block:'start'});
                });
            });
        });
    }

    function desactivarAvisoModalVocabulario(){
        window.mostrarAvisoVocabulario = function(){ return false; };
        const modal = document.getElementById('modalAvisoVocabulario');
        if(modal){
            try {
                if(typeof bootstrap !== 'undefined' && bootstrap.Modal){
                    const instancia = bootstrap.Modal.getInstance(modal);
                    if(instancia) instancia.hide();
                }
            } catch(_error) {}
            modal.remove();
        }
        document.querySelectorAll('.modal-backdrop').forEach(function(backdrop){ backdrop.remove(); });
        const contenidoPrincipal = document.getElementById('contenidoPrincipalApp');
        if(contenidoPrincipal) contenidoPrincipal.classList.remove('contenido-desenfocado');
        document.body.classList.remove('vocab-aviso-activo','modal-open');
        document.body.style.removeProperty('padding-right');
        document.body.style.removeProperty('overflow');
    }

    function asegurarEstilosRedesSociales(){
        let style = document.getElementById('lspediaFacebookEstilos');
        if(!style){ style = document.createElement('style'); style.id = 'lspediaFacebookEstilos'; document.head.appendChild(style); }
        style.textContent = [
            '.stat2-redes-iconos .stat2-red-icono{background:#f8fafc!important;-webkit-tap-highlight-color:transparent!important;}',
            '.stat2-redes-iconos .stat2-red-tiktok{color:#111111!important;background:linear-gradient(135deg,#e8ffff 0%,#fff0f7 100%)!important;}',
            '.stat2-redes-iconos .stat2-red-instagram{color:#E1306C!important;background:#fff0f6!important;}',
            '.stat2-redes-iconos .stat2-red-youtube{color:#FF0000!important;background:#fff1f1!important;}',
            '.stat2-redes-iconos .stat2-red-facebook{color:#1877F2!important;background:#eef5ff!important;}',
            '.stat2-redes-iconos .stat2-red-icono svg{color:currentColor!important;fill:currentColor!important;}',
            '.footer-red-facebook{color:#1877F2!important;-webkit-tap-highlight-color:transparent!important;}',
            '.footer-red-facebook svg{color:currentColor!important;fill:currentColor!important;}'
        ].join('');
    }

    function fijarColoresRedesTarjeta(){
        [['stat2-red-tiktok','#111111'],['stat2-red-instagram','#E1306C'],['stat2-red-youtube','#FF0000'],['stat2-red-facebook','#1877F2']].forEach(function(config){
            document.querySelectorAll('.stat2-redes-iconos .' + config[0]).forEach(function(enlace){
                enlace.style.setProperty('color', config[1], 'important');
                enlace.style.setProperty('-webkit-tap-highlight-color', 'transparent', 'important');
                const svg = enlace.querySelector('svg');
                if(svg){ svg.style.setProperty('color', config[1], 'important'); svg.style.setProperty('fill', 'currentColor', 'important'); }
            });
        });
    }

    function agregarFacebookRedesSociales(){
        const href = 'https://facebook.com/lspedia.sign';
        const usuario = '@lspedia.sign';
        const svgFacebook = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.414c0-3.025 1.792-4.697 4.533-4.697 1.313 0 2.686.236 2.686.236v2.971h-1.513c-1.49 0-1.956.931-1.956 1.887v2.262h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073z"/></svg>';
        asegurarEstilosRedesSociales();
        document.querySelectorAll('.stat2-redes-iconos').forEach(function(contenedor){
            if(contenedor.querySelector('.stat2-red-facebook')) return;
            const enlace = document.createElement('a'); enlace.href=href; enlace.target='_blank'; enlace.rel='noopener'; enlace.className='stat2-red-icono stat2-red-facebook'; enlace.title='LSPedia en Facebook '+usuario; enlace.setAttribute('aria-label','Síguenos en Facebook '+usuario); enlace.innerHTML=svgFacebook; contenedor.appendChild(enlace);
        });
        document.querySelectorAll('.footer-redes').forEach(function(contenedor){
            if(contenedor.querySelector('.footer-red-facebook')) return;
            const enlace = document.createElement('a'); enlace.href=href; enlace.target='_blank'; enlace.rel='noopener'; enlace.className='footer-red-icono footer-red-facebook'; enlace.title='LSPedia en Facebook '+usuario; enlace.setAttribute('aria-label','Síguenos en Facebook '+usuario); enlace.innerHTML=svgFacebook; contenedor.appendChild(enlace);
        });
        fijarColoresRedesTarjeta();
    }

    function cargarCss(href){
        if(document.querySelector('link[data-lspedia-modulo="'+href+'"]')) return;
        const link=document.createElement('link'); link.rel='stylesheet'; link.href=href; link.dataset.lspediaModulo=href; document.head.appendChild(link);
    }
    function cargar(src, alTerminar){
        if(document.querySelector('script[data-lspedia-modulo="'+src+'"]')){ if(typeof alTerminar==='function') alTerminar(); return; }
        const s=document.createElement('script'); s.src=src; s.async=false; s.dataset.lspediaModulo=src; if(typeof alTerminar==='function') s.onload=alTerminar; s.onerror=function(){ console.error('No se pudo cargar:',src); if(typeof alTerminar==='function') alTerminar(); }; document.head.appendChild(s);
    }

    function cuandoEstable(fn, timeoutMs){
        if('requestIdleCallback' in window){
            window.requestIdleCallback(fn, { timeout: timeoutMs || 1200 });
        } else {
            setTimeout(fn, 180);
        }
    }

    activarDescubreMezclado();
    activarAutoScrollIndiceDiccionario();
    desactivarAvisoModalVocabulario();
    agregarFacebookRedesSociales();

    // 1. Estilos visuales prioritarios (evitan saltos de diseño / FOUC)
    cargarCss('css/aprendizaje-unificado.css?v=20260916-2');
    cargarCss('css/aprendizaje-colapsable.css?v=20260916-1');
    cargarCss('css/mejoras-maestras.css?v=20260914');
    cargarCss('css/vocabulario-layout.css?v=20261119-1');
    cargarCss('css/modo-oscuro.css?v=20260916-2');
    cargarCss('css/header-responsive-fix.css?v=20261006-1');
    cargarCss('css/buscador-dropdown-premium.css?v=20261006-5');
    cargarCss('css/derivacion-vocabulario.css?v=20261006-2');

    // 2. Módulos esenciales de interfaz inicial
    cargar('js/modo-oscuro.js?v=20261010-tablet-2');
    // Cargamos primero aprendizaje-colapsable.js para que cuando experiencia-vocabulario.js
    // cree la tarjeta "Tu aprendizaje", nazca directamente colapsada sin parpadear ni desaparecer.
    cargar('js/aprendizaje-colapsable.js?v=20260916-1', function(){
        cargar('js/experiencia-vocabulario.js?v=20260916-2');
    });
    cargar('js/buscador-vocabulario-rescate.js?v=20261007-share-fix-2');
    cargar('js/buscador-capas-fix.js?v=20261006-1');
    cargar('js/buscador-movil-focus.js?v=20260925-1');

    // 3. Módulos secundarios diferidos al tiempo libre del navegador para acelerar la carga inicial
    cuandoEstable(function(){
        cargarCss('css/accesibilidad-segura.css?v=20260914-1');
        cargarCss('css/fab-dock-delgado.css?v=20260916-1');
        cargarCss('css/boton-flotante.css?v=20261210-fab-3');
        cargarCss('css/compatibilidad-captura-movil.css?v=20261003-1');
        cargarCss('css/lo-nuevo-premium.css?v=20261010-reloj-1');
        cargarCss('css/social-invitacion.css?v=20261221-canal');
        cargarCss('css/detalles-3d.css?v=20261007-nav-1');

        const movilLigero = window.matchMedia('(max-width: 1199.98px), (pointer: coarse)').matches;
        if(!movilLigero){
            cargarCss('css/profundidad-3d.css?v=20261003-3');
            cargarCss('css/microinteracciones-3d.css?v=20261007-light-1');
            cargar('js/profundidad-3d.js?v=20261003-3');
            cargar('js/microinteracciones-3d.js?v=20261003-2');
        }

        cargar('js/categorias-compartir.js?v=20260915d');
        cargar('js/mi-lspedia-secciones.js?v=20261119-1');
        cargar('js/social-invitacion.js?v=20261221-canal');
        cargar('js/boton-flotante.js?v=20261210-fab-3');
        cargar('js/youtube-diagnostico.js?v=20260916-1');

        function cargarMejorasConCore(){
            cargar('js/accesibilidad-segura.js?v=20261113-1');
            cargar('js/seo-institucional.js?v=20261119-1');
            cargar('js/juegos-banco-compartido.js?v=20261007-light-1');
            cargar('js/a-z-movil.js?v=20260914');
        }
        if(window.LSPediaCore) cargarMejorasConCore(); else cargar('js/lspedia-core.js?v=20261003-mision-2', cargarMejorasConCore);

        cargar('js/optimizacion-errores.js?v=20260914-1', function(){
            cargar('js/rendimiento-movil.js?v=20261007-light-1', function(){
                cargar('js/mejoras-producto-base.js?v=20261119-3', function(){
                    cargar('js/lo-nuevo.js?v=20261119-1');
                    cargar('js/i18n.js?v=20261210-apoyo-7', function(){
                        cargar('js/i18n-restaurar.js?v=20261003-mision-2', function(){
                            cargar('js/i18n-auto.js?v=20260925-3', function(){
                                cargar('js/i18n-nosotros.js?v=20261024-textos-1', function(){
                                    cargar('js/i18n-completo.js?v=20261230-perfil-aula', function(){
                                        agregarFacebookRedesSociales();
                                        cargar('js/buscador-visual.js?v=20260914');
                                    });
                                });
                            });
                        });
                    });
                });
            });
        });
    }, 1000);
})();
/* Descubre: deslizar la tarjeta a los lados cambia de palabra (ayer / hoy).
   Usa los mismos botones de la tarjeta, así que respeta lo que ya hacen. */
(function(){
    'use strict';
    var inicio = null;
    function tarjeta(evento){
        return evento.target && evento.target.closest ? evento.target.closest('#senalDelDia .dia-rect-card') : null;
    }
    document.addEventListener('touchstart', function(evento){
        var t = evento.touches && evento.touches[0];
        if(!t || evento.touches.length > 1 || !tarjeta(evento)){ inicio = null; return; }
        inicio = { x: t.clientX, y: t.clientY, t: Date.now() };
    }, { passive: true });
    document.addEventListener('touchend', function(evento){
        if(!inicio) return;
        var t = evento.changedTouches && evento.changedTouches[0];
        var origen = inicio; inicio = null;
        if(!t) return;
        var dx = t.clientX - origen.x, dy = t.clientY - origen.y;
        if(Math.abs(dx) < 36 || Math.abs(dx) < Math.abs(dy) * 1.4 || Date.now() - origen.t > 800) return;
        var id = dx > 0 ? 'btnSenalAnterior' : 'btnSenalSiguiente';
        var boton = document.getElementById(id);
        var card = document.querySelector('#senalDelDia .dia-rect-card');
        if(!boton || !card || boton.classList.contains('d-none')) return;
        boton.click();
        card.classList.remove('dia-desliza-der', 'dia-desliza-izq');
        void card.offsetWidth;
        card.classList.add(dx > 0 ? 'dia-desliza-der' : 'dia-desliza-izq');
    }, { passive: true });
    document.addEventListener('touchcancel', function(){ inicio = null; }, { passive: true });
})();
