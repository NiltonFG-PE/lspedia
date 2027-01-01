/* ============================================================
   LSPedia - QUIZ v2 (independiente del diccionario)
   ------------------------------------------------------------
   Este archivo es 100% independiente de script.js y de
   data/palabras.json. Vocabulario y Quiz leen primero el archivo
   local data/vocabulario.json, que se sincroniza automáticamente
   desde la Vocabulario de Google Sheets. El navegador no contiene
   endpoints privados de sincronización: esos quedan fuera del frontend.
   ============================================================ */

const QuizV2 = (function () {

    // ---------------------------------------------------------
    // CONFIGURACIÓN
    // ---------------------------------------------------------
    const CONFIG = {
        // Fuente principal rápida: archivo servido por LSPedia.
        DATA_URL: "data/vocabulario.json",

        // v3 invalida la caché antigua que provenía directamente del Sheet.
        CLAVE_CACHE: "lspedia_quiz_cache_v3",
        DURACION_CACHE_MS: 24 * 60 * 60 * 1000,
        PREGUNTAS_POR_RONDA: 8,
        PARES_MEMORIA_POR_NIVEL: { "Fácil": 6, "Medio": 8, "Difícil": 10, "Todos": 8 },
        TIEMPOS_POR_NIVEL: { "Fácil": 20, "Medio": 15, "Difícil": 10 },
        // Tiempo (ms) que se muestra el feedback (✅/❌) antes de avanzar
        // solo a la siguiente pregunta automáticamente.
        RETRASO_AVANCE_AUTOMATICO_MS: 1400
    };

    // ---------------------------------------------------------
    // ESTADO INTERNO
    // ---------------------------------------------------------
    const estado = {
        banco: [],
        cargando: false,
        nivel: "Todos",
        modo: "5", // 1=Video→Palabra 2=Palabra→Video 3=V/F 4=Memoria 5=Aleatorio
        ronda: { preguntas: [], indice: 0, puntaje: 0, respuestas: [] },
        temporizador: { id: null, restante: 0, total: 0 },
        // Timeout que avanza solo a la siguiente pregunta tras responder
        // (ver programarAvanceAutomatico / cancelarAvanceAutomatico).
        avanceAutomatico: { id: null },
        memoria: { cartas: [], primeraSeleccion: null, bloqueado: false, intentos: 0, aciertos: 0, inicio: 0, cronoId: null },
        audioCtx: null
    };

    // ---------------------------------------------------------
    // ESTADO DEL REPRODUCTOR DE VIDEO (Modo 1: Video → Palabra)
    // ---------------------------------------------------------
    const estadoVideo = {
        player: null,
        apiListo: false,
        videoIdPendiente: null,
        velocidades: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2],
        velocidadIndex: 3 // 1x
    };

    // Encadenamos con el callback global que ya usa script.js para el
    // reproductor del diccionario, sin pisarlo (ambos deben ejecutarse).
    const _onYouTubeIframeAPIReadyPrevio = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () {
        if (typeof _onYouTubeIframeAPIReadyPrevio === "function") {
            try { _onYouTubeIframeAPIReadyPrevio(); } catch (e) { /* no interrumpe el quiz */ }
        }
        estadoVideo.apiListo = true;
        if (estadoVideo.videoIdPendiente) {
            crearReproductorQuizVideo(estadoVideo.videoIdPendiente);
            estadoVideo.videoIdPendiente = null;
        }
    };

    // ---------------------------------------------------------
    // REFERENCIAS AL DOM (se resuelven de forma perezosa)
    // ---------------------------------------------------------
    const el = (id) => document.getElementById(id);

    // ---------------------------------------------------------
    // CARGA DE DATOS DESDE GOOGLE SHEETS
    // ---------------------------------------------------------

    // cargaEnCurso evita disparar varias peticiones a la vez (por ejemplo,
    // si el buscador del diccionario y la precarga en segundo plano piden
    // el banco casi al mismo tiempo). listenersBancoListo son funciones
    // externas (como el buscador en script.js) que quieren enterarse en
    // cuanto el banco tenga datos, sin tener que estar consultando solas.
    let cargaEnCurso = false;
    const listenersBancoListo = [];

    function notificarBancoListo() {
        listenersBancoListo.forEach((cb) => {
            try { cb(estado.banco); } catch (e) { /* un listener roto no debe tumbar a los demás */ }
        });
    }

    // Se llama desde script.js cada vez que el usuario usa el buscador
    // principal: si el banco de la Vocabulario todavía está vacío y no hay una
    // petición en curso, la dispara de inmediato (en vez de esperar a que
    // termine la precarga en segundo plano, que puede tardar unos segundos).
    function asegurarBancoCargado() {
        if (estado.banco && estado.banco.length > 0) return;
        if (cargaEnCurso) return;
        fetchLocal(true);
    }

    // Registra una función para que se ejecute apenas el banco tenga datos.
    // Si ya los tiene en este momento, se ejecuta de inmediato.
    function onBancoListo(cb) {
        if (typeof cb !== "function") return;
        if (estado.banco && estado.banco.length > 0) { cb(estado.banco); return; }
        listenersBancoListo.push(cb);
    }

    // La columna "nivel" de la Vocabulario la llena la persona a mano, así que
    // puede venir en cualquier combinación de mayúsculas/minúsculas (o sin
    // tilde: "dificil" en vez de "difícil"). El resto del código compara
    // este valor con las cadenas exactas "Fácil"/"Medio"/"Difícil" (para
    // filtrar por nivel, elegir el color de la insignia, el tiempo del
    // temporizador y los puntos de cada pregunta), así que si no se
    // normaliza acá, una fila escrita como "difícil" en vez de "Difícil"
    // termina invisible para el filtro por nivel: la persona SÍ agregó las
    // palabras, pero el juego nunca las encuentra.
    function normalizarNivel(nivel) {
        const texto = (nivel || "").toString().trim().toLowerCase();
        if (texto === "difícil" || texto === "dificil") return "Difícil";
        if (texto === "medio") return "Medio";
        if (texto === "fácil" || texto === "facil") return "Fácil";
        return nivel; // valor no reconocido: se deja tal cual, sin forzarlo
    }

    function cargarBanco(forzar) {
        mostrarBloque("quizCargando");
        el("quizError").classList.add("d-none");

        const cache = leerCache();
        if (cache && !forzar) {
            estado.banco = cache;
            mostrarIntro();
            // refresca en segundo plano sin bloquear al usuario, pero solo
            // si no hay ya una petición en camino (ver más abajo).
            if (!cargaEnCurso) fetchLocal(true);
            return;
        }

        // ⚠️ BUG CORREGIDO: iniciar() (llamado cada vez que el usuario abre
        // "Jugar" → "Quiz") disparaba fetchRemoto() sin fijarse si YA había
        // una petición en camino (por ejemplo, la precarga automática del
        // DOMContentLoaded, o un intento anterior que seguía esperando
        // respuesta en una conexión lenta). Eso apilaba varias peticiones
        // JSONP a la vez; la primera en "ganar" podía haberse iniciado con
        // silencioso=true y por lo tanto nunca llamaba a mostrarIntro(), así
        // que el spinner de "Cargando..." se quedaba pegado para siempre
        // hasta refrescar la página, aunque los datos ya hubieran llegado.
        // Ahora, si ya hay una petición en camino, no se dispara otra: nos
        // enganchamos a avisarnos apenas la que ya está en camino termine.
        if (cargaEnCurso) {
            onBancoListo(mostrarIntro);
            return;
        }

        fetchLocal(false);
    }

    // Fuente principal: JSON local. Si falla, se usa Apps Script como respaldo.
    function fetchLocal(silencioso) {
        if (cargaEnCurso) return;
        cargaEnCurso = true;

        const controlador = (typeof AbortController !== "undefined") ? new AbortController() : null;
        const separador = CONFIG.DATA_URL.indexOf("?") > -1 ? "&" : "?";
        const url = CONFIG.DATA_URL + separador + "_lspedia=" + Date.now();
        const opciones = { cache: "no-store" };
        if (controlador) opciones.signal = controlador.signal;

        let timeoutId = setTimeout(() => {
            if (controlador) { try { controlador.abort(); } catch (e) {} }
        }, 6000);

        fetch(url, opciones)
            .then((res) => {
                if (!res.ok) throw new Error("HTTP " + res.status);
                return res.json();
            })
            .then((data) => {
                const lista = Array.isArray(data) ? data : (data && Array.isArray(data.preguntas) ? data.preguntas : []);
                const banco = lista
                    .filter((p) => p && p.palabra && p.video)
                    .map((p) => ({ ...p, nivel: normalizarNivel(p.nivel) }));
                if (!banco.length) throw new Error("vocabulario.json está vacío o no tiene palabras con video.");

                cargaEnCurso = false;
                estado.banco = banco;
                guardarCache(estado.banco);
                if (!silencioso) mostrarIntro();
                notificarBancoListo();
            })
            .catch((err) => {
                cargaEnCurso = false;
                console.warn("No se pudo cargar data/vocabulario.json:", err);
                manejarErrorCarga(err, silencioso);
            })
            .finally(() => {
                if (timeoutId) clearTimeout(timeoutId);
            });
    }

    function manejarErrorCarga(err, silencioso) {
        console.error("Error cargando el Quiz desde Google Sheets:", err);
        if (!silencioso) {
            const cache = leerCache(true); // ignora expiración como último recurso
            if (cache && cache.length) {
                estado.banco = cache;
                mostrarIntro();
            } else {
                mostrarError("No se pudo cargar el juego. Detalle técnico: " + (err && err.message ? err.message : err));
            }
        }
    }

    function guardarCache(banco) {
        try {
            localStorage.setItem(CONFIG.CLAVE_CACHE, JSON.stringify({ ts: Date.now(), banco: banco }));
        } catch (e) { /* almacenamiento no disponible: se ignora silenciosamente */ }
    }

    function leerCache(ignorarExpiracion) {
        try {
            const crudo = localStorage.getItem(CONFIG.CLAVE_CACHE);
            if (!crudo) return null;
            const parsed = JSON.parse(crudo);
            const vencido = (Date.now() - parsed.ts) > CONFIG.DURACION_CACHE_MS;
            if (vencido && !ignorarExpiracion) return null;
            return parsed.banco || null;
        } catch (e) {
            return null;
        }
    }

    // NAVEGACIÓN ENTRE PANTALLAS DEL QUIZ
    // ---------------------------------------------------------
    // (Antes había DOS declaraciones de esta misma función —código
    // duplicado de un refactor anterior—, y por cómo funciona el
    // "hoisting" de funciones en JavaScript solo la segunda quedaba
    // activa. Se dejó una sola para evitar confusiones a futuro.)
    function ocultarTodosLosBloques() {
        ["quizCargando", "quizIntro", "quizActivo", "quizMemoria", "quizResultados"].forEach((id) => {
            const n = el(id);
            if (n) n.classList.add("d-none");
        });
    }

    function mostrarBloque(id) {
        ocultarTodosLosBloques();
        el("quizError").classList.add("d-none");
        const n = el(id);
        if (n) {
            n.classList.remove("d-none");
            n.classList.add("quiz-fade-in");
        }
    }

    // ⚠️ BUG CORREGIDO: se llamaba a mostrarError(...) en dos lugares
    // (config sin URL de Apps Script, y error final de carga) pero la
    // función NUNCA estaba definida en este archivo (sí existe en
    // alfabetizacion.js, pero cada módulo es independiente). Eso hacía
    // que, apenas la carga fallaba de verdad (sin caché de respaldo),
    // saltara un "ReferenceError: mostrarError is not defined" dentro
    // de un setTimeout/onerror que nadie atajaba: la pantalla se quedaba
    // con el spinner de "Cargando..." pegado para siempre (el mismo
    // "se congela y hay que refrescar la página" que reportaste), en vez
    // de mostrar el mensaje de error con su botón "Reintentar".
    function mostrarError(msg) {
        ocultarTodosLosBloques();
        const cont = el("quizError");
        if (!cont) return;
        cont.innerHTML = "";

        const texto = document.createElement("span");
        texto.textContent = "⚠️ " + msg;
        cont.appendChild(texto);

        const btnReintentar = document.createElement("button");
        btnReintentar.type = "button";
        btnReintentar.className = "btn btn-sm btn-outline-danger ms-3";
        btnReintentar.textContent = "🔄 Reintentar";
        btnReintentar.onclick = () => cargarBanco(true);
        cont.appendChild(btnReintentar);

        cont.classList.remove("d-none");
    }

    // ---------------------------------------------------------
    // PANTALLA: INTRO (selección de nivel y modo)
    // ---------------------------------------------------------
    function mostrarIntro() {
        detenerCronoMemoria();
        detenerTemporizador();
        cancelarAvanceAutomatico();
        destruirReproductorQuizVideo();
        mostrarBloque("quizIntro");
        renderSelectorNivel();
        renderSelectorModo();
        actualizarConteoDisponibles();
        const panelNivel = el("quizPanelNivel");
        const panelModo = el("quizPanelModo");
        const btnNivel = el("btnQuizNivel");
        const btnModo = el("btnQuizModo");
        if (panelNivel) panelNivel.classList.add("d-none");
        if (panelModo) panelModo.classList.add("d-none");
        if (btnNivel) btnNivel.setAttribute("aria-expanded", "false");
        if (btnModo) btnModo.setAttribute("aria-expanded", "false");
    }

    function renderSelectorNivel() {
        const cont = el("quizSelectorNivel");
        if (!cont || cont.dataset.armado) { actualizarClasesActivas(); return; }
        const niveles = [
            { valor: "Todos", icono: "🌐", label: "Todos" },
            { valor: "Fácil", icono: "🟢", label: "Fácil" },
            { valor: "Medio", icono: "🟡", label: "Medio" },
            { valor: "Difícil", icono: "🔴", label: "Difícil" }
        ];
        cont.innerHTML = "";
        niveles.forEach((n) => {
            const col = document.createElement("div");
            col.className = "col-6 col-md-3";
            col.innerHTML = `<button type="button" class="quiz-selector-btn w-100" data-nivel="${n.valor}"><span class="icono">${n.icono}</span><span class="small fw-bold">${n.label}</span></button>`;
            col.querySelector(".quiz-selector-btn").addEventListener("click", () => {
                estado.nivel = n.valor;
                actualizarClasesActivas();
                actualizarConteoDisponibles();
            });
            cont.appendChild(col);
        });
        cont.dataset.armado = "1";
        actualizarClasesActivas();
    }

    function renderSelectorModo() {
        const cont = el("quizSelectorModo");
        if (!cont || cont.dataset.armado) { actualizarClasesActivas(); return; }
        const modos = [
            { valor: "1", icono: "🎥", label: "Video → Palabra" },
            { valor: "2", icono: "🔤", label: "Palabra → Video" },
            { valor: "3", icono: "✅", label: "Verdadero/Falso" },
            { valor: "4", icono: "🧠", label: "Memoria" },
            { valor: "5", icono: "🎲", label: "Aleatorio" }
        ];
        cont.innerHTML = "";
        modos.forEach((m) => {
            const col = document.createElement("div");
            col.className = "col-6 col-md";
            col.innerHTML = `<button type="button" class="quiz-selector-btn w-100" data-modo="${m.valor}"><span class="icono">${m.icono}</span><span class="small fw-bold">${m.label}</span></button>`;
            col.querySelector(".quiz-selector-btn").addEventListener("click", () => {
                estado.modo = m.valor;
                actualizarClasesActivas();
                actualizarConteoDisponibles();
            });
            cont.appendChild(col);
        });
        cont.dataset.armado = "1";
        actualizarClasesActivas();
    }

    function actualizarClasesActivas() {
        document.querySelectorAll("#quizSelectorNivel [data-nivel]").forEach((n) => {
            n.classList.toggle("activo", n.dataset.nivel === estado.nivel);
            n.setAttribute("aria-pressed", String(n.dataset.nivel === estado.nivel));
        });
        document.querySelectorAll("#quizSelectorModo [data-modo]").forEach((n) => {
            n.classList.toggle("activo", n.dataset.modo === estado.modo);
        });
    }

    function bancoFiltrado() {
        const vistos = new Set();
        return estado.banco.filter(p => {
            if (estado.nivel !== "Todos" && p.nivel !== estado.nivel) return false;
            const clave = p.palabra.trim().toLocaleLowerCase("es").normalize("NFC");
            if (vistos.has(clave)) return false;
            vistos.add(clave);
            return true;
        });
    }

    function paresMemoriaParaNivel(nivel) {
        const mapa = CONFIG.PARES_MEMORIA_POR_NIVEL;
        return (mapa && mapa[nivel]) || (mapa && mapa["Todos"]) || 6;
    }

    function actualizarConteoDisponibles() {
        el("quizRitmo").hidden = estado.modo === "4";
        const disponibles = bancoFiltrado().length;
        const texto = el("quizTotalDisponibles");
        const btn = el("btnEmpezarQuiz");
        const btnRapido = el("btnQuizJugarRapido");
        const minimoNecesario = estado.modo === "4" ? Math.min(paresMemoriaParaNivel(estado.nivel), 3) : 4;
        const deshabilitar = disponibles < minimoNecesario;
        if (texto) {
            if (deshabilitar) {
                texto.innerHTML = `⚠️ Solo hay <strong>${disponibles}</strong> palabras disponibles en este nivel. Elige "Todos" o prueba con otro nivel.`;
            } else {
                texto.innerHTML = `✅ <strong>${disponibles}</strong> palabras disponibles · ${estado.nivel} · ${nombreModoActual()}.`;
            }
        }
        if (btn) btn.disabled = deshabilitar;
        if (btnRapido) btnRapido.disabled = deshabilitar;
    }

    function nombreModoActual() {
        const nombres = {
            "1": "Video → Palabra",
            "2": "Palabra → Video",
            "3": "Verdadero/Falso",
            "4": "Memoria",
            "5": "Aleatorio"
        };
        return nombres[estado.modo] || "Aleatorio";
    }

    // ---------------------------------------------------------
    // INICIO DE RONDA
    // ---------------------------------------------------------
    function empezarPartida() {
        if(window.HistorialJuegosLSPedia && typeof HistorialJuegosLSPedia.registrarJuego === "function"){
            HistorialJuegosLSPedia.registrarJuego("quiz","partida",{nivel:estado.nivel,modo:estado.modo});
        }
        if (estado.modo === "4") {
            iniciarModoMemoria();
            return;
        }
        const pool = mezclar(bancoFiltrado());
        const total = Math.min(CONFIG.PREGUNTAS_POR_RONDA, pool.length);
        estado.ronda.preguntas = pool.slice(0, total).map((p) => {
            let modoPregunta = estado.modo;
            if (estado.modo === "5") {
                modoPregunta = ["1", "2", "3"][Math.floor(Math.random() * 3)];
            }
            return Object.assign({}, p, { modoPregunta });
        });
        iniciarPreguntas();
    }

    function repasarErrores() {
        const errores = estado.ronda.preguntas.filter((_, i) => estado.ronda.respuestas[i]?.correcta === false);
        if (!errores.length) return;
        estado.ronda.preguntas = mezclar(errores);
        iniciarPreguntas();
    }

    function iniciarPreguntas() {
        detenerCronoMemoria();
        estado.ronda.sinTiempo = el("quizSinTiempo").checked;
        el("quizAvisoRitmo").hidden = !estado.ronda.sinTiempo;
        el("quizBarraTiempo").parentElement.hidden = estado.ronda.sinTiempo;
        cancelarAvanceAutomatico();
        estado.ronda.indice = 0;
        estado.ronda.puntaje = 0;
        estado.ronda.respuestas = [];
        mostrarBloque("quizActivo");
        mostrarPreguntaActual();
    }

    function actualizarProgreso(hechas, total) {
        const barra = el("quizBarraProgreso");
        const porcentaje = Math.round(100 * hechas / total);
        barra.style.width = porcentaje + "%";
        barra.setAttribute("aria-valuenow", porcentaje);
        barra.setAttribute("aria-valuetext", hechas + " de " + total);
    }

    function mostrarPreguntaActual() {
        if (estado.ronda.indice >= estado.ronda.preguntas.length) {
            mostrarResultados();
            return;
        }
        destruirReproductorQuizVideo();

        const pregunta = estado.ronda.preguntas[estado.ronda.indice];
        const total = estado.ronda.preguntas.length;

        el("quizProgreso").textContent = `Pregunta ${estado.ronda.indice + 1} de ${total}`;
        el("quizPuntaje").textContent = `⭐ ${estado.ronda.puntaje}`;
        el("quizNivelBadge").textContent = pregunta.nivel;
        el("quizNivelBadge").className = "badge " + claseNivel(pregunta.nivel);
        actualizarProgreso(estado.ronda.indice, total);
        el("quizFeedback").textContent = "";
        el("quizFeedback").removeAttribute("data-resultado");
        el("btnSiguientePregunta").classList.add("d-none");

        const contenedor = el("quizContenidoPregunta");
        contenedor.innerHTML = "";

        if (pregunta.modoPregunta === "1") renderModoVideoAPalabra(contenedor, pregunta);
        else if (pregunta.modoPregunta === "2") renderModoPalabraAVideo(contenedor, pregunta);
        else renderModoVerdaderoFalso(contenedor, pregunta);

        if (estado.ronda.sinTiempo) {
            detenerTemporizador();
            ocultarCuentaRegresivaQuiz();
            estado.temporizador.total = estado.temporizador.restante = 0;
        } else {
            iniciarTemporizador(CONFIG.TIEMPOS_POR_NIVEL[pregunta.nivel] || 15);
        }
    }

    function claseNivel(nivel) {
        if (nivel === "Difícil") return "badge-nivel-dificil";
        if (nivel === "Medio") return "badge-nivel-medio";
        return "badge-nivel-facil";
    }

    // ---------------------------------------------------------
    // MODO 1: se muestra el video, elegir la palabra correcta
    // ---------------------------------------------------------
    function renderModoVideoAPalabra(contenedor, pregunta) {
        const distractores = mezclar(bancoFiltrado().filter((p) => p.palabra !== pregunta.palabra)).slice(0, 3);
        const opciones = mezclar([pregunta, ...distractores]);

        contenedor.innerHTML = `
            <div id="quizCuentaRegresiva" class="quiz-cuenta-regresiva d-none"></div>
            <div class="quiz-video-wrap mb-2" id="quizVideoWrap">
                <div id="quizReproductorVideo"></div>
            </div>
            <div class="quiz-video-controles d-flex align-items-center justify-content-center flex-wrap gap-2 mb-3">
                <button type="button" class="btn btn-sm btn-outline-secondary rounded-circle quiz-video-btn" id="quizBtnRetroceder" title="Retroceder 1 segundo" aria-label="Retroceder 1 segundo">⏪</button>
                <button type="button" class="btn btn-sm btn-primary rounded-circle quiz-video-btn" id="quizBtnPlayPause" title="Reproducir / Pausar" aria-label="Reproducir o pausar el video">▶️</button>
                <button type="button" class="btn btn-sm btn-outline-secondary rounded-circle quiz-video-btn" id="quizBtnAvanzar" title="Adelantar 2 segundos" aria-label="Adelantar 2 segundos">⏩</button>
                <div class="quiz-video-velocidad-grupo">
                    <button type="button" class="btn btn-sm btn-outline-secondary quiz-video-btn-velocidad" id="quizBtnLento" title="Reducir velocidad" aria-label="Reducir velocidad">🐢</button>
                    <span class="small fw-bold text-muted" id="quizVelocidadLabel">1x</span>
                    <button type="button" class="btn btn-sm btn-outline-secondary quiz-video-btn-velocidad" id="quizBtnRapido" title="Aumentar velocidad" aria-label="Aumentar velocidad">🐇</button>
                </div>
                <button type="button" class="btn btn-sm btn-outline-danger rounded-circle quiz-video-btn" id="quizBtnMeGusta" title="Me gusta" aria-label="Me gusta">🤍</button>
            </div>
            <div class="row g-2" id="quizOpcionesDinamicas"></div>
        `;
        const cont = contenedor.querySelector("#quizOpcionesDinamicas");
        opciones.forEach((op) => {
            const col = document.createElement("div");
            col.className = "col-6";
            const boton = document.createElement("button");
            boton.className = "btn btn-outline-primary w-100 quiz-opcion-btn";
            boton.textContent = op.palabra;
            boton.onclick = () => responder(boton, op.palabra === pregunta.palabra, pregunta.palabra);
            col.appendChild(boton);
            cont.appendChild(col);
        });

        prepararVideoQuiz(pregunta.video);
    }

    // ---------------------------------------------------------
    // REPRODUCTOR DE VIDEO CONTROLABLE (YouTube IFrame API)
    // Se usa en el Modo 1 (Video → Palabra) para poder ofrecer
    // controles propios (retroceder, adelantar, velocidad, etc.)
    // y para ajustar el tamaño de la ventana al video real.
    // ---------------------------------------------------------
    function prepararVideoQuiz(videoId) {
        estadoVideo.velocidadIndex = estadoVideo.velocidades.indexOf(1);
        const id = String(videoId || "").trim();
        if (!id) return;

        ajustarAspectoVideo(id);

        if (window.YT && typeof window.YT.Player === "function") {
            estadoVideo.apiListo = true;
            crearReproductorQuizVideo(id);
            return;
        }

        estadoVideo.videoIdPendiente = id;

        // El Quiz no puede asumir que script.js ya haya descargado la API:
        // en una entrada directa a "Jugar" puede no existir todavía.
        if (typeof window.asegurarApiYouTube === "function") {
            try {
                window.asegurarApiYouTube();
                return;
            } catch (e) {
                console.warn("No se pudo solicitar la API de YouTube desde Quiz:", e);
            }
        }

        // Respaldo independiente: carga la API y conserva el callback global
        // del Quiz. Esto evita que el reproductor quede en negro en móviles
        // cuando el módulo se abre antes que cualquier otro video de YouTube.
        asegurarApiYouTubeQuiz();
    }

    let apiYouTubeQuizSolicitada = false;

    function asegurarApiYouTubeQuiz() {
        if (window.YT && typeof window.YT.Player === "function") {
            estadoVideo.apiListo = true;
            if (estadoVideo.videoIdPendiente) {
                const pendiente = estadoVideo.videoIdPendiente;
                estadoVideo.videoIdPendiente = null;
                crearReproductorQuizVideo(pendiente);
            }
            return;
        }

        const existente = document.querySelector('script[src*="youtube.com/iframe_api"]');
        if (existente) {
            apiYouTubeQuizSolicitada = true;
            return;
        }

        if (apiYouTubeQuizSolicitada) return;
        apiYouTubeQuizSolicitada = true;

        const script = document.createElement("script");
        script.id = "lspediaQuizYoutubeIframeApi";
        script.src = "https://www.youtube.com/iframe_api";
        script.async = true;
        script.onerror = () => {
            apiYouTubeQuizSolicitada = false;
            console.warn("No se pudo cargar la API de YouTube para el Quiz.");
        };
        document.head.appendChild(script);
    }

    // Consulta el oEmbed público de YouTube para conocer el ancho/alto
    // reales del video (muchos videos de señas son verticales) y así
    // ajustar la ventana del reproductor a su tamaño real, sin bandas
    // negras ni recortes.
    function ajustarAspectoVideo(videoId) {
        const wrap = el("quizVideoWrap");
        if (!wrap) return;
        wrap.style.aspectRatio = "9 / 16"; // valor razonable mientras se confirma el real

        fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent("https://www.youtube.com/watch?v=" + videoId)}&format=json`)
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                const wrapActual = el("quizVideoWrap");
                if (!data || wrapActual !== wrap || !data.width || !data.height) return;
                wrapActual.style.aspectRatio = `${data.width} / ${data.height}`;
            })
            .catch(() => { /* si falla la red, se mantiene el valor por defecto */ });
    }

    function crearReproductorQuizVideo(videoId) {
        const contenedor = el("quizReproductorVideo");
        if (!contenedor) return;
        destruirReproductorQuizVideo();
        estadoVideo.player = new YT.Player("quizReproductorVideo", {
            videoId: videoId,
            // autoplay: el video arranca solo apenas está listo. Los
            // navegadores solo permiten autoplay con sonido si el video
            // arranca silenciado, así que se muestra sin audio (el
            // contenido es una seña, se entiende igual sin sonido).
            // loop + playlist (con el mismo videoId): truco necesario de la
            // API de YouTube para que un solo video se repita en bucle; sin
            // "playlist" el parámetro "loop" no tiene efecto.
            playerVars: { rel: 0, modestbranding: 1, playsinline: 1, autoplay: 1, mute: 1, loop: 1, playlist: videoId },
            events: {
                onReady: (evento) => {
                    if (!estadoVideo.player || evento.target !== estadoVideo.player) return;
                    estadoVideo.player.setPlaybackRate(estadoVideo.velocidades[estadoVideo.velocidadIndex]);
                    actualizarEtiquetaVelocidad();
                    enlazarControlesVideoQuiz();
                    try { evento.target.mute(); evento.target.playVideo(); } catch (e) { /* autoplay puede estar bloqueado por el navegador */ }
                    actualizarBotonPlayPauseQuiz();
                },
                onStateChange: (evento) => {
                    if (evento.target !== estadoVideo.player) return;
                    actualizarBotonPlayPauseQuiz(evento);
                    // Respaldo por si "loop" de la API no repite el video en
                    // algún navegador: al terminar, se reinicia a mano.
                    if (evento.data === YT.PlayerState.ENDED && estadoVideo.player) {
                        estadoVideo.player.seekTo(0, true);
                        estadoVideo.player.playVideo();
                    }
                }
            }
        });
    }

    function destruirReproductorQuizVideo() {
        estadoVideo.videoIdPendiente = null;
        if (estadoVideo.player && typeof estadoVideo.player.destroy === "function") {
            try { estadoVideo.player.destroy(); } catch (e) { /* ya estaba destruido */ }
        }
        estadoVideo.player = null;
    }

    function enlazarControlesVideoQuiz() {
        if (!estadoVideo.player) return;
        const btnRetroceder = el("quizBtnRetroceder");
        const btnAvanzar = el("quizBtnAvanzar");
        const btnPlayPause = el("quizBtnPlayPause");
        const btnLento = el("quizBtnLento");
        const btnRapido = el("quizBtnRapido");
        const btnMeGusta = el("quizBtnMeGusta");

        if (btnRetroceder) btnRetroceder.onclick = () => {
            if (!estadoVideo.player) return;
            const t = estadoVideo.player.getCurrentTime();
            estadoVideo.player.seekTo(Math.max(0, t - 1), true);
        };

        if (btnAvanzar) btnAvanzar.onclick = () => {
            if (!estadoVideo.player) return;
            const t = estadoVideo.player.getCurrentTime();
            const dur = estadoVideo.player.getDuration();
            estadoVideo.player.seekTo(Math.min(dur, t + 2), true);
        };

        if (btnPlayPause) btnPlayPause.onclick = () => {
            if (!estadoVideo.player) return;
            const estadoReproductor = estadoVideo.player.getPlayerState();
            if (estadoReproductor === YT.PlayerState.ENDED) {
                estadoVideo.player.seekTo(0, true);
                estadoVideo.player.playVideo();
            } else if (estadoReproductor === YT.PlayerState.PLAYING) {
                estadoVideo.player.pauseVideo();
            } else {
                estadoVideo.player.playVideo();
            }
        };

        if (btnLento) btnLento.onclick = () => cambiarVelocidadVideo(-1);
        if (btnRapido) btnRapido.onclick = () => cambiarVelocidadVideo(1);

        if (btnMeGusta) {
            actualizarBotonMeGusta();
            btnMeGusta.onclick = alternarMeGustaVideo;
        }
    }

    function cambiarVelocidadVideo(direccion) {
        const nuevoIndex = estadoVideo.velocidadIndex + direccion;
        if (nuevoIndex < 0 || nuevoIndex >= estadoVideo.velocidades.length) return;
        estadoVideo.velocidadIndex = nuevoIndex;
        if (estadoVideo.player) estadoVideo.player.setPlaybackRate(estadoVideo.velocidades[nuevoIndex]);
        actualizarEtiquetaVelocidad();
    }

    function actualizarEtiquetaVelocidad() {
        const label = el("quizVelocidadLabel");
        if (label) label.textContent = estadoVideo.velocidades[estadoVideo.velocidadIndex] + "x";
    }

    function actualizarBotonPlayPauseQuiz(evento) {
        const btn = el("quizBtnPlayPause");
        if (!btn || !estadoVideo.player) return;
        const estadoActual = evento ? evento.data : estadoVideo.player.getPlayerState();
        btn.textContent = estadoActual === YT.PlayerState.ENDED ? "🔁" : (estadoActual === YT.PlayerState.PLAYING ? "⏸" : "▶️");
    }

    // "Me gusta" por video, guardado localmente en el navegador
    function obtenerMeGustaGuardados() {
        try {
            return JSON.parse(localStorage.getItem("lspedia_quiz_me_gusta") || "[]");
        } catch (e) { return []; }
    }

    function guardarMeGustaGuardados(lista) {
        try { localStorage.setItem("lspedia_quiz_me_gusta", JSON.stringify(lista)); } catch (e) { /* almacenamiento no disponible */ }
    }

    function alternarMeGustaVideo() {
        const pregunta = estado.ronda.preguntas[estado.ronda.indice];
        if (!pregunta) return;
        const lista = obtenerMeGustaGuardados();
        const idx = lista.indexOf(pregunta.video);
        if (idx > -1) lista.splice(idx, 1); else lista.push(pregunta.video);
        guardarMeGustaGuardados(lista);
        actualizarBotonMeGusta();
    }

    function actualizarBotonMeGusta() {
        const btn = el("quizBtnMeGusta");
        const pregunta = estado.ronda.preguntas[estado.ronda.indice];
        if (!btn || !pregunta) return;
        const activo = obtenerMeGustaGuardados().indexOf(pregunta.video) > -1;
        btn.textContent = activo ? "❤️" : "🤍";
        btn.classList.toggle("activo", activo);
    }

    // ---------------------------------------------------------
    // MODO 2: se muestra la palabra, elegir el video correcto
    // ---------------------------------------------------------
    function renderModoPalabraAVideo(contenedor, pregunta) {
        const distractores = mezclar(bancoFiltrado().filter((p) => p.palabra !== pregunta.palabra)).slice(0, 3);
        const opciones = mezclar([pregunta, ...distractores]);

        contenedor.innerHTML = `
            <div id="quizCuentaRegresiva" class="quiz-cuenta-regresiva d-none"></div>
            <div class="text-center mb-3">
                <span class="badge bg-dark quiz-palabra-destacada px-4 py-2"></span>
                <p class="text-muted small mt-2">¿Cuál video representa esta palabra?</p>
            </div>
            <div class="row g-2" id="quizOpcionesDinamicas"></div>
        `;
        const cont = contenedor.querySelector("#quizOpcionesDinamicas");
        contenedor.querySelector(".quiz-palabra-destacada").textContent = pregunta.palabra;
        opciones.forEach((op) => {
            const col = document.createElement("div");
            col.className = "col-6";
            const div = document.createElement("button");
            div.type = "button";
            div.className = "quiz-video-opcion w-100 p-0";
            div.setAttribute("aria-label", "Opción " + (cont.childElementCount + 1));
            const img = document.createElement("img");
            img.alt = "Opción de video";
            img.src = "https://img.youtube.com/vi/" + encodeURIComponent(op.video) + "/hqdefault.jpg";
            div.appendChild(img);
            div.dataset.video = op.video;
            div.onclick = () => responderVideo(div, op.palabra === pregunta.palabra, pregunta);
            col.appendChild(div);
            cont.appendChild(col);
        });
    }

    function responderVideo(divElegido, esCorrecta, pregunta) {
        const todos = document.querySelectorAll(".quiz-video-opcion");
        todos.forEach((d) => { d.disabled = true; d.style.pointerEvents = "none"; });
        divElegido.classList.add(esCorrecta ? "correcta" : "incorrecta");
        if (!esCorrecta) {
            // resalta cuál era el correcto reproduciendo su miniatura marcada
            todos.forEach((d) => {
                if (d.dataset.video === pregunta.video) d.classList.add("correcta");
            });
        }
        finalizarPregunta(esCorrecta, pregunta.palabra, { ocultarTextoRespuesta: true });
    }

    // ---------------------------------------------------------
    // MODO 3: Verdadero o Falso
    // ---------------------------------------------------------
    function renderModoVerdaderoFalso(contenedor, pregunta) {
        const esAfirmacionVerdadera = Math.random() < 0.5;
        let palabraMostrada = pregunta.palabra;
        if (!esAfirmacionVerdadera) {
            const distractores = bancoFiltrado().filter((p) => p.palabra !== pregunta.palabra);
            if (distractores.length) palabraMostrada = mezclar(distractores)[0].palabra;
        }
        contenedor.innerHTML = `
            <div id="quizCuentaRegresiva" class="quiz-cuenta-regresiva d-none"></div>
            <div class="quiz-video-wrap mb-2" id="quizVideoWrap">
                <div id="quizReproductorVideo"></div>
            </div>
            <div class="quiz-video-controles d-flex align-items-center justify-content-center flex-wrap gap-2 mb-3">
                <button type="button" class="btn btn-sm btn-outline-secondary rounded-circle quiz-video-btn" id="quizBtnRetroceder" title="Retroceder 1 segundo" aria-label="Retroceder 1 segundo">⏪</button>
                <button type="button" class="btn btn-sm btn-primary rounded-circle quiz-video-btn" id="quizBtnPlayPause" title="Reproducir / Pausar" aria-label="Reproducir o pausar el video">▶️</button>
                <button type="button" class="btn btn-sm btn-outline-secondary rounded-circle quiz-video-btn" id="quizBtnAvanzar" title="Adelantar 2 segundos" aria-label="Adelantar 2 segundos">⏩</button>
                <div class="quiz-video-velocidad-grupo">
                    <button type="button" class="btn btn-sm btn-outline-secondary quiz-video-btn-velocidad" id="quizBtnLento" title="Reducir velocidad" aria-label="Reducir velocidad">🐢</button>
                    <span class="small fw-bold text-muted" id="quizVelocidadLabel">1x</span>
                    <button type="button" class="btn btn-sm btn-outline-secondary quiz-video-btn-velocidad" id="quizBtnRapido" title="Aumentar velocidad" aria-label="Aumentar velocidad">🐇</button>
                </div>
                <button type="button" class="btn btn-sm btn-outline-danger rounded-circle quiz-video-btn" id="quizBtnMeGusta" title="Me gusta" aria-label="Me gusta">🤍</button>
            </div>
            <p class="text-center fw-bold mb-3 quiz-pregunta-vof">¿Esta seña significa <span class="text-primary quiz-palabra-vof"></span>?</p>
            <div class="row g-2" id="quizOpcionesDinamicas">
                <div class="col-6"><button class="btn btn-outline-success w-100 quiz-opcion-btn" id="btnQuizVerdadero">✅ Verdadero</button></div>
                <div class="col-6"><button class="btn btn-outline-danger w-100 quiz-opcion-btn" id="btnQuizFalso">❌ Falso</button></div>
            </div>
        `;
        contenedor.querySelector(".quiz-palabra-vof").textContent = '"' + palabraMostrada + '"';
        const btnV = contenedor.querySelector("#btnQuizVerdadero");
        const btnF = contenedor.querySelector("#btnQuizFalso");
        btnV.onclick = () => responder(btnV, esAfirmacionVerdadera, pregunta.palabra);
        btnF.onclick = () => responder(btnF, !esAfirmacionVerdadera, pregunta.palabra);

        prepararVideoQuiz(pregunta.video);
    }

    // ---------------------------------------------------------
    // RESPUESTA GENÉRICA (modos 1 y 3, que usan botones de texto)
    // ---------------------------------------------------------
    function responder(botonElegido, esCorrecta, palabraCorrecta) {
        const botones = document.querySelectorAll("#quizContenidoPregunta .quiz-opcion-btn");
        botones.forEach(b => { b.disabled = true; });
        botonElegido.classList.add(esCorrecta ? "correcta" : "incorrecta");
        botonElegido.classList.replace("btn-outline-primary", esCorrecta ? "btn-success" : "btn-danger");
        if (!esCorrecta) {
            botones.forEach((b) => {
                if (b.textContent === palabraCorrecta) b.classList.replace("btn-outline-primary", "btn-success");
            });
        }
        finalizarPregunta(esCorrecta, palabraCorrecta);
    }

    function finalizarPregunta(esCorrecta, palabraCorrecta, opciones) {
        if (estado.ronda.respuestas.length !== estado.ronda.indice) return;
        detenerTemporizador();
        ocultarCuentaRegresivaQuiz();
        const pregunta = estado.ronda.preguntas[estado.ronda.indice];
        const tiempoUsado = estado.temporizador.total - estado.temporizador.restante;
        const ocultarTextoRespuesta = opciones && opciones.ocultarTextoRespuesta;

        if (esCorrecta) {
            estado.ronda.puntaje += calcularPuntos(pregunta.nivel, tiempoUsado, estado.temporizador.total);
            reproducirSonidoCorrecto();
            if(window.FeedbackJuegosLSPedia) FeedbackJuegosLSPedia.correcto({confeti:true});
        } else {
            reproducirSonidoIncorrecto();
            if(window.FeedbackJuegosLSPedia) FeedbackJuegosLSPedia.error();
        }

        estado.ronda.respuestas.push({
            palabra: pregunta.palabra,
            categoria: pregunta.categoria,
            nivel: pregunta.nivel,
            correcta: esCorrecta,
            tiempoUsado: tiempoUsado
        });

        el("quizPuntaje").textContent = "⭐ " + estado.ronda.puntaje;
        const feedback = el("quizFeedback");
        feedback.dataset.resultado = esCorrecta ? "bien" : "repasar";
        if (esCorrecta) {
            feedback.textContent = "✅ ¡Correcto!";
            feedback.style.color = "#16a34a";
        } else if (ocultarTextoRespuesta) {
            // Modo Palabra→Video: la palabra objetivo ya está visible arriba
            // y el video correcto queda resaltado con el check verde, así
            // que repetir "la respuesta correcta era..." es redundante.
            feedback.textContent = "❌ Ese no era el video correcto.";
            feedback.style.color = "#dc2626";
        } else {
            feedback.textContent = `❌ La respuesta correcta era "${palabraCorrecta}".`;
            feedback.style.color = "#dc2626";
        }
        el("quizPuntaje").textContent = `⭐ ${estado.ronda.puntaje}`;
        el("btnSiguientePregunta").classList.remove("d-none");
        actualizarProgreso(estado.ronda.respuestas.length, estado.ronda.preguntas.length);
        if (esCorrecta && !estado.ronda.sinTiempo) programarAvanceAutomatico();
    }

    function calcularPuntos(nivel, tiempoUsado, tiempoTotal) {
        const base = nivel === "Difícil" ? 30 : nivel === "Medio" ? 20 : 10;
        if (!tiempoTotal) return base;
        const bonoVelocidad = Math.max(0, Math.round(((tiempoTotal - tiempoUsado) / tiempoTotal) * 10));
        return base + bonoVelocidad;
    }

    // ---------------------------------------------------------
    // TEMPORIZADOR POR PREGUNTA
    // ---------------------------------------------------------
    function iniciarTemporizador(segundos) {
        detenerTemporizador();
        estado.temporizador.total = segundos;
        estado.temporizador.restante = segundos;
        const barra = el("quizBarraTiempo");
        barra.style.width = "100%";
        barra.className = "quiz-timer-barra";
        ocultarCuentaRegresivaQuiz();

        estado.temporizador.id = setInterval(() => {
            estado.temporizador.restante--;
            const pct = Math.max(0, (estado.temporizador.restante / segundos) * 100);
            barra.style.width = pct + "%";
            barra.className = "quiz-timer-barra" + (pct <= 25 ? " tiempo-critico" : pct <= 50 ? " tiempo-medio" : "");
            // Últimos 5 segundos: "5, 4, 3, 2, 1" y, al llegar a 0, "¡Fin!"
            // antes de que finalizarPregunta() tome el control.
            if (estado.temporizador.restante <= 5 && estado.temporizador.restante >= 1) {
                mostrarCuentaRegresivaQuiz(estado.temporizador.restante);
            }
            if (estado.temporizador.restante <= 0) {
                mostrarCuentaRegresivaQuiz("¡Fin!");
                detenerTemporizador();
                const pregunta = estado.ronda.preguntas[estado.ronda.indice];
                document.querySelectorAll("#quizContenidoPregunta .quiz-opcion-btn, .quiz-video-opcion").forEach((b) => {
                    b.disabled = true; b.style.pointerEvents = "none";
                });
                if (pregunta.modoPregunta === "2") {
                    // Modo Palabra→Video: si se acaba el tiempo sin elegir,
                    // igual se resalta cuál era la miniatura correcta.
                    document.querySelectorAll(".quiz-video-opcion").forEach((d) => {
                        if (d.dataset.video === pregunta.video) d.classList.add("correcta");
                    });
                    finalizarPregunta(false, pregunta.palabra, { ocultarTextoRespuesta: true });
                } else {
                    finalizarPregunta(false, pregunta.palabra);
                }
            }
        }, 1000);
    }

    function detenerTemporizador() {
        if (estado.temporizador.id) {
            clearInterval(estado.temporizador.id);
            estado.temporizador.id = null;
        }
    }

    // ---------------------------------------------------------
    // AVANCE AUTOMÁTICO A LA SIGUIENTE PREGUNTA
    // Solo al acertar esperamos un
    // instante para que se vea el feedback y pasamos solos a la
    // siguiente pregunta, sin depender de que toquen "Siguiente".
    // El botón "Siguiente" se deja visible igual, por si alguien
    // quiere avanzar antes de que se cumpla el retraso.
    // ---------------------------------------------------------
    function programarAvanceAutomatico() {
        cancelarAvanceAutomatico();
        estado.avanceAutomatico.id = setTimeout(() => {
            estado.avanceAutomatico.id = null;
            siguientePregunta();
        }, CONFIG.RETRASO_AVANCE_AUTOMATICO_MS);
    }

    function cancelarAvanceAutomatico() {
        if (estado.avanceAutomatico.id) {
            clearTimeout(estado.avanceAutomatico.id);
            estado.avanceAutomatico.id = null;
        }
    }

    // Muestra el número (o "¡Fin!") grande y transparente superpuesto
    // sobre la pregunta, con una pequeña animación de pulso. Se reinicia
    // la animación en cada llamada aunque el texto cambie de "5" a "4", etc.
    // Solo existe en los modos que usan #quizCuentaRegresiva (Video→Palabra
    // y Verdadero/Falso); en los demás modos el elemento no existe y no
    // pasa nada.
    function mostrarCuentaRegresivaQuiz(texto) {
        const capa = el("quizCuentaRegresiva");
        if (!capa) return;
        capa.innerHTML = '<span class="numero">' + texto + "</span>";
        capa.classList.remove("d-none");
        const span = capa.querySelector(".numero");
        if (span) {
            span.classList.remove("numero");
            void span.offsetWidth; // reinicia la animación CSS
            span.classList.add("numero");
        }
    }

    function ocultarCuentaRegresivaQuiz() {
        const capa = el("quizCuentaRegresiva");
        if (!capa) return;
        capa.classList.add("d-none");
        capa.innerHTML = "";
    }

    function siguientePregunta() {
        if (estado.ronda.indice >= estado.ronda.respuestas.length) return;
        cancelarAvanceAutomatico();
        estado.ronda.indice++;
        mostrarPreguntaActual();
    }

    // ---------------------------------------------------------
    // MODO 4: MEMORIA (relacionar palabra con video)
    // ---------------------------------------------------------
    function iniciarModoMemoria() {
        destruirReproductorQuizVideo();
        detenerCronoMemoria();
        detenerTemporizador();
        cancelarAvanceAutomatico();
        el("quizMemoriaEstado").textContent = "Elige una carta para comenzar.";
        const paresObjetivo = paresMemoriaParaNivel(estado.nivel);
        const pool = mezclar(bancoFiltrado()).slice(0, paresObjetivo);
        const cartas = [];
        pool.forEach((p, idx) => {
            cartas.push({ id: "p" + idx, parejaId: idx, tipo: "palabra", valor: p.palabra });
            cartas.push({ id: "v" + idx, parejaId: idx, tipo: "video", valor: p.video, respaldo: p.palabra });
        });
        estado.memoria.cartas = mezclar(cartas);
        estado.memoria.primeraSeleccion = null;
        estado.memoria.bloqueado = false;
        estado.memoria.intentos = 0;
        estado.memoria.aciertos = 0;
        estado.memoria.inicio = Date.now();

        mostrarBloque("quizMemoria");
        renderGridMemoria();
        estado.memoria.cronoId = setInterval(actualizarCronoMemoria, 1000);
        actualizarCronoMemoria();
    }

    function renderGridMemoria() {
        const grid = el("quizMemoriaGrid");
        grid.innerHTML = "";
        const totalPares = estado.memoria.cartas.length / 2;
        estado.memoria.cartas.forEach((carta) => {
            const div = document.createElement("button");
            div.type = "button";
            div.className = "quiz-memoria-carta border-0 bg-transparent p-0";
            div.dataset.numero = String(grid.childElementCount + 1);
            div.setAttribute("aria-label", "Carta " + div.dataset.numero);
            div.dataset.id = carta.id;
            div.innerHTML = `
                <div class="quiz-memoria-cara quiz-memoria-dorso" data-numero="${div.dataset.numero}" aria-hidden="true">🤟</div>
                <div class="quiz-memoria-cara quiz-memoria-frente"></div>
            `;
            div.onclick = () => seleccionarCartaMemoria(carta, div);
            grid.appendChild(div);
        });
        el("quizMemoriaIntentos").textContent = `Intentos: ${estado.memoria.intentos}`;
        const paresEl = el("quizMemoriaPares");
        if (paresEl) paresEl.textContent = `Pares: ${estado.memoria.aciertos}/${totalPares}`;
    }

    function seleccionarCartaMemoria(carta, divCarta) {
        if (estado.memoria.bloqueado || divCarta.classList.contains("acertada") || divCarta.classList.contains("volteada")) return;

        voltearCarta(carta, divCarta);

        if (!estado.memoria.primeraSeleccion) {
            estado.memoria.primeraSeleccion = { carta, divCarta };
            el("quizMemoriaEstado").textContent = "Busca la pareja de la carta " + divCarta.dataset.numero + ".";
            return;
        }

        estado.memoria.bloqueado = true;
        estado.memoria.intentos++;
        el("quizMemoriaIntentos").textContent = `Intentos: ${estado.memoria.intentos}`;

        const primera = estado.memoria.primeraSeleccion;
        const esPar = primera.carta.parejaId === carta.parejaId;

        estado.memoria.espera = setTimeout(() => {
            estado.memoria.espera = null;
            if (esPar) {
                el("quizMemoriaEstado").textContent = "¡Pareja encontrada!";
                primera.divCarta.classList.add("acertada");
                divCarta.classList.add("acertada");
                primera.divCarta.disabled = divCarta.disabled = true;
                estado.memoria.aciertos++;
                reproducirSonidoCorrecto();
                const paresEl = el("quizMemoriaPares");
                if (paresEl) paresEl.textContent = `Pares: ${estado.memoria.aciertos}/${estado.memoria.cartas.length / 2}`;
                if (estado.memoria.aciertos === estado.memoria.cartas.length / 2) {
                    detenerCronoMemoria();
                    mostrarResultadosMemoria();
                }
            } else {
                primera.divCarta.classList.add("error-temp");
                divCarta.classList.add("error-temp");
                reproducirSonidoIncorrecto();
                el("quizMemoriaEstado").textContent = "Son diferentes. Prueba con otra pareja.";
                estado.memoria.espera = setTimeout(() => {
                    estado.memoria.espera = null;
                    volverACerrar(primera.divCarta);
                    volverACerrar(divCarta);
                    estado.memoria.primeraSeleccion = null;
                    estado.memoria.bloqueado = false;
                }, 500);
                return;
            }
            estado.memoria.primeraSeleccion = null;
            estado.memoria.bloqueado = false;
        }, 700);
    }

    function voltearCarta(carta, div) {
        div.classList.add("volteada");
        div.removeAttribute("aria-label");
        const frente = div.querySelector(".quiz-memoria-frente");
        if (!frente) return;
        if (carta.tipo === "palabra") {
            frente.textContent = carta.valor;
        } else {
            const img = document.createElement("img");
            img.alt = "Seña";
            img.onerror = () => {
                if (frente.contains(img)) frente.textContent = carta.respaldo;
            };
            frente.replaceChildren(img);
            img.src = "https://img.youtube.com/vi/" + encodeURIComponent(carta.valor) + "/mqdefault.jpg";
        }
    }

    function volverACerrar(div) {
        div.classList.remove("volteada", "error-temp");
        div.setAttribute("aria-label", "Carta " + div.dataset.numero);
        const frente = div.querySelector(".quiz-memoria-frente");
        if (frente) frente.innerHTML = "";
    }

    function actualizarCronoMemoria() {
        const seg = Math.floor((Date.now() - estado.memoria.inicio) / 1000);
        const m = String(Math.floor(seg / 60)).padStart(2, "0");
        const s = String(seg % 60).padStart(2, "0");
        el("quizMemoriaTiempo").textContent = `⏱ ${m}:${s}`;
    }

    function detenerCronoMemoria() {
        clearTimeout(estado.memoria.espera);
        estado.memoria.espera = null;
        if (estado.memoria.cronoId) { clearInterval(estado.memoria.cronoId); estado.memoria.cronoId = null; }
    }

    function mostrarResultadosMemoria() {
        el("quizSoloErrores").hidden = true;
        el("quizRevisionTitulo").textContent = "Parejas encontradas";
        el("btnQuizRepasar")?.classList.add("d-none");
        const segundos = Math.floor((Date.now() - estado.memoria.inicio) / 1000);
        const precision = estado.memoria.intentos > 0 ? Math.round((estado.memoria.aciertos / estado.memoria.intentos) * 100) : 0;
        mostrarBloque("quizResultados");
        el("quizResultadoIcono").textContent = precision >= 80 ? "🏆" : precision >= 50 ? "🙂" : "💪";
        el("quizResultadoTitulo").textContent = "¡Memoria completada!";
        el("quizResultadoTexto").innerHTML = `Encontraste <strong>${estado.memoria.aciertos}</strong> pares en <strong>${estado.memoria.intentos}</strong> intentos y ${segundos} segundos.`;
        el("statCorrectas").textContent = estado.memoria.aciertos;
        el("statIncorrectas").textContent = Math.max(0, estado.memoria.intentos - estado.memoria.aciertos);
        el("statPorcentaje").textContent = precision + "%";
        const lista = el("quizRevisionLista");
        lista.replaceChildren();
        estado.memoria.cartas.filter(c => c.tipo === "palabra").forEach(c => {
            const fila = document.createElement("div");
            fila.className = "quiz-revision-item ok";
            fila.textContent = "✓ " + c.valor;
            lista.appendChild(fila);
        });
    }

    // ---------------------------------------------------------
    // PANTALLA: RESULTADOS FINALES (modos 1/2/3/5)
    // ---------------------------------------------------------
    function mostrarResultados() {
        mostrarBloque("quizResultados");
        destruirReproductorQuizVideo();
        const respuestas = estado.ronda.respuestas;
        const total = respuestas.length;
        const correctas = respuestas.filter((r) => r.correcta).length;
        const incorrectas = total - correctas;
        el("btnQuizRepasar")?.classList.toggle("d-none", !incorrectas);
        el("quizRevisionTitulo").textContent = "Revisión de respuestas";
        const filtro = el("quizSoloErrores");
        filtro.hidden = !incorrectas || !correctas;
        filtro.textContent = "Solo errores (" + incorrectas + ")";
        filtro.setAttribute("aria-pressed", "false");
        filtro.onclick = () => {
            const soloErrores = filtro.getAttribute("aria-pressed") !== "true";
            filtro.setAttribute("aria-pressed", String(soloErrores));
            filtro.textContent = soloErrores ? "Ver todas" : "Solo errores (" + incorrectas + ")";
            el("quizRevisionLista").querySelectorAll(".ok").forEach(fila => fila.hidden = soloErrores);
        };
        const porcentaje = total > 0 ? Math.round((correctas / total) * 100) : 0;

        el("quizResultadoIcono").textContent = porcentaje >= 80 ? "🏆" : porcentaje >= 50 ? "🙂" : "💪";
        el("quizResultadoTitulo").textContent = "¡Ronda completada!";
        el("quizResultadoTexto").innerHTML = `Obtuviste <strong>${estado.ronda.puntaje} puntos</strong>. Acertaste <strong>${correctas}</strong> de <strong>${total}</strong> preguntas.`;
        el("statCorrectas").textContent = correctas;
        el("statIncorrectas").textContent = incorrectas;
        el("statPorcentaje").textContent = porcentaje + "%";

        const lista = el("quizRevisionLista");
        lista.innerHTML = "";
        respuestas.forEach((r, i) => {
            const fila = document.createElement("div");
            fila.className = "quiz-revision-item " + (r.correcta ? "ok" : "fail");
            const datos = document.createElement("span");
            const palabra = document.createElement("strong");
            palabra.textContent = (i + 1) + ". " + r.palabra;
            const detalle = document.createElement("small");
            detalle.textContent = [r.categoria, r.nivel].filter(Boolean).join(" · ");
            datos.append(palabra, detalle);
            const resultado = document.createElement("b");
            resultado.textContent = r.correcta ? "✓ Acierto" : "↻ Repasar";
            fila.append(datos, resultado);
            lista.appendChild(fila);
        });
    }

    // ---------------------------------------------------------
    // UTILIDADES
    // ---------------------------------------------------------
    function mezclar(arr) {
        const copia = [...arr];
        for (let i = copia.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [copia[i], copia[j]] = [copia[j], copia[i]];
        }
        return copia;
    }

    // ---------------------------------------------------------
    // SONIDOS (sintetizados con Web Audio API, sin archivos externos)
    // ---------------------------------------------------------
    function obtenerAudioCtx() {
        if (!estado.audioCtx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (AC) estado.audioCtx = new AC();
        }
        return estado.audioCtx;
    }

    function tono(frecuencia, duracionMs, retrasoMs, tipo) {
        const ctx = obtenerAudioCtx();
        if (!ctx) return;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = tipo || "sine";
        osc.frequency.value = frecuencia;
        gain.gain.setValueAtTime(0.15, ctx.currentTime + (retrasoMs / 1000));
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (retrasoMs / 1000) + (duracionMs / 1000));
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + (retrasoMs / 1000));
        osc.stop(ctx.currentTime + (retrasoMs / 1000) + (duracionMs / 1000) + 0.05);
    }

    function reproducirSonidoCorrecto() {
        tono(587, 120, 0, "triangle");
        tono(880, 160, 110, "triangle");
    }

    function reproducirSonidoIncorrecto() {
        tono(220, 220, 0, "sawtooth");
        vibrarError();
    }

    // Vibración corta al equivocarse (si el dispositivo/navegador lo permite).
    // Safari/iOS no soporta navigator.vibrate: falla en silencio.
    function vibrarError() {
        if (navigator.vibrate) {
            try { navigator.vibrate(200); } catch (e) { /* no soportado o bloqueado */ }
        }
    }

    // ---------------------------------------------------------
    // NOTA: la lógica de "pantalla completa" del botón ⛶ vivía antes
    // acá, pero ese botón (#btnQuizFullscreen) es compartido por TODOS
    // los juegos de la sección Jugar (Quiz, Completar, Unir, Matemáticas),
    // no solo por este módulo. Ahora vive centralizada en script.js
    // (alternarPantallaCompletaJugar / salirDePantallaCompletaJugar),
    // para que el botón funcione sin importar qué juego esté activo.
    // ---------------------------------------------------------

    // ---------------------------------------------------------
    // VOLVER AL MENÚ (sin salir de la sección Quiz)
    // Se usa desde la pregunta activa o el modo memoria para elegir
    // otro nivel/modo sin tener que "Salir" del todo.
    // ---------------------------------------------------------
    function cerrarConfirmacionVolverQuiz() {
        const anterior = el("quizConfirmarVolver");
        if (anterior) anterior.remove();
    }

    function mostrarConfirmacionVolverQuiz(alConfirmar) {
        cerrarConfirmacionVolverQuiz();

        const capa = document.createElement("div");
        capa.id = "quizConfirmarVolver";
        capa.className = "quiz-confirm-overlay";
        capa.innerHTML = `
            <div class="quiz-confirm-card" role="dialog" aria-modal="true" aria-labelledby="quizConfirmTitulo">
                <div class="quiz-confirm-icono" aria-hidden="true">↩️</div>
                <h5 id="quizConfirmTitulo" class="quiz-confirm-titulo">¿Volver al menú?</h5>
                <p class="quiz-confirm-texto">La partida actual se cerrará.</p>
                <div class="quiz-confirm-acciones">
                    <button type="button" class="quiz-confirm-seguir">Seguir jugando</button>
                    <button type="button" class="quiz-confirm-volver">Volver al menú</button>
                </div>
            </div>`;

        document.body.appendChild(capa);

        const seguir = capa.querySelector(".quiz-confirm-seguir");
        const volver = capa.querySelector(".quiz-confirm-volver");
        const cerrar = () => cerrarConfirmacionVolverQuiz();

        if (seguir) seguir.addEventListener("click", cerrar);
        if (volver) volver.addEventListener("click", () => {
            cerrar();
            alConfirmar();
        });
        capa.addEventListener("click", (ev) => {
            if (ev.target === capa) cerrar();
        });
        setTimeout(() => { if (seguir) seguir.focus(); }, 30);
    }

    function ejecutarVolverAlMenuQuiz() {
        detenerTemporizador();
        cancelarAvanceAutomatico();
        detenerCronoMemoria();
        destruirReproductorQuizVideo();
        const params = new URLSearchParams(window.location.search);
        if(params.get("vista") === "herramientas-jugar" && params.get("juego") === "quiz" && params.get("pantalla") === "partida" && window.history.length > 1){
            window.history.back();
            return;
        }
        mostrarIntro();
    }

    function volverAlMenu() {
        const rondaEnCurso = !el("quizActivo").classList.contains("d-none") && estado.ronda.preguntas.length > 0 && estado.ronda.indice < estado.ronda.preguntas.length;
        const memoriaEnCurso = !el("quizMemoria").classList.contains("d-none") && estado.memoria.cartas.length > 0 && estado.memoria.aciertos < estado.memoria.cartas.length / 2;
        if (rondaEnCurso || memoriaEnCurso) {
            mostrarConfirmacionVolverQuiz(ejecutarVolverAlMenuQuiz);
            return;
        }
        ejecutarVolverAlMenuQuiz();
    }

    // ---------------------------------------------------------
    // SALIR / REINICIAR
    // ---------------------------------------------------------
    function salir() {
        detenerTemporizador();
        cancelarAvanceAutomatico();
        detenerCronoMemoria();
        destruirReproductorQuizVideo();
    }

    function reiniciar() {
        mostrarIntro();
    }

    // ---------------------------------------------------------
    // ENLAZAR BOTONES ESTÁTICOS (una sola vez)
    // ---------------------------------------------------------
    function enlazarEventos() {
        // iniciar() puede llamarse cada vez que el usuario vuelve a entrar al
        // Quiz. Sin esta guardia se acumulaban listeners: al tocar "Elegir
        // nivel" uno abría el panel y el siguiente lo volvía a cerrar,
        // dando la impresión de que el botón no funcionaba.
        if (enlazarEventos._armado) return;
        enlazarEventos._armado = true;

        const btnEmpezar = el("btnEmpezarQuiz");
        if (btnEmpezar) btnEmpezar.addEventListener("click", empezarPartida);

        const btnRapido = el("btnQuizJugarRapido");
        if (btnRapido) btnRapido.addEventListener("click", () => {
            // JUGAR usa la configuración que esté elegida. Al entrar por
            // primera vez sigue siendo Todos + Aleatorio, pero si la persona
            // cambia nivel o modo, JUGAR respeta esa elección.
            empezarPartida();
        });

        function alternarPanelQuiz(panelId, botonId, otroPanelId, otroBotonId) {
            const panel = el(panelId);
            const boton = el(botonId);
            const otroPanel = el(otroPanelId);
            const otroBoton = el(otroBotonId);
            if (!panel || !boton) return;
            const abrir = panel.classList.contains("d-none");
            panel.classList.toggle("d-none", !abrir);
            boton.setAttribute("aria-expanded", abrir ? "true" : "false");
            if (otroPanel) otroPanel.classList.add("d-none");
            if (otroBoton) otroBoton.setAttribute("aria-expanded", "false");
        }

        function instalarBotonConfigQuiz(boton, panelId, otroPanelId, otroBotonId){
            if(!boton) return;

            let ultimaActivacion = 0;
            const activar = (evento) => {
                const ahora = Date.now();
                if(ahora - ultimaActivacion < 450) return;
                ultimaActivacion = ahora;

                if(evento && evento.type !== "click"){
                    evento.preventDefault();
                    evento.stopPropagation();
                }

                alternarPanelQuiz(panelId, boton.id, otroPanelId, otroBotonId);
            };

            // pointerup es más fiable que click en Chrome Android cuando la
            // página tiene elementos fijos/overlays y el teclado o viewport
            // acaba de cambiar.
            if(window.PointerEvent){
                boton.addEventListener("pointerup", activar, { passive: false });
            }
            boton.addEventListener("click", activar);
        }

        instalarBotonConfigQuiz(
            el("btnQuizNivel"),
            "quizPanelNivel",
            "quizPanelModo",
            "btnQuizModo"
        );

        instalarBotonConfigQuiz(
            el("btnQuizModo"),
            "quizPanelModo",
            "quizPanelNivel",
            "btnQuizNivel"
        );

        el("btnQuizRepasar")?.addEventListener("click", repasarErrores);
        const btnSiguiente = el("btnSiguientePregunta");
        if (btnSiguiente) btnSiguiente.addEventListener("click", siguientePregunta);

        const btnReiniciar = el("btnReiniciarQuiz");
        if (btnReiniciar) btnReiniciar.addEventListener("click", reiniciar);

        const btnMenuActivo = el("btnQuizMenuActivo");
        if (btnMenuActivo) btnMenuActivo.addEventListener("click", volverAlMenu);

        const btnMenuMemoria = el("btnQuizMenuMemoria");
        if (btnMenuMemoria) btnMenuMemoria.addEventListener("click", volverAlMenu);

          const btnSalir = el("btnQuizSalir");
        if (btnSalir) btnSalir.addEventListener("click", () => {
            salir();
            if (window.AlfabetizacionV2 && typeof AlfabetizacionV2.detenerJuegosActivos === "function") AlfabetizacionV2.detenerJuegosActivos();
            const seccion = el("seccionQuiz");
            if (seccion) seccion.classList.add("d-none");
        });

        const btnSalirResultados = el("btnQuizSalirResultados");
        if (btnSalirResultados) btnSalirResultados.addEventListener("click", () => {
            // Antes esto solo ocultaba #seccionQuiz "a mano", sin pasar por
            // ocultarQuiz()/volverAlMenuHerramientasMovilSiCorresponde() de
            // script.js (las mismas que usa el botón "Salir" de arriba, ver
            // #btnQuizSalir). En móvil eso dejaba la pantalla en blanco,
            // porque nadie volvía a mostrar el menú grande de Herramientas.
            // Reusamos esas mismas funciones globales para que el
            // comportamiento sea idéntico sin importar desde qué botón
            // "Salir" se dispare.
            if (typeof window.ocultarQuiz === "function") {
                window.ocultarQuiz();
            } else {
                // Reserva por si script.js no llegó a definirla todavía.
                salir();
                if (window.AlfabetizacionV2 && typeof AlfabetizacionV2.detenerJuegosActivos === "function") AlfabetizacionV2.detenerJuegosActivos();
                const seccion = el("seccionQuiz");
                if (seccion) seccion.classList.add("d-none");
            }
            if (typeof window.volverAlMenuHerramientasMovilSiCorresponde === "function") {
                window.volverAlMenuHerramientasMovilSiCorresponde();
            }
        });

        // El botón de pantalla completa (#btnQuizFullscreen) y sus
        // listeners de fullscreenchange ahora se manejan de forma
        // centralizada en script.js (ver alternarPantallaCompletaJugar),
        // porque ese botón es compartido por todos los juegos de Jugar.
    }

    // ---------------------------------------------------------
    // PUNTO DE ENTRADA PÚBLICO
    // Se llama desde script.js cada vez que el usuario abre la
    // sección Quiz (botón "Quiz" del menú superior).
    // ---------------------------------------------------------
    function iniciar() {
        enlazarEventos();
        cargarBanco(false);
    }

    // Precarga automática al abrir la página (no depende de que el
    // usuario abra la sección Quiz): si hay una copia en caché (aunque
    // esté vencida), la usamos de inmediato para que el buscador y el
    // cuadro "Señas" de estadísticas muestren datos apenas carga la
    // página, en vez de esperar a que termine la petición de red.
    // NOTA: este bloque vive DENTRO del módulo (antes del cierre del
    // IIFE) a propósito, porque necesita leerCache/estado/fetchRemoto,
    // que son privados de QuizV2 y no existen fuera de este scope.
    document.addEventListener("DOMContentLoaded", () => {
        const cacheInicial = leerCache(true);
        if (cacheInicial && cacheInicial.length) {
            estado.banco = cacheInicial;
            notificarBancoListo();
        }

        // Precargamos (o refrescamos) las preguntas desde Google Sheets en
        // segundo plano. La petición usa JSONP (una etiqueta <script>), que
        // no bloquea el renderizado de la página, así que no hace falta
        // esperar a que el navegador esté "idle" ni retrasarla con un
        // setTimeout: se dispara de una vez para que los datos reales
        // lleguen lo antes posible.
        fetchLocal(true);
    });

    // obtenerBanco() se usa desde script.js para que el buscador principal
    // del diccionario también pueda mostrar palabras de la Vocabulario (las que
    // usa este Quiz). Devolvemos la referencia viva a estado.banco, así que
    // siempre refleja el dato más reciente (incluso si todavía se está
    // precargando en segundo plano cuando se llama por primera vez).
    // asegurarBancoCargado() y onBancoListo() existen para que el buscador
    // no dependa únicamente de la precarga automática de más arriba: puede
    // forzar la carga apenas el usuario lo necesite y enterarse cuando
    // termine, sin tener que sondear el arreglo a mano.
    return { iniciar, salir, obtenerBanco: () => estado.banco, asegurarBancoCargado, onBancoListo };
})();

// Se expone explícitamente en window: una declaración "const" de nivel
// superior NO se agrega automáticamente a window, así que sin esta línea
// script.js nunca puede ver ni llamar a QuizV2 (causaba el bloqueo infinito).
window.QuizV2 = QuizV2;
