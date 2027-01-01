/* ============================================================
   LSPedia - carga bajo demanda de módulos pesados (Fase 1)
   ------------------------------------------------------------
   Objetivos:
   - No descargar Alfabetización, Matemáticas, Oraciones ni Subtítulos
     durante la apertura normal del Diccionario/Vocabulario.
   - Cargar cada módulo justo antes de que el usuario lo necesite.
   - Mantener compatibles las URLs directas a Herramientas/Jugar.
   - Aplicar lazy/async a medios no críticos, incluidos los que se crean
     dinámicamente después de cargar la página.
   ============================================================ */
(function () {
    'use strict';

    // Descargar los estilos de juegos a baja prioridad sin bloquear el primer pintado.
    const estilosJuegos = document.getElementById('estilosJuegos');
    if (estilosJuegos) estilosJuegos.media = 'all';

    const VERSION = '20261119-1';
    const modulos = {
        alfabetizacion: {
            js: 'js/alfabetizacion.js?v=' + VERSION,
            css: 'css/alfabetizacion.css?v=' + VERSION,
            global: 'AlfabetizacionV2'
        },
        matematicas: {
            js: 'js/matematicas.js?v=' + VERSION,
            css: 'css/matematicas.css?v=' + VERSION,
            global: 'MatematicasV2'
        },
        oraciones: {
            js: 'js/oraciones.js?v=20261119-1',
            css: null,
            global: 'OracionesV2'
        },
        subtitulos: {
            js: 'js/subtitulos.js?v=20260926-1',
            css: 'css/subtitulos.css?v=20260926-1',
            global: 'SubtitulosV2'
        },
        quiz: {
            js: 'js/quiz.js?v=20270101-7',
            css: 'css/quiz.css?v=20270101-7',
            global: 'QuizV2'
        }
    };

    const promesas = new Map();
    let repeticionProgramatica = false;
    let promesaCore = null;

    // ---------------------------------------------------------
    // AISLAMIENTO VISUAL DE SECCIONES
    // ---------------------------------------------------------
    // "Descubre" se muestra en Vocabulario y en Diccionario (alterna palabras
    // de ambas fuentes). Fuera de ellas (Recursos y Sobre nosotros) permanece
    // oculto.
    // script.js tiene una red de seguridad que, si palabras.json tarda o
    // falla, convierte esa tarjeta en "No se pudo cargar / Sin conexión".
    // Antes esa red podía ejecutarse mientras el usuario estaba dentro de
    // Recursos y volver a mostrar la tarjeta encima del menú al salir de
    // Alfabeto y números. Esta clase actúa como última barrera visual: aunque
    // otro código intente cambiar el style inline de #senalDelDia, fuera de
    // Vocabulario y Diccionario permanece oculto mediante !important.
    const CLASE_SIN_DESCUBRE = 'lsp-vista-sin-descubre';

    function vistaDebeOcultarDescubre() {
        let vista = '';
        try {
            vista = String(new URLSearchParams(window.location.search).get('vista') || '').toLowerCase();
        } catch (_e) {}

        if (
            vista === 'nosotros' ||
            vista === 'diccionario' ||
            vista.indexOf('herramientas') === 0
        ) return true;

        // Respaldo para navegación sin recarga: script.js marca el botón
        // superior activo aunque esté oculto en móvil.
        const ids = ['btnInicio', 'btnHerramientas', 'btnSobreNosotros'];
        return ids.some((id) => {
            const boton = document.getElementById(id);
            return !!(boton && boton.classList.contains('active'));
        });
    }

    function sincronizarAislamientoDescubre() {
        document.documentElement.classList.toggle(
            CLASE_SIN_DESCUBRE,
            vistaDebeOcultarDescubre()
        );
    }

    function instalarAislamientoDescubre() {
        if (!document.getElementById('lspedia-aislamiento-descubre')) {
            const style = document.createElement('style');
            style.id = 'lspedia-aislamiento-descubre';
            style.textContent =
                'html.' + CLASE_SIN_DESCUBRE + ' #senalDelDia{' +
                'display:none!important;' +
                '}';
            document.head.appendChild(style);
        }

        sincronizarAislamientoDescubre();

        // La navegación de LSPedia usa history.pushState/replaceState, que no
        // dispara popstate. Después de cada interacción dejamos que script.js
        // termine de actualizar la URL/botón activo y sincronizamos una vez.
        document.addEventListener('click', () => {
            setTimeout(sincronizarAislamientoDescubre, 0);
        });
        window.addEventListener('popstate', () => {
            setTimeout(sincronizarAislamientoDescubre, 0);
        });
        window.addEventListener('pageshow', sincronizarAislamientoDescubre);
    }

    instalarAislamientoDescubre();

    function yaCargado(nombre) {
        const cfg = modulos[nombre];
        return !!(cfg && cfg.global && window[cfg.global]);
    }

    function cargarCss(url) {
        if (!url) return Promise.resolve();
        const existente = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
            .find(link => String(link.href || '').includes(url.split('?')[0]));
        if (existente) return Promise.resolve();

        return new Promise((resolve) => {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = url;
            link.dataset.lspediaLazy = '1';
            link.onload = () => resolve();
            link.onerror = () => {
                link.remove();
                console.warn('[LSPedia rendimiento] No se pudo cargar', url);
                resolve();
            };
            document.head.appendChild(link);
        });
    }

    function cargarScript(url, globalEsperado) {
        if (globalEsperado && window[globalEsperado]) return Promise.resolve();
        return new Promise((resolve, reject) => {
            const existente = Array.from(document.scripts)
                .find(script => String(script.src || '').includes(url.split('?')[0]));
            if (existente) {
                if (globalEsperado && window[globalEsperado]) resolve();
                else {
                    existente.addEventListener('load', resolve, { once: true });
                    existente.addEventListener('error', () => {
                        existente.remove();
                        reject(new Error('No se pudo cargar ' + url));
                    }, { once: true });
                }
                return;
            }

            const script = document.createElement('script');
            script.src = url;
            script.async = true;
            script.dataset.lspediaLazy = '1';
            script.onload = () => resolve();
            script.onerror = () => {
                script.remove();
                reject(new Error('No se pudo cargar ' + url));
            };
            document.head.appendChild(script);
        });
    }

    // El núcleo de seguridad/utilidades ya existía, pero no estaba incluido
    // explícitamente en index.html. Lo activamos desde este cargador, que se
    // ejecuta antes de script.js, para que la protección de URLs dinámicas,
    // identidad oficial y utilidades comunes estén disponibles en toda la app.
    function asegurarCore() {
        if (window.LSPediaCore) return Promise.resolve();
        if (promesaCore) return promesaCore;
        promesaCore = cargarScript('js/lspedia-core.js?v=20261008-catalogo-2', 'LSPediaCore')
            .catch((error) => {
                promesaCore = null;
                console.error('[LSPedia seguridad] No se pudo activar el núcleo seguro.', error);
                throw error;
            });
        return promesaCore;
    }

    // Hoja ligera de ajustes visuales del Vocabulario y componentes compartidos.
    // Se carga aquí para que sus reglas queden después de estilos.css y puedan
    // mejorar, entre otros elementos, el botón Compartir de las categorías.
    cargarCss('css/vocabulario-layout.css?v=20261119-1');

    // Iniciar cuanto antes. Si falla la red, no bloqueamos el resto de la web;
    // el Service Worker también conserva este archivo para uso offline.
    asegurarCore().catch(() => {});

    function cargar(nombre) {
        if (!modulos[nombre]) return Promise.resolve();
        if (yaCargado(nombre)) return Promise.resolve();
        if (promesas.has(nombre)) return promesas.get(nombre);

        const cfg = modulos[nombre];
        const promesa = asegurarCore()
            .catch(() => {})
            .then(() => cargarCss(cfg.css))
            .then(() => cargarScript(cfg.js, cfg.global))
            .catch((error) => {
                promesas.delete(nombre);
                console.error('[LSPedia rendimiento]', error);
                throw error;
            });
        promesas.set(nombre, promesa);
        return promesa;
    }

    function cargarVarios(nombres) {
        return Promise.all(nombres.map(cargar));
    }

    // En escritorio Herramientas muestra sus módulos de forma conjunta.
    // En móvil se conserva el selector y solo se descarga el módulo elegido.
    function modulosParaBoton(id) {
        const escritorio = window.matchMedia('(min-width: 1200px)').matches;
        switch (id) {
            case 'btnHerramientas':
                return escritorio ? ['subtitulos', 'alfabetizacion'] : [];
            case 'btnHerrMovilSubtitulos':
                return ['subtitulos'];
            case 'btnHerrMovilAlfabetizacion':
                return ['alfabetizacion'];
            case 'btnMenuJuegoCompletar':
            case 'btnMenuJuegoUnir':
                return ['alfabetizacion'];
            case 'btnMenuJuegoMatematicas':
                return ['matematicas'];
            case 'btnMenuJuegoOraciones':
                return ['oraciones'];
            case 'btnMenuJuegoQuiz':
                return ['quiz'];
            default:
                return [];
        }
    }

    const SELECTOR_ENTRADAS = [
        '#btnHerramientas',
        '#btnHerrMovilSubtitulos',
        '#btnHerrMovilAlfabetizacion',
        '#btnMenuJuegoCompletar',
        '#btnMenuJuegoUnir',
        '#btnMenuJuegoMatematicas',
        '#btnMenuJuegoOraciones',
        '#btnMenuJuegoQuiz'
    ].join(',');

    // Interceptamos el primer clic ANTES que los listeners de script.js.
    // Una vez descargado el módulo, repetimos el mismo clic y el flujo
    // original de LSPedia continúa sin duplicar lógica de navegación.
    document.addEventListener('click', async (evento) => {
        if (repeticionProgramatica) return;
        const boton = evento.target && evento.target.closest
            ? evento.target.closest(SELECTOR_ENTRADAS)
            : null;
        if (!boton) return;

        document.getElementById('lsp-error-modulo')?.remove();
        const necesarios = modulosParaBoton(boton.id).filter(nombre => !yaCargado(nombre));
        if (!necesarios.length) return;

        evento.preventDefault();
        evento.stopPropagation();
        if (typeof evento.stopImmediatePropagation === 'function') evento.stopImmediatePropagation();

        if (boton.getAttribute('aria-busy') === 'true') return;
        boton.setAttribute('aria-busy', 'true');
        try {
            await cargarVarios(necesarios);
            repeticionProgramatica = true;
            boton.click();
        } catch (_error) {
            if (boton.isConnected) {
                document.getElementById('lsp-error-modulo')?.remove();
                const aviso = document.createElement('p');
                aviso.id = 'lsp-error-modulo';
                aviso.setAttribute('role', 'alert');
                aviso.textContent = 'No se pudo cargar el recurso. Revisa tu conexión y vuelve a pulsar el botón.';
                boton.after(aviso);
            }
        } finally {
            repeticionProgramatica = false;
            boton.removeAttribute('aria-busy');
        }
    }, true);

    // Empieza la descarga un poco antes del clic cuando hay hover o toque.
    function anticipar(evento) {
        const boton = evento.target && evento.target.closest
            ? evento.target.closest(SELECTOR_ENTRADAS)
            : null;
        if (!boton) return;
        modulosParaBoton(boton.id).forEach(nombre => {
            cargar(nombre).catch(() => {});
        });
    }
    document.addEventListener('pointerover', anticipar, { passive: true, capture: true });
    document.addEventListener('touchstart', anticipar, { passive: true, capture: true });

    // Para enlaces directos (por ejemplo ?vista=herramientas-subtitulos),
    // arrancamos la descarga inmediatamente, antes de que palabras.json
    // termine de llegar y el router intente restaurar la vista.
    (function precargarSegunUrl() {
        const params = new URLSearchParams(window.location.search);
        const vista = params.get('vista') || '';
        const juego = params.get('juego') || '';
        const necesarios = [];

        if (vista === 'herramientas-subtitulos') necesarios.push('subtitulos');
        if (vista === 'herramientas-alfabetizacion') necesarios.push('alfabetizacion');
        if (vista === 'herramientas' && window.matchMedia('(min-width: 1200px)').matches) {
            necesarios.push('subtitulos', 'alfabetizacion');
        }
        if (vista === 'herramientas-jugar') {
            if (juego === 'completar' || juego === 'unir') necesarios.push('alfabetizacion');
            if (juego === 'matematicas') necesarios.push('matematicas');
            if (juego === 'oraciones') necesarios.push('oraciones');
            if (juego === 'quiz') necesarios.push('quiz');
        }

        if (necesarios.length) cargarVarios([...new Set(necesarios)]).catch(() => {});
    })();

    // Medios no críticos: las imágenes creadas por las fichas/categorías
    // se decodifican fuera del hilo principal y, cuando están lejos del
    // primer viewport, se dejan para cuando el usuario se acerque a ellas.
    function optimizarImagen(img) {
        if (!(img instanceof HTMLImageElement)) return;
        if (!img.hasAttribute('decoding')) img.decoding = 'async';
        if (img.hasAttribute('loading')) return;

        const critica = img.closest('nav, .navbar, #splashScreen, #senalDelDia, .dia-rect-card');
        if (critica) return;

        let lejos = true;
        try {
            const rect = img.getBoundingClientRect();
            lejos = rect.top > window.innerHeight * 1.25 || rect.bottom < -200;
        } catch (_e) {}

        if (lejos) {
            img.loading = 'lazy';
            try { img.fetchPriority = 'low'; } catch (_e) {}
        }
    }

    function optimizarNodo(nodo) {
        if (!nodo || nodo.nodeType !== 1) return;
        if (nodo.matches && nodo.matches('img')) optimizarImagen(nodo);
        if (nodo.querySelectorAll) nodo.querySelectorAll('img').forEach(optimizarImagen);
    }

    function prepararAvatar() {
        const video = document.querySelector('#colAvatarHero video');
        const fuente = video?.querySelector('source[data-src]');
        if (!fuente) return;
        const movimiento = window.matchMedia('(prefers-reduced-motion: reduce)');
        let visible = false;
        function actualizar() {
            if (!visible || document.hidden || movimiento.matches || navigator.connection?.saveData) {
                if (!video.paused) video.pause();
                return;
            }
            if (!fuente.hasAttribute('src')) {
                fuente.src = fuente.dataset.src;
                video.load();
            }
            video.play()?.catch(() => {});
        }
        if ('IntersectionObserver' in window) {
            const observador = new IntersectionObserver(entradas => {
                visible = entradas[entradas.length - 1].isIntersecting;
                actualizar();
            });
            observador.observe(video);
        } else {
            visible = true;
            actualizar();
        }
        document.addEventListener('visibilitychange', actualizar);
        movimiento.addEventListener?.('change', actualizar);
    }

    function iniciarOptimizacionMedios() {
        prepararAvatar();
        document.querySelectorAll('img').forEach(optimizarImagen);
        if ('MutationObserver' in window) {
            const observer = new MutationObserver((cambios) => {
                cambios.forEach(cambio => cambio.addedNodes.forEach(optimizarNodo));
            });
            observer.observe(document.body, { childList: true, subtree: true });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', iniciarOptimizacionMedios, { once: true });
    } else {
        iniciarOptimizacionMedios();
    }

    window.LSPediaModulos = Object.freeze({ cargar, cargarVarios, yaCargado });
})();


// La configuración del publicador controla la disponibilidad independientemente del filtro.
(function instalarFiltrosJuegos(){
    const menu = document.getElementById('quizMenuJuegos');
    const barra = menu?.querySelector('.practica-filtros');
    if (!barra) return;
    const tarjetas = [...menu.querySelectorAll('[data-practica]')];
    const filtros = [...barra.querySelectorAll('[data-grupo]')];
    function filtrar(grupo) {
        for (const boton of filtros) boton.setAttribute('aria-pressed', String(boton.dataset.grupo === grupo));
        for (const tarjeta of tarjetas) {
            const mostrar = grupo === 'todos' || tarjeta.dataset.practica.split(' ').includes(grupo);
            tarjeta.classList.toggle('fuera-de-grupo', !mostrar);
        }
    }
    for (const boton of filtros) boton.addEventListener('click', () => filtrar(boton.dataset.grupo));
    barra.hidden = false;
})();
