/* ============================================================
   LSPedia - Service Worker
   ------------------------------------------------------------
   Objetivos:
   - Mantener la PWA instalable y rápida.
   - Abrir el cascarón desde caché inmediatamente en visitas repetidas.
   - Actualizar recursos en segundo plano sin bloquear al usuario.
   - Reintentar una vez las lecturas de red del cascarón ante fallos breves.
   - No precargar módulos pesados que ahora se cargan bajo demanda.
   - Mantener palabras.json, busqueda-ayudas.json y web-config.json fuera del SW;
     otras fuentes pueden formar parte del cascarón según su estrategia de carga.
   - El panel /admin/ y los laboratorios quedan fuera del fallback público.
   ============================================================ */

const VERSION_APP = "v335";
const PREFIJO_CACHE = "lspedia-shell-";
const PREFIJO_RUNTIME = "lspedia-runtime-";
const CACHE_NOMBRE = PREFIJO_CACHE + VERSION_APP;
const CACHE_RUNTIME = PREFIJO_RUNTIME + VERSION_APP;
const RED_TIMEOUT_MS = 8000;
const RED_REINTENTOS = 1;

const EXTENSION_ARCHIVO_ESTATICO = /\.(?:avif|bmp|gif|ico|jpe?g|png|svg|webp|css|html?|js|mjs|json|map|webmanifest|woff2?|ttf|otf|mp3|wav|ogg|mp4|webm|pdf|txt|xml)$/i;

// Los módulos opcionales entran a la caché runtime al usarse. No compiten
// con el contenido durante la instalación inicial de la PWA.
const ARCHIVOS_CASCARON = [
    // La raíz usa este mismo respaldo offline; no descargar el HTML dos veces.
    "./index.html",
    "./licencia.html",
    "img/favicon.png",
    "img/icons/aula-virtual-recursos-v1.webp",
    "css/estilos.css",
    "css/estilos-base.css",
    "css/quiz.css",
    "css/mejoras-producto.css",
    "css/lo-nuevo-premium.css",
    "css/aprendizaje-unificado.css",
    "css/aprendizaje-colapsable.css",
    "css/accesibilidad-segura.css",
    "css/correcciones-premium.css",
    "css/fonts-poppins.css",
    "fonts/poppins/poppins-latin-500-normal.woff2",
    "fonts/poppins/poppins-latin-600-normal.woff2",
    "fonts/poppins/poppins-latin-700-normal.woff2",
    "vendor/bootstrap/5.3.7/css/bootstrap.min.css",
    "vendor/bootstrap/5.3.7/js/bootstrap.bundle.min.js",
    "css/vocabulario-layout.css",
    "css/fab-dock-delgado.css",
    "css/modo-oscuro.css",
    "css/modo-oscuro-ajustes.css",
    "css/buscador-dropdown-premium.css",
    "css/derivacion-vocabulario.css",
    "css/compatibilidad-captura-movil.css",
    "css/header-responsive-fix.css",
    "css/estilos-inline-extraidos.css",
    "js/security.js",
    "js/lspedia-core.js",
    "js/web-premium-extras.js",
    "js/ultimos30-fix.js",
    "js/header-premium-fix.js",
    "js/mi-lspedia.js",
    "js/mi-lspedia-visual.js",
    "js/mi-lspedia-secciones.js",
    "js/acciones-ficha-premium.js",
    "js/web-config.js",
    "js/web-config-v27.js",
    "js/lspedia-media.js",
    "js/accesibilidad-segura.js",
    "js/seo-institucional.js",
    "js/vocabulario-publico.js",
    "js/lazy-modules.js",
    "js/fullscreen-mobile-fix.js",
    "js/pwa-install.js",
    "js/pwa-repeat.js",
    "js/script.js",
    "js/ficha-navegacion-ui.js",
    "js/busqueda-core.js",
    "js/quiz.js",
    "js/mejoras-producto.js",
    "js/experiencia-vocabulario.js",
    "js/aprendizaje-colapsable.js",
    "js/categorias-compartir.js",
    "js/mejoras-producto-base.js",
    "js/modo-oscuro.js",
    "js/youtube-diagnostico.js",
    "js/buscador-vocabulario-rescate.js",
    "js/buscador-capas-fix.js",
    "js/buscador-movil-focus.js",
    "js/optimizacion-errores.js",
    "js/rendimiento-movil.js",
    "js/lo-nuevo.js",
    "js/i18n.js",
    "js/i18n-restaurar.js",
    "js/i18n-auto.js",
    "js/buscador-visual.js",
    "js/buscador-predictivo.js",
    "js/a-z-movil.js",
    "data/vocabulario.json",
    "data/vocabulario-definiciones.json"
];

function esperar(ms) {
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, Number(ms) || 0)));
}

