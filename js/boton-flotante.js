/* ==========================================================
   BotonFlotante — Pelota flotante arrastrable + animación spinner
   Adaptado a #fabMenuAccesos de LSPedia (escritorio, tablet y móvil):
     - Mueve todo el conjunto (#fabMenuAccesos) junto con el botón
       para que el menú de redes y apoyo salga siempre desde la pelota.
     - Invierte automáticamente el despliegue hacia abajo si la pelota
       se arrastra a la parte superior de la pantalla.
     - Guarda posiciones independientes para móvil y escritorio.
     - Al tocar (sin arrastrar), activa el spinner luminoso de 3 aspas
       y abre/cierra los accesos. Al arrastrar, mueve sin activar clic.
   ========================================================== */
(function () {
    'use strict';

    if (window.BotonFlotante && window.__LSPEDIA_BOTON_FLOTANTE_ACTIVO__) return;
    window.__LSPEDIA_BOTON_FLOTANTE_ACTIVO__ = true;

    var CLAVE_POS_MOVIL = 'lspedia_boton_flotante_pos_movil_v1';
    var CLAVE_POS_WEB = 'lspedia_boton_flotante_pos_web_v1';

    var DEFECTO = {
        selector: '[data-boton-flotante]',
        margen: 10,
        umbralArrastre: 7,
        retrasoAccion: 150,
        imantarALosLados: false,
        recordarPosicion: true,
        margenInicialInferiorMovil: 96,
        margenInicialLateralMovil: 14,
        margenInicialInferiorWeb: 30,
        margenInicialLateralWeb: 26,
        vibrar: true
    };

    var DURACION_ANIMACION = 1180;
    var est = null;

    function lsLeer(k) {
        try { return window.localStorage.getItem(k); } catch (_e) { return null; }
    }
    function lsGuardar(k, v) {
        try { window.localStorage.setItem(k, v); } catch (_e) {}
    }
    function acotar(v, a, b) {
        return Math.min(b, Math.max(a, v));
    }
    function redondear(n) {
        return Math.round(n * 10000) / 10000;
    }
    function esVistaMovil() {
        return (window.innerWidth || document.documentElement.clientWidth || 1024) < 992;
    }
    function clavePosicionActual() {
        return esVistaMovil() ? CLAVE_POS_MOVIL : CLAVE_POS_WEB;
    }
    function reducirMovimiento() {
        return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
    function vibrar(ms) {
        if (est && est.cfg.vibrar && navigator.vibrate) {
            try { navigator.vibrate(ms); } catch (_e) {}
        }
    }

    function medirSeguros() {
        var sonda = document.createElement('div');
        sonda.style.cssText =
            'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;' +
            'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) ' +
            'env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
        document.body.appendChild(sonda);
        var cs = window.getComputedStyle(sonda);
        var r = {
            arr: parseFloat(cs.paddingTop) || 0,
            der: parseFloat(cs.paddingRight) || 0,
            aba: parseFloat(cs.paddingBottom) || 0,
            izq: parseFloat(cs.paddingLeft) || 0
        };
        document.body.removeChild(sonda);
        return r;
    }

    function medir() {
        var movil = esVistaMovil();
        var fallback = movil ? 56 : 66;
        est.ancho = est.btn.offsetWidth || est.cont.offsetWidth || fallback;
        est.alto = est.btn.offsetHeight || est.cont.offsetHeight || fallback;
        est.seguros = medirSeguros();
        est.aura.style.width = est.ancho + 'px';
        est.aura.style.height = est.alto + 'px';
    }

    function limites() {
        var m = est.cfg.margen;
        var s = est.seguros;
        var vw = document.documentElement.clientWidth || window.innerWidth || 360;
        var vh = window.innerHeight || document.documentElement.clientHeight || 640;
        var minX = m + s.izq;
        var minY = m + s.arr;
        return {
            vw: vw,
            vh: vh,
            minX: minX,
            minY: minY,
            maxX: Math.max(minX, vw - est.ancho - m - s.der),
            maxY: Math.max(minY, vh - est.alto - m - s.aba)
        };
    }

    function actualizarOrientacionMenu(x, y, vw) {
        var espacioNecesarioArriba = esVistaMovil() ? 305 : 365;
        est.cont.classList.toggle('bf-abrir-abajo', y < espacioNecesarioArriba);
        est.cont.classList.toggle('bf-lado-izq', (x + est.ancho / 2) < (vw / 2));
    }

    function aplicarTransform(x, y) {
        var valor = 'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0)';
        est.cont.style.transform = valor;
        est.aura.style.transform = valor;
    }

    function colocar(x, y, actualizarFraccion) {
        var l = limites();
        x = acotar(x, l.minX, l.maxX);
        y = acotar(y, l.minY, l.maxY);
        est.x = x;
        est.y = y;
        aplicarTransform(x, y);
        actualizarOrientacionMenu(x, y, l.vw);
        if (actualizarFraccion) {
            est.fx = l.maxX > l.minX ? (x - l.minX) / (l.maxX - l.minX) : 1;
            est.fy = l.maxY > l.minY ? (y - l.minY) / (l.maxY - l.minY) : 1;
        }
    }

    function colocarPorDefecto() {
        var l = limites();
        var movil = esVistaMovil();
        var lat = movil ? est.cfg.margenInicialLateralMovil : est.cfg.margenInicialLateralWeb;
        var inf = movil ? est.cfg.margenInicialInferiorMovil : est.cfg.margenInicialInferiorWeb;
        colocar(l.vw - est.ancho - lat - est.seguros.der, l.vh - est.alto - inf - est.seguros.aba, true);
    }

    function colocarPorFraccion() {
        var l = limites();
        colocar(
            l.minX + est.fx * (l.maxX - l.minX),
            l.minY + est.fy * (l.maxY - l.minY),
            false
        );
    }

    function guardar() {
        if (!est.cfg.recordarPosicion) return;
        lsGuardar(clavePosicionActual(), JSON.stringify({
            fx: redondear(est.fx),
            fy: redondear(est.fy)
        }));
    }

    function leerGuardado() {
        if (!est.cfg.recordarPosicion) return null;
        var crudo = lsLeer(clavePosicionActual());
        if (!crudo) return null;
        try {
            var p = JSON.parse(crudo);
            if (typeof p.fx === 'number' && typeof p.fy === 'number' &&
                p.fx >= 0 && p.fx <= 1 && p.fy >= 0 && p.fy <= 1) return p;
        } catch (_e) {}
        return null;
    }

    function posicionarSegunModo() {
        medir();
        var guardada = leerGuardado();
        if (guardada) {
            est.fx = guardada.fx;
            est.fy = guardada.fy;
            colocarPorFraccion();
        } else {
            colocarPorDefecto();
        }
    }

    function imantar() {
        var l = limites();
        var destinoX = (est.x + est.ancho / 2 < l.vw / 2) ? l.minX : l.maxX;
        est.cont.classList.add('bf-asentando');
        est.aura.classList.add('bf-asentando');
        colocar(destinoX, est.y, true);
        clearTimeout(est.tAsentar);
        est.tAsentar = setTimeout(function () {
            if (!est) return;
            est.cont.classList.remove('bf-asentando');
            est.aura.classList.remove('bf-asentando');
        }, 540);
    }

    function animar() {
        if (!est) return;
        est.btn.classList.remove('bf-girando');
        est.aura.classList.remove('bf-corriendo');
        void est.btn.offsetWidth;
        est.btn.classList.add('bf-girando');
        est.aura.classList.add('bf-corriendo');
        clearTimeout(est.tAnim);
        est.tAnim = setTimeout(function () {
            if (!est) return;
            est.btn.classList.remove('bf-girando');
            est.aura.classList.remove('bf-corriendo');
        }, DURACION_ANIMACION);
    }

    function cerrarMenuSiAbierto() {
        if (!est || !est.cont.classList.contains('fab-menu-abierto')) return;
        est.cont.classList.remove('fab-menu-abierto');
        est.btn.setAttribute('aria-expanded', 'false');
        var icono = document.getElementById('fabMenuToggleIcono');
        if (icono) icono.textContent = '🤟🏻';
        lsGuardar('lspedia_fab_menu_abierto', '0');
    }

    function alPresionarFuera(e) {
        if (!est || !est.cont.classList.contains('fab-menu-abierto')) return;
        if (est.cont.contains(e.target)) return;
        cerrarMenuSiAbierto();
    }

    function alPresionar(e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (est.activo) return;
        clearTimeout(est.tSuelta);
        est.activo = true;
        est.arrastrado = false;
        est.pid = e.pointerId;
        var r = est.btn.getBoundingClientRect();
        est.dx = e.clientX - r.left;
        est.dy = e.clientY - r.top;
        est.x0 = e.clientX;
        est.y0 = e.clientY;
        medir();
        est.btn.classList.add('bf-presionado');
        try { est.btn.setPointerCapture(e.pointerId); } catch (_err) {}
    }

    function alMover(e) {
        if (!est.activo || e.pointerId !== est.pid) return;
        if (!est.arrastrado) {
            if (Math.hypot(e.clientX - est.x0, e.clientY - est.y0) < est.cfg.umbralArrastre) return;
            est.arrastrado = true;
            est.cont.classList.remove('bf-asentando');
            est.aura.classList.remove('bf-asentando');
            est.btn.classList.add('bf-arrastrando');
            est.aura.classList.add('bf-activo');
            vibrar(8);
        }
        if (e.cancelable) e.preventDefault();
        est.objX = e.clientX - est.dx;
        est.objY = e.clientY - est.dy;
        if (!est.raf) {
            est.raf = requestAnimationFrame(function () {
                if (!est) return;
                est.raf = 0;
                colocar(est.objX, est.objY, true);
            });
        }
    }

    function alSoltar(e) {
        if (!est.activo) return;
        if (e && e.pointerId !== undefined && e.pointerId !== est.pid) return;
        est.activo = false;
        try { est.btn.releasePointerCapture(est.pid); } catch (_err) {}
        est.btn.classList.remove('bf-presionado', 'bf-arrastrando');
        est.aura.classList.remove('bf-activo');

        if (est.arrastrado) {
            if (est.raf) {
                cancelAnimationFrame(est.raf);
                est.raf = 0;
                colocar(est.objX, est.objY, true);
            }
            if (est.cfg.imantarALosLados) imantar();
            guardar();
            vibrar(5);
            clearTimeout(est.tSuelta);
            est.tSuelta = setTimeout(function () {
                if (est) est.arrastrado = false;
            }, 350);
        }
    }

    function alClick(e) {
        if (!est || !est.btn.contains(e.target)) return;

        if (est.arrastrado) {
            e.preventDefault();
            e.stopImmediatePropagation();
            return;
        }
        if (est.reenviando) return;

        animar();
        vibrar(12);

        var retraso = reducirMovimiento() ? 0 : est.cfg.retrasoAccion;
        if (retraso > 0) {
            e.preventDefault();
            e.stopImmediatePropagation();
            clearTimeout(est.tAccion);
            est.tAccion = setTimeout(function () {
                if (!est) return;
                est.reenviando = true;
                try { est.btn.click(); } finally { est.reenviando = false; }
            }, retraso);
        }
    }

    function alRedimensionar() {
        if (!est) return;
        var modoMovilAhora = esVistaMovil();
        if (modoMovilAhora !== est.modoMovil) {
            est.modoMovil = modoMovilAhora;
            posicionarSegunModo();
            return;
        }
        medir();
        colocarPorFraccion();
    }

    function iniciar(config) {
        if (est) salir();

        var cfg = {};
        var k;
        for (k in DEFECTO) cfg[k] = DEFECTO[k];
        if (typeof config === 'string') {
            cfg.selector = config;
        } else if (config) {
            for (k in config) cfg[k] = config[k];
        }

        var btn = document.querySelector(cfg.selector);
        if (!btn) return false;

        var cont = btn.closest('.fab-menu') || btn;

        var capaAura = document.createElement('div');
        capaAura.className = 'bf-aura-capa';
        capaAura.setAttribute('aria-hidden', 'true');

        var aura = document.createElement('div');
        aura.className = 'bf-aura';
        aura.innerHTML = '<i class="bf-glow"></i><i class="bf-onda"></i><i class="bf-onda bf-onda-2"></i><i class="bf-orbita"></i><i class="bf-arco"></i>';
        capaAura.appendChild(aura);
        document.body.appendChild(capaAura);

        est = {
            cfg: cfg,
            btn: btn,
            cont: cont,
            capaAura: capaAura,
            aura: aura,
            modoMovil: esVistaMovil(),
            ancho: 0,
            alto: 0,
            seguros: { arr: 0, der: 0, aba: 0, izq: 0 },
            x: 0,
            y: 0,
            fx: 1,
            fy: 1,
            activo: false,
            arrastrado: false,
            reenviando: false,
            pid: null,
            dx: 0,
            dy: 0,
            x0: 0,
            y0: 0,
            objX: 0,
            objY: 0,
            raf: 0,
            tAnim: 0,
            tAccion: 0,
            tSuelta: 0,
            tAsentar: 0
        };

        cont.classList.add('bf-contenedor');
        btn.classList.add('bf-boton');

        // En celular conviene iniciar con la pelota cerrada para no cubrir contenido al entrar
        if (est.modoMovil && cont.classList.contains('fab-menu-abierto')) {
            cerrarMenuSiAbierto();
        }

        posicionarSegunModo();

        // Si la hoja CSS aún está terminando de cargar, reajustar medidas apenas aplique
        var linkCss = document.querySelector('link[href*="boton-flotante.css"]');
        if (linkCss && !linkCss.sheet) {
            linkCss.addEventListener('load', function () {
                if (est) posicionarSegunModo();
            }, { once: true });
        }
        requestAnimationFrame(function () {
            if (est) posicionarSegunModo();
        });

        est.onDown = alPresionar;
        est.onMove = alMover;
        est.onUp = alSoltar;
        est.onFuera = alPresionarFuera;
        btn.addEventListener('pointerdown', est.onDown);
        btn.addEventListener('pointermove', est.onMove);
        btn.addEventListener('pointerup', est.onUp);
        btn.addEventListener('pointercancel', est.onUp);
        btn.addEventListener('lostpointercapture', est.onUp);
        btn.addEventListener('contextmenu', est.onCtx = function (e) { e.preventDefault(); });
        document.addEventListener('pointerdown', est.onFuera, true);
        window.addEventListener('click', alClick, true);
        window.addEventListener('resize', alRedimensionar);
        window.addEventListener('orientationchange', alRedimensionar);

        return true;
    }

    function salir() {
        if (!est) return;
        var b = est.btn;
        b.removeEventListener('pointerdown', est.onDown);
        b.removeEventListener('pointermove', est.onMove);
        b.removeEventListener('pointerup', est.onUp);
        b.removeEventListener('pointercancel', est.onUp);
        b.removeEventListener('lostpointercapture', est.onUp);
        b.removeEventListener('contextmenu', est.onCtx);
        document.removeEventListener('pointerdown', est.onFuera, true);
        window.removeEventListener('click', alClick, true);
        window.removeEventListener('resize', alRedimensionar);
        window.removeEventListener('orientationchange', alRedimensionar);
        clearTimeout(est.tAnim);
        clearTimeout(est.tAccion);
        clearTimeout(est.tSuelta);
        clearTimeout(est.tAsentar);
        if (est.raf) cancelAnimationFrame(est.raf);
        b.classList.remove('bf-boton', 'bf-presionado', 'bf-arrastrando', 'bf-girando');
        est.cont.classList.remove('bf-contenedor', 'bf-asentando', 'bf-abrir-abajo', 'bf-lado-izq');
        est.cont.style.transform = '';
        if (est.capaAura.parentNode) est.capaAura.parentNode.removeChild(est.capaAura);
        est = null;
    }

    window.BotonFlotante = { iniciar: iniciar, salir: salir, animar: animar };

    function auto() {
        if (document.querySelector(DEFECTO.selector)) iniciar();
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', auto, { once: true });
    } else {
        auto();
    }
})();
