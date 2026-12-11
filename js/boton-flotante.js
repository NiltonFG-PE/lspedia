/* ==========================================================
   BotonFlotante — Pelota flotante con física de rebote + spinner orbital
   Adaptado a #fabMenuAccesos de LSPedia (escritorio, tablet y móvil):
     - Seguimiento 1:1 instantáneo al arrastrar (cero retraso).
     - Si se lanza con fuerza, sale disparada con inercia y rebota
       elásticamente contra las 4 paredes de la ventana.
     - Al tocar, los 5 botones interiores salen girando en círculo
       como un spinner alrededor de la pelota antes de alinearse en fila.
   ========================================================== */
(function () {
    'use strict';

    if (window.BotonFlotante && window.__LSPEDIA_BOTON_FLOTANTE_ACTIVO__) return;
    window.__LSPEDIA_BOTON_FLOTANTE_ACTIVO__ = true;

    var CLAVE_POS_MOVIL = 'lspedia_boton_flotante_pos_movil_v2';
    var CLAVE_POS_WEB = 'lspedia_boton_flotante_pos_web_v1';

    var DEFECTO = {
        selector: '[data-boton-flotante]',
        margen: 10,
        umbralArrastre: 6,
        imantarALosLados: false,
        recordarPosicion: true,
        margenInicialInferiorMovil: 14,
        margenInicialLateralMovil: 14,
        margenInicialInferiorWeb: 30,
        margenInicialLateralWeb: 26,
        restitucionRebote: 0.78,
        friccionPorSegundo: 0.17,
        velocidadMinLanzamiento: 160,
        velocidadMaxLanzamiento: 3300,
        vibrar: true
    };

    var DURACION_ANIMACION = 1180;
    var DURACION_ORBITA_ITEMS = 820;
    var est = null;

    function ahoraMs() {
        return (window.performance && performance.now) ? performance.now() : Date.now();
    }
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
        var fallback = movil ? 58 : 66;
        est.ancho = est.btn.offsetWidth || est.cont.offsetWidth || fallback;
        est.alto = est.btn.offsetHeight || est.cont.offsetHeight || fallback;
        est.seguros = medirSeguros();
        est.aura.style.width = est.ancho + 'px';
        est.aura.style.height = est.alto + 'px';
    }

    function pisoBarraMovil() {
        var nav = document.getElementById('mobileBottomNav');
        if (!nav) return 0;
        var cs = window.getComputedStyle(nav);
        if (!cs || cs.display === 'none') return 0;
        var altoNav = nav.offsetHeight || 0;
        if (altoNav <= 0) return 0;
        var bottomCss = parseFloat(cs.bottom) || 0;
        return altoNav + Math.max(0, bottomCss) + 16;
    }

    function limites() {
        var m = est.cfg.margen;
        var s = est.seguros;
        var vw = document.documentElement.clientWidth || window.innerWidth || 360;
        var vh = window.innerHeight || document.documentElement.clientHeight || 640;
        var minX = m + s.izq;
        var minY = m + s.arr;
        var reservaAbajo = Math.max(s.aba, pisoBarraMovil());
        return {
            vw: vw,
            vh: vh,
            reservaAbajo: reservaAbajo,
            minX: minX,
            minY: minY,
            maxX: Math.max(minX, vw - est.ancho - m - s.der),
            maxY: Math.max(minY, vh - est.alto - m - reservaAbajo)
        };
    }

    function actualizarOrientacionMenu(x, y, vw) {
        var espacioNecesarioArriba = esVistaMovil() ? 315 : 365;
        est.cont.classList.toggle('bf-abrir-abajo', y < espacioNecesarioArriba);
        est.cont.classList.toggle('bf-lado-izq', (x + est.ancho / 2) < (vw / 2));
    }

    function aplicarTransform(x, y) {
        var valor = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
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
        colocar(l.vw - est.ancho - lat - est.seguros.der, l.vh - est.alto - inf - l.reservaAbajo, true);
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
        }, 500);
    }

    /* ---------- Física de lanzamiento y rebote en paredes ---------- */
    function detenerFisica() {
        if (!est) return;
        if (est.rafFisica) {
            cancelAnimationFrame(est.rafFisica);
            est.rafFisica = 0;
        }
        est.vx = 0;
        est.vy = 0;
        est.btn.classList.remove('bf-rebote-x', 'bf-rebote-y');
        est.aura.classList.remove('bf-choque-onda');
    }

    function animarChoquePared(enX, enY, rapidez) {
        if (!est || reducirMovimiento() || rapidez < 135) return;
        var clase = enX ? 'bf-rebote-x' : 'bf-rebote-y';
        est.btn.classList.remove('bf-rebote-x', 'bf-rebote-y');
        est.aura.classList.remove('bf-choque-onda');
        void est.btn.offsetWidth;
        est.btn.classList.add(clase);
        est.aura.classList.add('bf-choque-onda');
        vibrar(6);
        clearTimeout(est.tRebote);
        est.tRebote = setTimeout(function () {
            if (!est) return;
            est.btn.classList.remove('bf-rebote-x', 'bf-rebote-y');
            est.aura.classList.remove('bf-choque-onda');
        }, 380);
    }

    function lanzarConFisica(vxInicial, vyInicial) {
        if (!est || reducirMovimiento()) {
            if (est && est.cfg.imantarALosLados) imantar();
            if (est) guardar();
            return;
        }
        detenerFisica();
        est.vx = vxInicial;
        est.vy = vyInicial;
        est.aura.classList.add('bf-activo');
        var ultimoT = ahoraMs();
        var restitucion = est.cfg.restitucionRebote;
        var friccionBase = est.cfg.friccionPorSegundo;

        function paso() {
            if (!est) return;
            var ahora = ahoraMs();
            var dt = Math.min(0.034, Math.max(0.001, (ahora - ultimoT) / 1000));
            ultimoT = ahora;

            var l = limites();
            var nx = est.x + est.vx * dt;
            var ny = est.y + est.vy * dt;
            var chocoX = false;
            var chocoY = false;

            if (nx < l.minX) {
                nx = l.minX + (l.minX - nx) * restitucion;
                est.vx = Math.abs(est.vx) * restitucion;
                chocoX = true;
            } else if (nx > l.maxX) {
                nx = l.maxX - (nx - l.maxX) * restitucion;
                est.vx = -Math.abs(est.vx) * restitucion;
                chocoX = true;
            }

            if (ny < l.minY) {
                ny = l.minY + (l.minY - ny) * restitucion;
                est.vy = Math.abs(est.vy) * restitucion;
                chocoY = true;
            } else if (ny > l.maxY) {
                ny = l.maxY - (ny - l.maxY) * restitucion;
                est.vy = -Math.abs(est.vy) * restitucion;
                chocoY = true;
            }

            var amortiguacion = Math.pow(friccionBase, dt);
            est.vx *= amortiguacion;
            est.vy *= amortiguacion;

            colocar(nx, ny, true);

            var rapidez = Math.hypot(est.vx, est.vy);
            if (chocoX || chocoY) {
                animarChoquePared(chocoX, chocoY, rapidez);
            }

            if (rapidez < 30) {
                est.rafFisica = 0;
                est.vx = 0;
                est.vy = 0;
                est.aura.classList.remove('bf-activo');
                if (est.cfg.imantarALosLados) imantar();
                guardar();
                return;
            }

            est.rafFisica = requestAnimationFrame(paso);
        }

        est.rafFisica = requestAnimationFrame(paso);
    }

    /* ---------- Animación spinner del botón principal + botones interiores ---------- */
    function limpiarOrbitaItems() {
        if (!est) return;
        if (est.rafItems) {
            cancelAnimationFrame(est.rafItems);
            est.rafItems = 0;
        }
        est.cont.classList.remove('bf-lista-girando', 'bf-lista-sin-fondo');
        var items = est.cont.querySelectorAll('.fab-item');
        for (var i = 0; i < items.length; i++) {
            items[i].style.transform = '';
            items[i].style.opacity = '';
        }
    }

    function animarSalidaItemsSpinner() {
        if (!est || reducirMovimiento()) return;
        if (!est.cont.classList.contains('fab-menu-abierto')) return;

        limpiarOrbitaItems();
        var nodos = est.cont.querySelectorAll('.fab-item');
        if (!nodos.length) return;

        var items = Array.prototype.slice.call(nodos);
        est.cont.classList.add('bf-lista-girando', 'bf-lista-sin-fondo');

        var rBtn = est.btn.getBoundingClientRect();
        var cxBtn = rBtn.left + rBtn.width / 2;
        var cyBtn = rBtn.top + rBtn.height / 2;

        var vw = document.documentElement.clientWidth || window.innerWidth || 360;
        var vh = window.innerHeight || document.documentElement.clientHeight || 640;
        var radio = esVistaMovil() ? 62 : 76;
        var margenSeguroOrbita = radio + (esVistaMovil() ? 28 : 34);

        var orbCx = acotar(cxBtn, margenSeguroOrbita, Math.max(margenSeguroOrbita, vw - margenSeguroOrbita));
        var orbCy = acotar(cyBtn, margenSeguroOrbita, Math.max(margenSeguroOrbita, vh - margenSeguroOrbita));

        var datos = items.map(function (item, idx) {
            var rItem = item.getBoundingClientRect();
            var cxItem = rItem.left + rItem.width / 2;
            var cyItem = rItem.top + rItem.height / 2;
            return {
                el: item,
                ox: orbCx - cxItem,
                oy: orbCy - cyItem,
                angBase: (idx / items.length) * Math.PI * 2 - Math.PI / 2,
                orden: idx
            };
        });

        var giroTotal = Math.PI * 2 * 1.45;
        var tInicio = ahoraMs();
        var fondoMostrado = false;

        function fotograma() {
            if (!est || !est.cont.classList.contains('fab-menu-abierto')) {
                limpiarOrbitaItems();
                return;
            }

            var t = (ahoraMs() - tInicio) / DURACION_ORBITA_ITEMS;
            if (t >= 1) {
                limpiarOrbitaItems();
                return;
            }

            if (t >= 0.66 && !fondoMostrado) {
                fondoMostrado = true;
                est.cont.classList.remove('bf-lista-sin-fondo');
            }

            for (var i = 0; i < datos.length; i++) {
                var d = datos[i];
                var tx, ty, escala, rot, opacidad;

                if (t < 0.64) {
                    var p1 = t / 0.64;
                    var pRadio = Math.min(1, p1 / 0.28);
                    var easeRadio = 1 - Math.pow(1 - pRadio, 3);
                    var easeGiro = 1 - Math.pow(1 - p1, 1.85);
                    var rActual = radio * easeRadio;
                    var ang = d.angBase + giroTotal * easeGiro;

                    tx = d.ox + rActual * Math.cos(ang);
                    ty = d.oy + rActual * Math.sin(ang);
                    escala = 0.28 + 0.72 * easeRadio;
                    rot = (1 - p1) * 180;
                    opacidad = Math.min(1, p1 * 4.5);
                } else {
                    var desfase = d.orden * 0.032;
                    var duracionTramo = Math.max(0.14, 0.36 - desfase);
                    var p2 = acotar((t - 0.64 - desfase) / duracionTramo, 0, 1);
                    var c1 = 1.32;
                    var c3 = c1 + 1;
                    var easeFila = 1 + c3 * Math.pow(p2 - 1, 3) + c1 * Math.pow(p2 - 1, 2);

                    var angFin = d.angBase + giroTotal;
                    var xOrb = d.ox + radio * Math.cos(angFin);
                    var yOrb = d.oy + radio * Math.sin(angFin);

                    tx = xOrb * (1 - easeFila);
                    ty = yOrb * (1 - easeFila);
                    escala = 1;
                    rot = 0;
                    opacidad = 1;
                }

                d.el.style.opacity = String(opacidad);
                d.el.style.transform =
                    'translate3d(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px,0) ' +
                    'scale(' + escala.toFixed(3) + ')' +
                    (rot ? ' rotate(' + rot.toFixed(1) + 'deg)' : '');
            }

            est.rafItems = requestAnimationFrame(fotograma);
        }

        fotograma();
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
        limpiarOrbitaItems();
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

    /* ---------- Arrastre instantáneo y registro de velocidad ---------- */
    function registrarMuestra(x, y) {
        var t = ahoraMs();
        est.muestras.push({ x: x, y: y, t: t });
        var corte = t - 95;
        while (est.muestras.length > 2 && est.muestras[0].t < corte) {
            est.muestras.shift();
        }
    }

    function calcularVelocidadSalida() {
        var ahora = ahoraMs();
        var validas = [];
        for (var i = 0; i < est.muestras.length; i++) {
            if (ahora - est.muestras[i].t <= 105) validas.push(est.muestras[i]);
        }
        if (validas.length < 2) return { vx: 0, vy: 0, rapidez: 0 };
        var p0 = validas[0];
        var p1 = validas[validas.length - 1];
        var dt = (p1.t - p0.t) / 1000;
        if (dt <= 0.004) return { vx: 0, vy: 0, rapidez: 0 };

        var impulso = 1.22;
        var vx = ((p1.x - p0.x) / dt) * impulso;
        var vy = ((p1.y - p0.y) / dt) * impulso;
        var rapidez = Math.hypot(vx, vy);
        var maxV = est.cfg.velocidadMaxLanzamiento;
        if (rapidez > maxV) {
            var escala = maxV / rapidez;
            vx *= escala;
            vy *= escala;
            rapidez = maxV;
        }
        return { vx: vx, vy: vy, rapidez: rapidez };
    }

    function alPresionar(e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (est.activo) return;
        detenerFisica();
        clearTimeout(est.tSuelta);
        est.activo = true;
        est.arrastrado = false;
        est.pid = e.pointerId;
        var r = est.btn.getBoundingClientRect();
        est.dx = e.clientX - r.left;
        est.dy = e.clientY - r.top;
        est.x0 = e.clientX;
        est.y0 = e.clientY;
        est.muestras = [];
        medir();
        registrarMuestra(est.x, est.y);
        est.btn.classList.add('bf-presionado');
        try { est.btn.setPointerCapture(e.pointerId); } catch (_err) {}
    }

    function alMover(e) {
        if (!est.activo || e.pointerId !== est.pid) return;
        if (!est.arrastrado) {
            if (Math.hypot(e.clientX - est.x0, e.clientY - est.y0) < est.cfg.umbralArrastre) return;
            est.arrastrado = true;
            cerrarMenuSiAbierto();
            est.cont.classList.remove('bf-asentando');
            est.aura.classList.remove('bf-asentando');
            est.btn.classList.remove('bf-girando');
            est.btn.classList.add('bf-arrastrando');
            est.aura.classList.add('bf-activo');
            vibrar(8);
        }
        if (e.cancelable) e.preventDefault();
        colocar(e.clientX - est.dx, e.clientY - est.dy, true);
        registrarMuestra(est.x, est.y);
    }

    function alSoltar(e) {
        if (!est.activo) return;
        if (e && e.pointerId !== undefined && e.pointerId !== est.pid) return;
        est.activo = false;
        try { est.btn.releasePointerCapture(est.pid); } catch (_err) {}
        est.btn.classList.remove('bf-presionado', 'bf-arrastrando');

        if (est.arrastrado) {
            var salida = calcularVelocidadSalida();
            if (salida.rapidez >= est.cfg.velocidadMinLanzamiento) {
                lanzarConFisica(salida.vx, salida.vy);
            } else {
                est.aura.classList.remove('bf-activo');
                if (est.cfg.imantarALosLados) imantar();
                guardar();
                vibrar(5);
            }
            clearTimeout(est.tSuelta);
            est.tSuelta = setTimeout(function () {
                if (est) est.arrastrado = false;
            }, 340);
        } else {
            est.aura.classList.remove('bf-activo');
        }
    }

    function alClick(e) {
        if (!est || !est.btn.contains(e.target)) return;

        if (est.arrastrado) {
            e.preventDefault();
            e.stopImmediatePropagation();
            return;
        }

        var ibaAAbrir = !est.cont.classList.contains('fab-menu-abierto');
        animar();
        vibrar(12);

        if (ibaAAbrir) {
            if (typeof Promise !== 'undefined') {
                Promise.resolve().then(animarSalidaItemsSpinner);
            } else {
                setTimeout(animarSalidaItemsSpinner, 0);
            }
        } else {
            limpiarOrbitaItems();
        }
    }

    function alRedimensionar() {
        if (!est) return;
        detenerFisica();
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
            vx: 0,
            vy: 0,
            muestras: [],
            activo: false,
            arrastrado: false,
            pid: null,
            dx: 0,
            dy: 0,
            x0: 0,
            y0: 0,
            rafFisica: 0,
            rafItems: 0,
            tAnim: 0,
            tSuelta: 0,
            tAsentar: 0,
            tRebote: 0
        };

        cont.classList.add('bf-contenedor');
        btn.classList.add('bf-boton');

        if (est.modoMovil && cont.classList.contains('fab-menu-abierto')) {
            cerrarMenuSiAbierto();
        }

        posicionarSegunModo();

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
        detenerFisica();
        limpiarOrbitaItems();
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
        clearTimeout(est.tSuelta);
        clearTimeout(est.tAsentar);
        clearTimeout(est.tRebote);
        b.classList.remove('bf-boton', 'bf-presionado', 'bf-arrastrando', 'bf-girando', 'bf-rebote-x', 'bf-rebote-y');
        est.cont.classList.remove('bf-contenedor', 'bf-asentando', 'bf-abrir-abajo', 'bf-lado-izq', 'bf-lista-girando', 'bf-lista-sin-fondo');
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