async function fetchConReintento(request, opciones = {}) {
    const timeoutMs = Math.max(1000, Number(opciones.timeoutMs) || RED_TIMEOUT_MS);
    const reintentos = Math.max(0, Math.min(2, Number(opciones.reintentos ?? RED_REINTENTOS)));
    let ultimoError = null;

    for (let intento = 0; intento <= reintentos; intento += 1) {
        const controlador = typeof AbortController !== "undefined" ? new AbortController() : null;
        let temporizador = null;
        try {
            if (controlador) temporizador = setTimeout(() => controlador.abort(), timeoutMs);
            const respuesta = await fetch(request.clone(), controlador ? { signal: controlador.signal } : undefined);
            if (temporizador) clearTimeout(temporizador);
            if (!respuesta || !respuesta.ok) {
                const error = new Error("HTTP " + (respuesta ? respuesta.status : 0));
                error.status = respuesta ? respuesta.status : 0;
                throw error;
            }
            return respuesta;
        } catch (error) {
            if (temporizador) clearTimeout(temporizador);
            ultimoError = error;
            const status = Number(error && error.status) || 0;
            const reintentable = !status || status === 408 || status === 425 || status === 429 || status >= 500;
            if (!reintentable || intento >= reintentos) throw error;
            await esperar(300 * (intento + 1));
        }
    }

    throw ultimoError || new Error("No se pudo completar la solicitud de red.");
}

self.addEventListener("install", (event) => {
    event.waitUntil(caches.open(CACHE_NOMBRE).then((cache) => cache.addAll(ARCHIVOS_CASCARON)));
    self.skipWaiting();
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys().then((keys) => Promise.all(
            keys.map((key) => {
                if (
                    (key.startsWith(PREFIJO_CACHE) && key !== CACHE_NOMBRE) ||
                    (key.startsWith(PREFIJO_RUNTIME) && key !== CACHE_RUNTIME)
                ) return caches.delete(key);
                return Promise.resolve(false);
            })
        )).then(() => self.clients.claim())
    );
});

async function buscarCache(request) {
    try { return await caches.match(request); } catch { return undefined; }
}

// Una cuota agotada no debe bloquear una respuesta de red válida.
function guardar(event, nombre, clave, respuesta) {
    if (respuesta.status !== 200 || respuesta.redirected ||
        /(?:no-store|private)/i.test(respuesta.headers.get("Cache-Control") || "")) return;
    const copia = respuesta.clone();
    event.waitUntil(caches.open(nombre).then(cache => cache.put(clave, copia)).catch(() => {}));
}

self.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET" || request.cache === "no-store" ||
        request.headers.has("Range") || request.headers.has("Authorization")) return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) return;
    // La zona autenticada y su configuración no usan caché ni fallback público.
    if (url.pathname === "/miembros" || url.pathname.startsWith("/miembros/") ||
        url.pathname === "/aula" || url.pathname.startsWith("/aula/")) return;

    if (url.pathname === "/lab-senas-ia.html" || url.pathname === "/lab-juego-educativo.html") {
        event.respondWith(fetch(request).catch(() => Response.error()));
        return;
    }

    if (
        url.pathname.includes("/data/palabras.json") ||
        url.pathname.includes("/data/busqueda-ayudas.json") ||
        url.pathname.includes("/data/web-config.json")
    ) return;

    const esRutaSeoEstatica = /^\/(?:categoria|coleccion|diccionario|vocabulario)\//.test(url.pathname);
    if (request.mode === "navigate" && esRutaSeoEstatica) {
        event.respondWith(fetchConReintento(request, { timeoutMs: 10000, reintentos: 1 })
            .catch(() => Response.error()));
        return;
    }

    if (request.mode === "navigate" && EXTENSION_ARCHIVO_ESTATICO.test(url.pathname)) return;

    if (request.mode === "navigate") {
        event.respondWith((async () => {
            // HTML siempre network-first. Devolver primero index.html desde
            // caché dejaba a usuarios/PWA ejecutando referencias antiguas de
            // script.js incluso después de un despliegue correcto.
            const network = await fetchConReintento(request).then(async (response) => {
                guardar(event, CACHE_RUNTIME, request, response);
                if (url.pathname === "/") guardar(event, CACHE_NOMBRE, "./index.html", response);
                return response;
            }).catch(() => null);
            if (network) return network;
            const runtime = await buscarCache(request);
            return runtime || await buscarCache("./index.html") || Response.error();
        })());
        return;
    }

    event.respondWith((async () => {
        // Librerías de terceros alojadas aquí (vendor/<nombre>/<versión>/...): la versión va en la
        // ruta, así que un archivo nunca cambia bajo la misma URL. Se sirven de caché sin esperar
        // a la red; si no están, se piden y se guardan.
        if (url.pathname.startsWith("/vendor/")) {
            const guardado = await buscarCache(request);
            if (guardado) return guardado;
            const respuesta = await fetchConReintento(request).catch(() => null);
            if (!respuesta) return Response.error();
            guardar(event, CACHE_RUNTIME, request, respuesta);
            return respuesta;
        }

        // JS/CSS/JSON críticos también son network-first para que una nueva
        // versión entre en vigor en la misma visita. La caché queda como
        // respaldo offline, no como fuente prioritaria de código obsoleto.
        const esCodigoODatos = /\.(?:js|mjs|css|json)$/i.test(url.pathname);
        if(esCodigoODatos){
            const network = await fetchConReintento(request).then(async (response) => {
                guardar(event, CACHE_RUNTIME, request, response);
                return response;
            }).catch(() => null);
            if(network) return network;
            return await buscarCache(request) || Response.error();
        }

        const cached = await buscarCache(request);
        const networkPromise = fetchConReintento(request).then(async (response) => {
            guardar(event, CACHE_RUNTIME, request, response);
            return response;
        }).catch(() => null);

        if (cached) {
            event.waitUntil(networkPromise);
            return cached;
        }
        const network = await networkPromise;
        if (network) return network;
        return Response.error();
    })());
    return;
});




