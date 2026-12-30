// El navegador (Chrome sobre todo) recuerda por su cuenta la posición de
// scroll de cada entrada del historial y la vuelve a aplicar solo al
// recargar la página, incluso si el JS de acá nunca pidió ese scroll.
// Eso es justo lo que seguía cortando el encabezado de "Vocabulario" al
// entrar directo por "?vista=vocabulario": el scroll automático del
// propio navegador ganaba por encima del window.scrollTo({top:0}) de
// abajo. Con "manual" apagamos esa restauración automática, y dejamos
// que sea siempre nuestro propio código (más abajo) el que decida dónde
// arranca la página.
if ("scrollRestoration" in history) {
    history.scrollRestoration = "manual";
}

const buscar = document.getElementById("buscar");
const btnBuscar = document.getElementById("btnBuscar");
const sugerencias = document.getElementById("sugerencias");
const resultado = document.getElementById("resultado");

const bloqueBuscador = document.getElementById("bloqueBuscador");
const bloqueBuscadorCategorias = document.getElementById("bloqueBuscadorCategorias");
const buscarCategorias = document.getElementById("buscarCategorias");
const sugerenciasCategorias = document.getElementById("sugerenciasCategorias");
const resultadoCategorias = document.getElementById("resultadoCategorias");

const totalPalabras = document.getElementById("totalPalabras");
const totalCategorias = document.getElementById("totalCategorias");
const totalVideos = document.getElementById("totalVideos");

const panelCategorias = document.getElementById("panelCategorias");
const ultimasPalabras = document.getElementById("ultimasPalabras");
const ultimasPalabrasCategorias = document.getElementById("ultimasPalabrasCategorias");
const seccionHistorial = document.getElementById("seccionHistorial");
const seccionFavoritos = document.getElementById("seccionFavoritos");
const listaHistorial = document.getElementById("listaHistorial");
const listaFavoritos = document.getElementById("listaFavoritos");

// Convierte el texto plano de la definición (tal como se escribe en el
// Google Sheet) a HTML seguro para mostrar en la ficha de la palabra:
//   - Escapa cualquier HTML que venga en el texto (evita romper el layout
//     o inyectar markup si alguien pega algo raro en el Sheet).
//   - *texto* -> <strong>texto</strong> (negrita simple estilo markdown).
//   - Saltos de línea reales -> <br> (para que los \n del Sheet se vean).
// Uso: en el <p> de la ficha con innerHTML, NUNCA insertar p.definicion
// directo; siempre pasar por acá.
// Escapa cualquier dato externo antes de insertarlo dentro de innerHTML.
// Se usa para palabras, categorías, variantes y texto escrito por el usuario.
function escaparHtml(valor){
    return String(valor ?? "").replace(/[&<>"']/g, caracter => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[caracter]);
}

function escaparAtributoHtml(valor){
    return escaparHtml(valor);
}

function escaparCadenaJsAtributo(valor){
    return String(valor ?? "")
        .replace(/\\/g, "\\\\")
        .replace(/\'/g, "\\x27")
        .replace(/"/g, "\\x22")
        .replace(/&/g, "\\x26")
        .replace(/</g, "\\x3C")
        .replace(/>/g, "\\x3E")
        .replace(/\r/g, "\\r")
        .replace(/\n/g, "\\n");
}

// Solo permite imágenes http/https, incluidas rutas relativas del propio sitio.
function normalizarUrlImagenSegura(valor){
    const textoUrl = String(valor || "").trim();
    if(!textoUrl) return "";
    try {
        const url = new URL(textoUrl, window.location.href);
        if(url.protocol !== "http:" && url.protocol !== "https:") return "";
        return url.href;
    } catch(_error){
        return "";
    }
}

function formatearDefinicion(texto){
    if (!texto) return "";

    const div = document.createElement("div");
    div.textContent = texto;
    let seguro = div.innerHTML; // texto ya escapado (sin HTML real)

    seguro = seguro.replace(/\*(.+?)\*/g, "<strong>$1</strong>");
    seguro = seguro.replace(/\n/g, "<br>");

    return seguro;
}

// Versión para mostrar la definición como texto plano corto (ej. tarjeta
// "Seña del día", que usa textContent y no debe llevar HTML). Solo quita
// los asteriscos y cambia saltos de línea por espacio, sin generar <strong>.
function limpiarDefinicionTextoPlano(texto){
    if (!texto) return "";
    return texto.replace(/\*/g, "").replace(/\n+/g, " ").trim();
}

// El botón de menú "Favoritos" se fusionó con "Historial": un solo
// botón ("Historial") ahora abre ambos paneles, cada uno en su propio
// bloque independiente (primero Favoritos, luego Historial). Esta
// función centraliza el ocultarlos cuando se navega a otra sección.
function ocultarPanelesGuardados(){
    seccionHistorial.classList.add("d-none");
    if(seccionFavoritos) seccionFavoritos.classList.add("d-none");
}

const CLAVE_FAVORITOS = "lspedia_favoritos";
const CLAVE_HISTORIAL = "lspedia_historial";


// ============================================================
// PROGRESO PERSONAL — PALABRAS VISTAS Y CONTINUAR
// ------------------------------------------------------------
// Guarda SOLO en este dispositivo qué palabras se han abierto. No requiere
// cuenta, no se envía a un servidor y no modifica Favoritos/Historial.
// Se usa para mostrar en el Inicio una tarjeta "Tu progreso" y permitir
// continuar desde la última palabra explorada.
const CLAVE_PROGRESO_PALABRAS = "lspedia_progreso_palabras_v1";
const MAX_PROGRESO_PALABRAS = 800;

function leerProgresoPalabras(){
    try {
        const guardado = JSON.parse(localStorage.getItem(CLAVE_PROGRESO_PALABRAS) || "null");
        if(!guardado || typeof guardado !== "object") return { version: 1, items: [] };
        const items = Array.isArray(guardado.items) ? guardado.items : [];
        return { version: 1, items };
    } catch(error){
        console.warn("No se pudo leer el progreso personal:", error);
        return { version: 1, items: [] };
    }
}

function guardarProgresoPalabras(progreso){
    try {
        localStorage.setItem(CLAVE_PROGRESO_PALABRAS, JSON.stringify({
            version: 1,
            items: Array.isArray(progreso && progreso.items)
                ? progreso.items.slice(0, MAX_PROGRESO_PALABRAS)
                : []
        }));
    } catch(error){
        console.warn("No se pudo guardar el progreso personal:", error);
    }
}

function registrarProgresoPalabra(p){
    if(!p || !p.palabra) return;
    const referencia = obtenerIdPalabra(p);
    if(!referencia) return;

    const fuente = obtenerFuentePalabra(p);
    const clave = fuente + ":" + referencia;
    const ahora = Date.now();
    const progreso = leerProgresoPalabras();
    const existente = progreso.items.find(item => item && item.clave === clave);

    if(existente){
        existente.ultimaVez = ahora;
        existente.visitas = Math.max(1, Number(existente.visitas) || 1) + 1;
        existente.palabra = String(p.palabra || existente.palabra || "").trim();
        existente.categoria = String(p.categoria || existente.categoria || "").trim();
    } else {
        progreso.items.push({
            clave,
            referencia,
            fuente,
            palabra: String(p.palabra || "").trim(),
            categoria: String(p.categoria || "").trim(),
            primeraVez: ahora,
            ultimaVez: ahora,
            visitas: 1
        });
    }

    progreso.items.sort((a, b) => (Number(b.ultimaVez) || 0) - (Number(a.ultimaVez) || 0));
    progreso.items = progreso.items.slice(0, MAX_PROGRESO_PALABRAS);
    guardarProgresoPalabras(progreso);
    actualizarPanelProgresoPersonal();
}

function obtenerUltimaPalabraProgreso(){
    const progreso = leerProgresoPalabras();
    return progreso.items
        .filter(item => item && item.referencia && item.palabra)
        .sort((a, b) => (Number(b.ultimaVez) || 0) - (Number(a.ultimaVez) || 0))[0] || null;
}

function abrirUltimaPalabraProgreso(){
    const ultima = obtenerUltimaPalabraProgreso();
    if(!ultima) return;

    if(ultima.fuente === "vocabulario"){
        if(typeof mostrarPalabraVocabularioPorReferencia === "function"){
            mostrarPalabraVocabularioPorReferencia(ultima.referencia);
            return;
        }
        window.location.href = window.location.pathname
            + "?vista=vocabulario&p=" + encodeURIComponent(ultima.referencia)
            + "&fuente=vocabulario";
        return;
    }

    const palabra = buscarPalabraPorReferencia(ultima.referencia, App.datos);
    if(palabra){
        mostrarPalabra(palabra);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
    }

    window.location.href = window.location.pathname + "?p=" + encodeURIComponent(ultima.referencia);
}

function asegurarPanelProgresoPersonal(){
    const bloque = document.getElementById("bloqueBuscador");
    if(!bloque) return null;

    let panel = document.getElementById("panelProgresoPersonal");
    if(panel) return panel;

    panel = document.createElement("section");
    panel.id = "panelProgresoPersonal";
    panel.className = "panel-progreso-personal d-none";
    panel.setAttribute("aria-label", "Tu progreso en LSPedia");
    panel.innerHTML = `
        <div class="progreso-personal-icono" aria-hidden="true"><span>✓</span></div>
        <div class="progreso-personal-contenido">
            <div class="progreso-personal-etiqueta">TU PROGRESO</div>
            <div class="progreso-personal-titulo" id="progresoPersonalTitulo">Has explorado 0 palabras</div>
            <div class="progreso-personal-ultima" id="progresoPersonalUltima"></div>
            <div class="progreso-personal-privacidad">Guardado solo en este dispositivo.</div>
        </div>
        <button type="button" class="progreso-personal-continuar" id="btnContinuarProgreso">
            Continuar
            <span aria-hidden="true">→</span>
        </button>`;

    bloque.appendChild(panel);
    const boton = panel.querySelector("#btnContinuarProgreso");
    if(boton) boton.addEventListener("click", abrirUltimaPalabraProgreso);
    return panel;
}

function actualizarPanelProgresoPersonal(){
    const panel = asegurarPanelProgresoPersonal();
    if(!panel) return;

    const progreso = leerProgresoPalabras();
    const items = progreso.items.filter(item => item && item.referencia && item.palabra);
    if(items.length === 0){
        panel.classList.add("d-none");
        return;
    }

    items.sort((a, b) => (Number(b.ultimaVez) || 0) - (Number(a.ultimaVez) || 0));
    const ultima = items[0];
    const titulo = panel.querySelector("#progresoPersonalTitulo");
    const ultimaEl = panel.querySelector("#progresoPersonalUltima");
    const boton = panel.querySelector("#btnContinuarProgreso");

    if(titulo) titulo.textContent = `Has explorado ${items.length} ${items.length === 1 ? "palabra" : "palabras"}`;
    if(ultimaEl) ultimaEl.textContent = `Continúa desde: ${ultima.palabra}`;
    if(boton) boton.setAttribute("aria-label", `Continuar desde ${ultima.palabra}`);
    panel.classList.remove("d-none");
}

// El script se carga al final de <body>, pero el banco de palabras puede
// terminar de llegar después. La tarjeta solo necesita localStorage, así que
// puede pintarse desde ya y se refresca de nuevo al terminar de cargar.
setTimeout(actualizarPanelProgresoPersonal, 0);
window.addEventListener("load", actualizarPanelProgresoPersonal, { once: true });

// Recuerda qué categoría está abierta (si hay alguna) para poder
// refrescarla automáticamente si llegan datos nuevos del banco del Quiz.
let categoriaActualMostrada = null;
let coleccionActualMostrada = null;

// Conserva el destino original de una apertura directa antes de que cualquier
// clic simulado de Vocabulario cambie la URL. Es la referencia estable para
// categorías/colecciones compartidas.
let destinoVocabularioInicialPendiente = (() => {
    try {
        const params = new URLSearchParams(window.location.search);
        const vista = String(params.get("vista") || "").toLowerCase();
        if(vista !== "vocabulario" && vista !== "temas") return null;
        const coleccion = String(params.get("coleccion") || "").trim();
        const categoria = String(params.get("categoria") || "").trim();
        if(coleccion) return { tipo: "coleccion", nombre: coleccion };
        if(categoria) return { tipo: "categoria", nombre: categoria };
    } catch(_error){}
    return null;
})();

// Mismas 7 velocidades que tenía el selector anterior, ahora con
// control tortuga 🐢 / conejo 🐇 igual que en el módulo Alfabetización.
const VELOCIDADES_PALABRA = [0.6, 0.8, 0.9, 1, 1.2, 1.6, 2];
let palabraVelocidadIndex = 3; // 1x

// --- EVENTOS DEL MENÚ SUPERIOR ---
const btnLogo = document.getElementById("btnLogo");
if(btnLogo) {
    btnLogo.addEventListener("click", (e) => {
        e.preventDefault();
        window.location.href = window.location.pathname; 
    });
}

// El botón "Buscar" (🔍, antes "Inicio") YA NO recarga la página: una
// recarga completa siempre dispara la pantalla de carga (splash), por
// más corta que sea. En su lugar, resetea la vista a la pantalla
// principal (igual que hacía "Inicio" antes de mostrar resultados) y
// deja el buscador enfocado al instante, sin ningún parpadeo/carga de
// por medio.
const btnInicio = document.getElementById("btnInicio");
if(btnInicio) {
    btnInicio.addEventListener("click", (e) => {
        e.preventDefault();
        irAlBuscador();
    });
}

// ÍNDICE ALFABÉTICO COMPACTO
// El control A-Z vive al lado del buscador y arranca cerrado tanto en móvil
// como en escritorio. Al entrar a Vocabulario/Temas se cierra y se oculta;
// al volver a Inicio se muestra de nuevo, sin duplicar navegación.
function actualizarEstadoIndiceAlfabetico(){
    const indice = document.getElementById("indiceAlfabetico");
    const btn = document.getElementById("btnToggleAbc");
    if(!indice || !btn) return;

    const abierto = indice.classList.contains("show") || btn.getAttribute("aria-expanded") === "true";
    btn.setAttribute("aria-label", abierto ? "Cerrar índice alfabético A a Z" : "Abrir índice alfabético A a Z");
    btn.setAttribute("title", abierto ? "Cerrar índice alfabético" : "Abrir índice alfabético");
}

function desplegarIndiceAlfabetico(){
    const filaBoton = document.getElementById("filaBotonIndiceAlfabetico");
    const filaIndice = document.getElementById("filaIndiceAlfabetico");
    if(filaBoton) filaBoton.style.display = "";
    if(filaIndice) filaIndice.style.display = "";
    actualizarEstadoIndiceAlfabetico();
}

function colapsarIndiceAlfabetico(){
    const indice = document.getElementById("indiceAlfabetico");
    const btn = document.getElementById("btnToggleAbc");
    if(!indice || !btn) return;

    if(indice.classList.contains("show")){
        if(typeof bootstrap !== "undefined" && bootstrap.Collapse){
            const instancia = bootstrap.Collapse.getInstance(indice) || new bootstrap.Collapse(indice, { toggle: false });
            instancia.hide();
        } else {
            indice.classList.remove("show");
            btn.setAttribute("aria-expanded", "false");
        }
    } else {
        btn.setAttribute("aria-expanded", "false");
    }
    actualizarEstadoIndiceAlfabetico();
}

const indiceAlfabeticoCompacto = document.getElementById("indiceAlfabetico");
if(indiceAlfabeticoCompacto){
    indiceAlfabeticoCompacto.addEventListener("shown.bs.collapse", actualizarEstadoIndiceAlfabetico);
    indiceAlfabeticoCompacto.addEventListener("hidden.bs.collapse", actualizarEstadoIndiceAlfabetico);
}

// ÍNDICE ALFABÉTICO DE VOCABULARIO
// Es independiente del índice del Diccionario: usa el azul de esta sección,
// arranca cerrado y se reinicia cada vez que se entra a Vocabulario.
function actualizarEstadoIndiceVocabulario(){
    const indice = document.getElementById("indiceAlfabeticoVocabulario");
    const btn = document.getElementById("btnToggleAbcVocabulario");
    if(!indice || !btn) return;

    const abierto = indice.classList.contains("show") || btn.getAttribute("aria-expanded") === "true";
    btn.setAttribute("aria-label", abierto ? "Cerrar índice alfabético de Vocabulario A a Z" : "Abrir índice alfabético de Vocabulario A a Z");
    btn.setAttribute("title", abierto ? "Cerrar índice alfabético de Vocabulario" : "Abrir índice alfabético de Vocabulario");
}

function colapsarIndiceVocabulario(){
    const indice = document.getElementById("indiceAlfabeticoVocabulario");
    const btn = document.getElementById("btnToggleAbcVocabulario");
    if(!indice || !btn) return;

    if(indice.classList.contains("show")){
        if(typeof bootstrap !== "undefined" && bootstrap.Collapse){
            const instancia = bootstrap.Collapse.getInstance(indice) || new bootstrap.Collapse(indice, { toggle: false });
            instancia.hide();
        } else {
            indice.classList.remove("show");
            btn.setAttribute("aria-expanded", "false");
        }
    } else {
        btn.setAttribute("aria-expanded", "false");
    }
    actualizarEstadoIndiceVocabulario();
}

const indiceAlfabeticoVocabulario = document.getElementById("indiceAlfabeticoVocabulario");
if(indiceAlfabeticoVocabulario){
    indiceAlfabeticoVocabulario.addEventListener("shown.bs.collapse", actualizarEstadoIndiceVocabulario);
    indiceAlfabeticoVocabulario.addEventListener("hidden.bs.collapse", actualizarEstadoIndiceVocabulario);
}

// --- NAVEGACIÓN Y HISTORIAL DEL NAVEGADOR ---
// Cada pantalla importante de LSPedia tiene ahora una URL propia. Al usar
// pushState (en vez de replaceState) el botón Atrás/Adelante del navegador
// puede recorrer Diccionario, Vocabulario, Herramientas, palabras, letras y
// categorías como una navegación normal.
//
// Mientras estamos RESPONDIENDO a un evento popstate se activa esta bandera:
// así las funciones de pantalla pueden reutilizarse para reconstruir la vista
// sin volver a crear otra entrada y sin formar un bucle de historial.
let restaurandoHistorialNavegador = false;

function urlRelativaActual(){
    return window.location.pathname + window.location.search;
}

// --- IDENTIFICADORES ÚNICOS DE PALABRAS ---
// Cada registro de palabras.json tiene un `id` estable. Desde esta versión las
// URLs, Favoritos e Historial usan ese ID en vez del texto visible de la
// palabra. buscarPalabraPorReferencia() también acepta el nombre antiguo para
// que enlaces ya compartidos como ?p=Tesis sigan funcionando.
function crearSlugIdPalabra(valor){
    return String(valor || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

function obtenerFuentePalabra(p){
    const fuente = String((p && p._fuenteLspedia) || "").trim().toLowerCase();
    return fuente === "vocabulario" ? "vocabulario" : "diccionario";
}

function marcarFuenteVocabulario(p){
    if(!p || typeof p !== "object") return p;
    if(p._fuenteLspedia === "vocabulario") return p;
    return { ...p, _fuenteLspedia: "vocabulario" };
}

function obtenerIdPalabra(p){
    if(!p) return "";
    const id = String(p.id || "").trim();
    if(id) return id;

    const base = crearSlugIdPalabra(p.palabra) || "palabra";
    // Vocabulario todavía no tiene una columna `id`. Para que una palabra del
    // Vocabulario nunca choque con otra del Diccionario, su referencia de
    // respaldo incorpora la categoría. Si en el futuro Vocabulario trae `id`,
    // ese valor tendrá prioridad automáticamente por el bloque de arriba.
    if(obtenerFuentePalabra(p) === "vocabulario"){
        const categoria = crearSlugIdPalabra(p.categoria);
        return categoria ? base + "-" + categoria : base;
    }
    return base;
}

function construirUrlPalabra(base, p){
    const referencia = obtenerIdPalabra(p);
    if(obtenerFuentePalabra(p) === "vocabulario"){
        return base
            + "?vista=vocabulario&p=" + encodeURIComponent(referencia)
            + "&fuente=vocabulario";
    }
    return base + "?p=" + encodeURIComponent(referencia);
}

function buscarPalabraPorReferencia(referencia, coleccion = App.datos){
    const ref = String(referencia || "").trim();
    if(!ref) return null;
    const refMinuscula = ref.toLowerCase();
    const lista = Array.isArray(coleccion) ? coleccion : [];

    return lista.find(p => p && obtenerIdPalabra(p).toLowerCase() === refMinuscula)
        || lista.find(p => p && p.palabra && String(p.palabra).trim().toLowerCase() === refMinuscula)
        || null;
}

function migrarListaGuardadaAIds(clave){
    try {
        const lista = JSON.parse(localStorage.getItem(clave) || "[]");
        if(!Array.isArray(lista)) return;
        const migrada = [];

        lista.forEach(referencia => {
            const p = buscarPalabraPorReferencia(referencia, App.datos);
            const nuevaReferencia = p ? obtenerIdPalabra(p) : String(referencia || "").trim();
            if(nuevaReferencia && !migrada.includes(nuevaReferencia)) migrada.push(nuevaReferencia);
        });

        if(JSON.stringify(lista) !== JSON.stringify(migrada)){
            localStorage.setItem(clave, JSON.stringify(migrada));
        }
    } catch(error){
        console.warn("No se pudo migrar una lista guardada a IDs:", error);
    }
}

function migrarFavoritosEHistorialAIds(){
    migrarListaGuardadaAIds(CLAVE_FAVORITOS);
    migrarListaGuardadaAIds(CLAVE_HISTORIAL);
}

// --- SEO DINÁMICO PARA CADA PALABRA ---
// LSPedia es una SPA: al abrir ?p=Palabra no se carga otro HTML, por eso
// actualizamos título, descripción, canonical, Open Graph, Twitter y JSON-LD
// desde JavaScript. Al salir de la ficha se restauran los valores generales.
const SEO_LSPEDIA_BASE = {
    titulo: "LSPedia - Diccionario visual de español con apoyo en Lengua de Señas Peruana",
    descripcion: "Diccionario visual gratuito para aprender y comprender palabras en español con apoyo de videos en Lengua de Señas Peruana (LSP).",
    ogTitulo: "LSPedia - Diccionario visual de español con apoyo en Lengua de Señas Peruana",
    ogDescripcion: "Diccionario visual gratuito para aprender y comprender palabras en español con apoyo de videos en Lengua de Señas Peruana (LSP).",
    url: "https://lspedia.site/",
    imagen: "https://lspedia.site/img/lspedia.png"
};

function cambiarMetaPorId(id, atributo, valor){
    const elemento = document.getElementById(id);
    if(elemento && valor) elemento.setAttribute(atributo, valor);
}

function limpiarTextoSeo(valor){
    return String(valor || "")
        .replace(/<[^>]*>/g, " ")
        .replace(/\*/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

function recortarTextoSeo(texto, maximo = 158){
    const limpio = limpiarTextoSeo(texto);
    if(limpio.length <= maximo) return limpio;
    const cortado = limpio.slice(0, maximo - 1);
    const ultimoEspacio = cortado.lastIndexOf(" ");
    return (ultimoEspacio > 90 ? cortado.slice(0, ultimoEspacio) : cortado).trim() + "…";
}

function normalizarReferenciaSeo(valor){
    return String(valor || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

function tieneImagenSeoPublicable(valor){
    const principal = String(valor || "").split(",", 1)[0].trim();
    if(!principal) return false;
    const tienePrefijo = /^(?:https?:\/\/|\/|\.\.?\/|img\/)/i.test(principal);
    const tieneExtension = /\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#].*)?$/i.test(principal);
    return tienePrefijo && tieneExtension;
}

function tienePaginaSeoPublicada(p){
    if(!p || typeof p !== "object") return false;
    const palabra = String(p.palabra || "").trim();
    const categoria = String(p.categoria || "").trim();
    const imagenOk = tieneImagenSeoPublicable(p.imagen);
    if(!palabra || !categoria || !imagenOk) return false;
    if(obtenerFuentePalabra(p) === "vocabulario") return true;
    return Boolean(String(p.definicion || "").trim());
}

function urlCanonicaPalabra(palabraOReferencia){
    let referencia = palabraOReferencia;
    let fuente = "diccionario";

    if(palabraOReferencia && typeof palabraOReferencia === "object"){
        if(!tienePaginaSeoPublicada(palabraOReferencia)){
            return SEO_LSPEDIA_BASE.url;
        }
        referencia = obtenerIdPalabra(palabraOReferencia);
        fuente = obtenerFuentePalabra(palabraOReferencia);
    }

    const referenciaSeo = normalizarReferenciaSeo(referencia);
    if(!referenciaSeo) return SEO_LSPEDIA_BASE.url;

    return SEO_LSPEDIA_BASE.url
        + (fuente === "vocabulario" ? "vocabulario/" : "diccionario/")
        + encodeURIComponent(referenciaSeo)
        + "/";
}

function obtenerImagenSeoPalabra(palabra){
    const primeraImagen = String((palabra && palabra.imagen) || "")
        .split(",")
        .map(v => v.trim())
        .find(Boolean);

    if(primeraImagen){
        try {
            return new URL(primeraImagen, SEO_LSPEDIA_BASE.url).href;
        } catch(_error) {}
    }

    const idVideo = extraerIdYouTube((palabra && palabra.video) || "");
    if(idVideo) return "https://i.ytimg.com/vi/" + idVideo + "/maxresdefault.jpg";
    return SEO_LSPEDIA_BASE.imagen;
}

function actualizarJsonLdPalabra(palabra, descripcion, url, imagen){
    let script = document.getElementById("seoPalabraJsonLd");
    if(!script){
        script = document.createElement("script");
        script.id = "seoPalabraJsonLd";
        script.type = "application/ld+json";
        document.head.appendChild(script);
    }

    const definicion = limpiarTextoSeo(palabra.definicion || descripcion);
    const datos = {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": palabra.palabra + " | LSPedia",
        "url": url,
        "description": descripcion,
        "inLanguage": "es-PE",
        "isPartOf": {
            "@type": "WebSite",
            "name": "LSPedia",
            "url": SEO_LSPEDIA_BASE.url
        },
        "mainEntity": {
            "@type": "DefinedTerm",
            "name": palabra.palabra,
            "description": definicion,
            "inDefinedTermSet": {
                "@type": "DefinedTermSet",
                "name": "LSPedia",
                "url": SEO_LSPEDIA_BASE.url
            }
        }
    };
    if(imagen) datos.image = imagen;
    script.textContent = JSON.stringify(datos);
}

function actualizarSeoPalabra(p){
    if(!p || !p.palabra) return;

    const nombre = String(p.palabra).trim();
    const definicion = limpiarTextoSeo(p.definicion);
    const titulo = nombre + ": significado con apoyo en LSP | LSPedia";
    const descripcion = recortarTextoSeo(
        definicion
            ? nombre + ": " + definicion
            : "Consulta el significado de " + nombre + " con apoyo visual y videos en Lengua de Señas Peruana (LSP) en LSPedia."
    );
    const url = urlCanonicaPalabra(p);
    const imagen = obtenerImagenSeoPalabra(p);

    document.title = titulo;
    cambiarMetaPorId("metaDescription", "content", descripcion);
    cambiarMetaPorId("canonicalLink", "href", url);
    cambiarMetaPorId("ogType", "content", "article");
    cambiarMetaPorId("ogUrl", "content", url);
    cambiarMetaPorId("ogTitle", "content", titulo);
    cambiarMetaPorId("ogDescription", "content", descripcion);
    cambiarMetaPorId("ogImage", "content", imagen);
    cambiarMetaPorId("twitterTitle", "content", titulo);
    cambiarMetaPorId("twitterDescription", "content", descripcion);
    cambiarMetaPorId("twitterImage", "content", imagen);
    actualizarJsonLdPalabra(p, descripcion, url, imagen);
}

function restaurarSeoBase(){
    document.title = SEO_LSPEDIA_BASE.titulo;
    cambiarMetaPorId("metaDescription", "content", SEO_LSPEDIA_BASE.descripcion);
    cambiarMetaPorId("canonicalLink", "href", SEO_LSPEDIA_BASE.url);
    cambiarMetaPorId("ogType", "content", "website");
    cambiarMetaPorId("ogUrl", "content", SEO_LSPEDIA_BASE.url);
    cambiarMetaPorId("ogTitle", "content", SEO_LSPEDIA_BASE.ogTitulo);
    cambiarMetaPorId("ogDescription", "content", SEO_LSPEDIA_BASE.ogDescripcion);
    cambiarMetaPorId("ogImage", "content", SEO_LSPEDIA_BASE.imagen);
    cambiarMetaPorId("twitterTitle", "content", SEO_LSPEDIA_BASE.ogTitulo);
    cambiarMetaPorId("twitterDescription", "content", SEO_LSPEDIA_BASE.ogDescripcion);
    cambiarMetaPorId("twitterImage", "content", SEO_LSPEDIA_BASE.imagen);

    const jsonLdPalabra = document.getElementById("seoPalabraJsonLd");
    if(jsonLdPalabra) jsonLdPalabra.remove();
}

function registrarUrlEnHistorial(nuevaUrl, estado = {}){
    if(restaurandoHistorialNavegador) return;

    // Cualquier navegación que ya no apunte a ?p=Palabra debe recuperar el
    // SEO general de LSPedia. Así el título/canonical de una ficha no queda
    // pegado al pasar a Inicio, Vocabulario, Herramientas, etc.
    const destino = new URL(nuevaUrl, window.location.origin);
    if(!destino.searchParams.get("p")) restaurarSeoBase();

    // Si ya estamos exactamente en esa URL no agregamos una entrada
    // duplicada; solo refrescamos el estado asociado (por ejemplo, para
    // recordar que una palabra fue abierta dentro de Vocabulario).
    if(urlRelativaActual() === nuevaUrl){
        window.history.replaceState(estado, '', nuevaUrl);
        return;
    }

    window.history.pushState(estado, '', nuevaUrl);
}

// Vocabulario es la página de inicio: la URL base ("/") y cualquier enlace sin
// vista, palabra, letra ni categoría de Diccionario abren Vocabulario.
// Diccionario tiene su propia URL (?vista=diccionario) para que recargar la
// página o usar Atrás/Adelante no cambie de pantalla.
function urlSinDestinoInicial(params){
    return !params.get("p")
        && !params.get("vista")
        && !params.get("letra")
        && !params.get("categoriaDiccionario");
}

function actualizarVistaUrl(vista){
    const vistaUrl = vista || "diccionario";
    const nuevaUrl = window.location.pathname + "?vista=" + encodeURIComponent(vistaUrl);
    registrarUrlEnHistorial(nuevaUrl, { tipo: "vista", vista: vistaUrl });
}

// El título y subtítulo de arriba del todo cambian según la vista:
// "Diccionario" (buscador general) usa el texto original, y
// "Vocabulario" (tarjetas de categorías) usa un texto propio, más
// acorde a esa sección. La primera palabra ("Diccionario" / "Vocabulario")
// va envuelta en <span class="titulo-acento"> para que se vea en azul,
// igual que en el diseño de referencia; el resto del título queda en el
// color normal (oscuro).
const TITULOS_PRINCIPALES = {
    diccionario: {
        titulo: '<span class="titulo-acento">Diccionario</span> de Lengua de Señas Peruana (LSP) y Español',
        subtituloHtml: '<div class="aviso-mision-texto"><p class="aviso-mision-linea1">🔎 Encuentra una palabra y descubre su significado con el apoyo de videos en Lengua de Señas Peruana (LSP).</p><p class="aviso-mision-publico">🧏🏻‍♂️🧏🏻‍♀️ Un espacio de consulta para personas sordas y oyentes que desean comprender mejor las palabras y comunicarse.</p></div>'
    },
    vocabulario: {
        titulo: '<span class="titulo-acento">Vocabulario</span> de Lengua de Señas Peruana (LSP)',
        subtitulo: "Las señas representan conceptos, no siempre palabras. Los términos en español son solo una referencia para facilitar la búsqueda y el aprendizaje. Las variantes regionales enriquecen la Lengua de Señas Peruana."
    }
};

function actualizarTituloPrincipal(vista){
    const datos = TITULOS_PRINCIPALES[vista];
    if(!datos) return;
    const titulo = document.getElementById("tituloPrincipal");
    const subtitulo = document.getElementById("subtituloPrincipal");
    const listaVocab = document.getElementById("vocabularioIntroLista");
    const colaboradorLSP = document.getElementById("lspModeloLinguistico");
    const creadorLSP = document.getElementById("lspCreador");
    // innerHTML (no textContent): así se conserva el <span class="titulo-acento">
    // que colorea la primera palabra en cada vista.
    if(titulo) titulo.innerHTML = datos.titulo;
    const esVocabulario = vista === "vocabulario";
    // La tarjeta del creador pertenece solo al Diccionario (la de Carlos Díaz,
    // solo a Vocabulario).
    if(creadorLSP) creadorLSP.classList.toggle("d-none", esVocabulario);
    // En Vocabulario, la lista con íconos (arriba, en el HTML) reemplaza
    // al aviso "No enseñamos lengua de señas" (Diccionario); en
    // Diccionario es al revés. El aviso usa innerHTML (no textContent)
    // porque tiene su propio ícono + 2 párrafos, no es texto plano.
    if(subtitulo) subtitulo.classList.toggle("d-none", esVocabulario);
    if(listaVocab) listaVocab.classList.toggle("d-none", !esVocabulario);
    if(colaboradorLSP) colaboradorLSP.classList.toggle("d-none", !esVocabulario);
    if(subtitulo && !esVocabulario && datos.subtituloHtml) subtitulo.innerHTML = window.LSPediaMision ? window.LSPediaMision.html() : datos.subtituloHtml;
}

// TRANSICION_SECCIONES_PRINCIPALES_JS_V1_20260909
// Las cuatro secciones principales comparten #contenidoPrincipalApp. Antes
// cambiaban de golpe; ahora una pulsación primero atenúa muy brevemente el
// contenido actual y, tras ejecutar la navegación existente, la nueva vista
// entra desde 10 px más abajo. No se reescribe ninguna función de pantalla.
const IDS_SECCIONES_PRINCIPALES = new Set([
    "btnInicio", "btnCategorias", "btnHerramientas", "btnSobreNosotros"
]);

let idSeccionPrincipalActiva = (document.querySelector(".navbar-nav .nav-link.active") || {}).id || "btnInicio";
let omitirIntercepcionTransicionPrincipal = false;
let timerEntradaSeccionPrincipal = null;

function contenidoPrincipalParaTransicion(){
    return document.getElementById("contenidoPrincipalApp");
}

function iniciarSalidaSeccionPrincipal(){
    const contenido = contenidoPrincipalParaTransicion();
    if(!contenido || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    clearTimeout(timerEntradaSeccionPrincipal);
    contenido.classList.remove("lsp-seccion-entrando");
    contenido.classList.add("lsp-seccion-saliendo");
}

function reproducirEntradaSeccionPrincipal(){
    const contenido = contenidoPrincipalParaTransicion();
    if(!contenido) return;
    contenido.classList.remove("lsp-seccion-saliendo", "lsp-seccion-entrando");

    if(window.matchMedia("(prefers-reduced-motion: reduce), (max-width: 1199.98px), (pointer: coarse)").matches) return;

    // Forzar reflow permite reiniciar la animación aunque se cambie de
    // sección varias veces seguidas.
    void contenido.offsetWidth;
    contenido.classList.add("lsp-seccion-entrando");
    clearTimeout(timerEntradaSeccionPrincipal);
    timerEntradaSeccionPrincipal = setTimeout(() => {
        contenido.classList.remove("lsp-seccion-entrando");
    }, 210);
}

function idDestinoDesdeControlPrincipal(control){
    if(!control) return "";
    if(control.classList && control.classList.contains("mbn-item")){
        return control.dataset.vinculado || "";
    }
    return control.id || "";
}

// Captura la pulsación ANTES de los handlers ya existentes para poder mostrar
// 70 ms de salida. Después vuelve a disparar exactamente el mismo control;
// la bandera evita interceptar ese segundo clic y toda la lógica original
// continúa intacta.
document.addEventListener("click", (evento) => {
    if(omitirIntercepcionTransicionPrincipal) return;
    // La restauración y los accesos a fichas ejecutan el menú de forma
    // síncrona. Retrasar sus clics borra después la ficha y su URL.
    // Solo una pulsación real del usuario necesita la animación de salida.
    if(restaurandoHistorialNavegador || !evento.isTrusted) return;

    const control = evento.target.closest(
        "#btnInicio, #btnCategorias, #btnHerramientas, #btnSobreNosotros, .mobile-bottom-nav .mbn-item"
    );
    if(!control) return;

    const idDestino = idDestinoDesdeControlPrincipal(control);
    if(!IDS_SECCIONES_PRINCIPALES.has(idDestino) || idDestino === idSeccionPrincipalActiva) return;

    if(window.matchMedia("(prefers-reduced-motion: reduce), (max-width: 1199.98px), (pointer: coarse)").matches) return;

    evento.preventDefault();
    evento.stopImmediatePropagation();
    iniciarSalidaSeccionPrincipal();

    setTimeout(() => {
        omitirIntercepcionTransicionPrincipal = true;
        try {
            control.click();
        } finally {
            omitirIntercepcionTransicionPrincipal = false;
        }
    }, 70);
}, true);

// Marca cuál botón del menú superior (escritorio) está activo, quitando
// la clase de los demás. Antes esta clase solo existía de entrada en
// "Diccionario" (hardcodeada en el HTML) y nunca se actualizaba al
// navegar, por eso el subrayado ámbar (CSS ::after sobre .active) se
// quedaba siempre fijo ahí. Se llama desde cada sección (Diccionario,
// Vocabulario, Herramientas, Sobre Nosotros) para que el subrayado se
// mueva junto con la navegación real.
function actualizarIndicePublicoSeccion(idActivo){
    const nav = document.getElementById("indicesPublicosSEO");
    if(!nav) return;
    const diccionario = idActivo === "btnInicio";
    const vocabulario = idActivo === "btnCategorias";
    nav.classList.toggle("d-none", !diccionario && !vocabulario);
    nav.classList.toggle("d-flex", diccionario || vocabulario);
    document.getElementById("indicePublicoDiccionario")?.classList.toggle("d-none", !diccionario);
    document.getElementById("indicePublicoVocabulario")?.classList.toggle("d-none", !vocabulario);
}

function activarBotonMenu(idActivo){
    actualizarIndicePublicoSeccion(idActivo);
    const cambioSeccionPrincipal = IDS_SECCIONES_PRINCIPALES.has(idActivo) && idActivo !== idSeccionPrincipalActiva;
    if(cambioSeccionPrincipal){
        idSeccionPrincipalActiva = idActivo;
        reproducirEntradaSeccionPrincipal();
    }
    document.querySelectorAll(".navbar-nav .nav-link").forEach((link) => {
        link.classList.toggle("active", link.id === idActivo);
    });
    // Descubre y Estadísticas son propios de Inicio (Vocabulario). En
    // Diccionario no se muestran y la cabecera reutiliza el diseño de
    // "título + avatar" que ya existe para cuando Descubre está cerrado.
    const enDiccionario = idActivo === "btnInicio";
    document.documentElement.classList.toggle("lsp-en-diccionario", enDiccionario);
    document.body.classList.toggle("senal-cerrada", enDiccionario);
    // Si el menú superior está desplegado como lista (pantalla angosta o
    // ventana del navegador achicada a la mitad, ver ☰ en el HTML), se
    // cierra solo al elegir una sección, en vez de quedarse abierto
    // tapando el contenido (por ejemplo, el video de Sobre Nosotros).
    cerrarMenuPrincipalSiEstaAbierto();
    // La barra de navegación inferior (solo móvil/tablet) tiene sus
    // propios botones (.mbn-item), separados de los del menú de arriba,
    // y cada uno apunta al enlace real mediante data-vinculado. Antes
    // solo se sincronizaban cuando el usuario tocaba un .mbn-item
    // directamente (ver el addEventListener más abajo); si la sección
    // se activaba de otra forma —como al restaurar "Vocabulario" tras un
    // refresco de página, que simula el clic del enlace de arriba en vez
    // del botón de abajo— el botón inferior "Diccionario" se quedaba
    // marcado como activo por error, mezclándose con la sección real
    // (Vocabulario) que se estaba mostrando. Ahora, cada vez que se
    // marca un enlace del menú como activo, la barra inferior se
    // actualiza igual, venga de donde venga la navegación.
    document.querySelectorAll(".mbn-item").forEach((boton) => {
        boton.classList.toggle("active", boton.dataset.vinculado === idActivo);
    });
}

// Cierra el menú superior (#menuPrincipal) si está desplegado como lista
// (el ☰ de pantallas angostas, o de una ventana de escritorio achicada a
// la mitad). Usa la API de Bootstrap en vez de sacarle la clase "show" a
// mano, para que la animación de cierre y el estado interno de Bootstrap
// (aria-expanded, etc.) queden consistentes.
function cerrarMenuPrincipalSiEstaAbierto(){
    const menu = document.getElementById("menuPrincipal");
    if(!menu || !menu.classList.contains("show")) return;
    if(typeof bootstrap === "undefined" || !bootstrap.Collapse){
        menu.classList.remove("show");
        return;
    }
    const instancia = bootstrap.Collapse.getInstance(menu) || new bootstrap.Collapse(menu, { toggle: false });
    instancia.hide();
}

function irAlBuscador(opciones = {}){
    ocultarSeccionHerramientas();
    ocultarSeccionNosotros();
    ocultarPanelesGuardados();
    resultado.innerHTML = "";
    panelCategorias.innerHTML = "";
    resultadoCategorias.innerHTML = "";
    resultadoCategoriasDiccionario.innerHTML = "";
    ultimasPalabras.innerHTML = "";
    // Mismo bug que en mostrarSeccionHerramientas()/mostrarSeccionNosotros():
    // faltaba limpiar #ultimasPalabrasCategorias (las sugerencias "Puede que
    // también te interese" de la vista Vocabulario), así que se quedaban
    // visibles al volver al Diccionario.
    if(ultimasPalabrasCategorias) ultimasPalabrasCategorias.innerHTML = "";
    categoriaActualMostrada = null;
    coleccionActualMostrada = null;
    document.body.classList.remove("vista-temas-movil");
    actualizarTituloPrincipal("diccionario");
    activarBotonMenu("btnInicio");
    actualizarVistaUrl("diccionario");
    mostrarBloqueInicio();

    try {
        if (window.App && Array.isArray(App.datos) && App.datos.length) {
            renderCategoriasDiccionario();
        }
    } catch (error) {
        console.error("No se pudieron reconstruir las categorías del Diccionario:", error);
    }

    try {
        mostrarSenalDelDia();
    } catch (error) {
        console.error("No se pudo actualizar Descubre al volver al Diccionario:", error);
    }
    // Inicio siempre vuelve al control A-Z compacto en estado cerrado.
    colapsarIndiceAlfabetico();
    desplegarIndiceAlfabetico();
    if (sugerencias) sugerencias.innerHTML = "";
    if (buscar) buscar.value = "";
    // Diccionario siempre se abre desde arriba, con el título a la vista.
    // Antes el buscador se centraba en pantalla con scrollIntoView() y, al
    // venir de una página larga (Vocabulario), el título quedaba cortado
    // arriba. El enfoque del buscador ya no desplaza la página
    // (preventScroll) y en pantallas táctiles no se enfoca solo, para que
    // no salte el teclado y tape el contenido.
    if (!opciones.sinEnfoque || opciones.irArriba) {
        window.scrollTo({ top: 0, behavior: "auto" });
    }
    if (buscar && !opciones.sinEnfoque) {
        const tactil = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
        if (!tactil) setTimeout(() => buscar.focus({ preventScroll: true }), 250);
    }
}

// Cuando "Vocabulario" se abre solo (sin que la persona haya tocado el
// botón), como al cargar la página directo en "?vista=vocabulario", no
// queremos el scroll automático que centra el panel de categorías: eso
// dejaba la pantalla a mitad de camino, con el encabezado ("Vocabulario
// de Lengua de Señas Peruana") y parte de las tarjetas cortados fuera de
// vista (ver captura reportada). En cambio, cuando la persona SÍ toca el
// botón del menú, ese scroll ayuda a llevarla directo al contenido. Esta
// bandera distingue ambos casos: se activa justo antes de simular el
// clic durante la restauración inicial y el handler la apaga después de
// leerla.
let saltarScrollAlAbrirVocabulario = false;
// Al volver/avanzar con el navegador no repetimos el aviso modal de
// Vocabulario: la persona no está entrando por un toque nuevo del menú,
// solo está restaurando una pantalla que ya visitó.
let omitirAvisoVocabularioUnaVez = false;

// --- AVISO DE VOCABULARIO EN FASE DE PRUEBA ---
// El aviso se muestra una sola vez por sesión del navegador. Al aceptar
// "ENTIENDO, CONTINUAR" guardamos el reconocimiento en sessionStorage.
// Así, si la persona vuelve a entrar a Vocabulario durante la misma
// sesión, puede hacerlo directamente sin repetir el modal. Al cerrar la
// sesión del navegador, sessionStorage se limpia y el aviso podrá volver
// a mostrarse en una visita posterior.
const CLAVE_AVISO_VOCABULARIO_SESION = "lspedia_aviso_vocabulario_aceptado";
let avisoVocabularioAceptadoEnMemoria = false;

function avisoVocabularioYaAceptado() {
    if (avisoVocabularioAceptadoEnMemoria) return true;
    try {
        return sessionStorage.getItem(CLAVE_AVISO_VOCABULARIO_SESION) === "1";
    } catch (error) {
        // Si el navegador bloquea sessionStorage, usamos la memoria de la
        // página actual como respaldo para no repetir el aviso en cada toque.
        return avisoVocabularioAceptadoEnMemoria;
    }
}

function registrarAvisoVocabularioAceptado() {
    avisoVocabularioAceptadoEnMemoria = true;
    try {
        sessionStorage.setItem(CLAVE_AVISO_VOCABULARIO_SESION, "1");
    } catch (error) {
        // El respaldo en memoria ya quedó activado.
    }
}

function mostrarAvisoVocabulario() {
    // Si ya fue aceptado en esta sesión, no mostramos ni desenfocamos nada.
    if (avisoVocabularioYaAceptado()) return false;

    const modalEl = document.getElementById("modalAvisoVocabulario");
    if (!modalEl) return false;

    const contenidoPrincipal = document.getElementById("contenidoPrincipalApp");
    if (contenidoPrincipal) contenidoPrincipal.classList.add("contenido-desenfocado");
    document.body.classList.add("vocab-aviso-activo");
    modalEl.classList.remove("lsp-aviso-cerrando");

    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    modal.show();
    return true;
}

// Al tocar "ENTIENDO, CONTINUAR" guardamos el reconocimiento para toda
// la sesión y retiramos el desenfoque del contenido. El listener se
// registra una sola vez para evitar duplicados.
// TRANSICION_AVISO_VOCABULARIO_V1_20260909
let revelarBuscadorTrasCerrarAvisoVocabulario = false;
const modalAvisoVocabulario = document.getElementById("modalAvisoVocabulario");
const btnAceptarAvisoVocabulario = document.getElementById("btnAceptarAvisoVocabulario");

if (btnAceptarAvisoVocabulario && modalAvisoVocabulario) {
    btnAceptarAvisoVocabulario.addEventListener("click", () => {
        registrarAvisoVocabularioAceptado();
        revelarBuscadorTrasCerrarAvisoVocabulario = true;
        btnAceptarAvisoVocabulario.disabled = true;
        modalAvisoVocabulario.classList.add("lsp-aviso-cerrando");

        const modal = bootstrap.Modal.getOrCreateInstance(modalAvisoVocabulario);
        modal.hide();
    });

    modalAvisoVocabulario.addEventListener("hidden.bs.modal", () => {
        const contenidoPrincipal = document.getElementById("contenidoPrincipalApp");
        if (contenidoPrincipal) contenidoPrincipal.classList.remove("contenido-desenfocado");
        document.body.classList.remove("vocab-aviso-activo");
        modalAvisoVocabulario.classList.remove("lsp-aviso-cerrando");
        btnAceptarAvisoVocabulario.disabled = false;

        if (!revelarBuscadorTrasCerrarAvisoVocabulario) return;
        revelarBuscadorTrasCerrarAvisoVocabulario = false;

        const destino = bloqueBuscadorCategorias || panelCategorias;
        if (!destino || !document.body.classList.contains("vista-temas-movil")) return;

        destino.classList.remove("vocab-buscador-revelado");
        void destino.offsetWidth;
        destino.classList.add("vocab-buscador-revelado");
        // Siempre ubicar el scroll al principio de la página (donde está el título)
        scrollArribaEstable();

        setTimeout(() => {
            destino.classList.remove("vocab-buscador-revelado");
        }, 320);
    });
}

// Solo en tablets físicas: navegación con el hero completo al inicio.
// Se evita cambiar el comportamiento de celulares y PC reducidas.
function esTabletRealLSPedia(){
    return document.documentElement.classList.contains("modo-movil-real")
        && window.matchMedia("(min-width: 768px) and (min-height: 480px)").matches;
}

// El botón "Historial" del menú se fusionó dentro de "Temas orden":
// un solo clic ahora muestra Categorías, Favoritos e Historial juntos
// (cada uno sigue siendo su propio bloque independiente en el HTML).
document.getElementById("btnCategorias").addEventListener("click", (e) => {
    e.preventDefault();
    let avisoVocabularioMostrado = false;
    if(omitirAvisoVocabularioUnaVez){
        omitirAvisoVocabularioUnaVez = false;
    } else {
        avisoVocabularioMostrado = mostrarAvisoVocabulario();
    }
    ocultarSeccionHerramientas();
    ocultarSeccionNosotros();
    mostrarBloqueInicio();
    actualizarTituloPrincipal("vocabulario");
    activarBotonMenu("btnCategorias");
    // Vista "Vocabulario/Temas": usa su propio buscador y categorías.
    // El índice A-Z pertenece solo al Diccionario y se oculta por completo.
    // La clase también controla el layout móvil de esta vista.
    document.body.classList.add("vista-temas-movil");
    // Vocabulario es la página de inicio: aquí SÍ se ven Estadísticas, Lo nuevo,
    // Mi LSPedia y también Descubre (la tarjeta alterna palabras de Vocabulario
    // y de Diccionario; ver mejoras-producto.js). Se vuelve a mostrar por si una
    // ficha abierta antes la había ocultado.
    const senalTemas = document.getElementById("senalDelDia");
    if (senalTemas) senalTemas.style.display = "";
    colapsarIndiceAlfabetico();
    // El botón A-Z compacto y sus letras no deben verse dentro de
    // Vocabulario/Temas. Se ocultan en cualquier tamaño; Inicio los vuelve a
    // mostrar y el índice queda cerrado para no duplicar navegación.
    const filaBotonIndiceTemas = document.getElementById("filaBotonIndiceAlfabetico");
    if(filaBotonIndiceTemas) filaBotonIndiceTemas.style.display = "none";
    const filaIndiceTemas = document.getElementById("filaIndiceAlfabetico");
    if(filaIndiceTemas) filaIndiceTemas.style.display = "none";
    const filaCategoriasDiccTemas = document.getElementById("filaCategoriasDiccionario");
    if(filaCategoriasDiccTemas) filaCategoriasDiccTemas.style.display = "none";
    // Los chips "Ejemplos: Hola, Gracias..." pertenecen solo al Diccionario:
    // en Vocabulario no deben aparecer, para no mezclar ambas secciones.
    const bloqueEjemplosTemas = document.getElementById("bloqueEjemplos");
    if(bloqueEjemplosTemas) bloqueEjemplosTemas.style.display = "none";
    // El buscador general (#buscar, busca en todo el diccionario) se
    // reemplaza acá por el buscador azul exclusivo de Categorías (solo
    // filtra las tarjetas por nombre). Aplica igual en escritorio y móvil.
    mostrarBuscadorDeCategorias();
    mostrarCategorias();
    mostrarPantallaHistorialYFavoritos();
    actualizarVistaUrl("vocabulario");

    // Si venimos de un enlace profundo a una categoría/colección, no hacemos
    // NINGÚN scroll preliminar aquí. Antes scrollArribaEstable() seguía
    // vigilando durante ~1.2 s y deshacía el centrado que se ejecutaba unos
    // instantes después cuando llegaban los datos; por eso el resultado sí se
    // pintaba pero la página terminaba otra vez arriba.
    const hayDestinoProfundoPendiente = !!destinoVocabularioInicialPendiente;
    if (hayDestinoProfundoPendiente) {
        saltarScrollAlAbrirVocabulario = false;
    } else if (saltarScrollAlAbrirVocabulario) {
        // Carga directa en "?vista=vocabulario": se deja la pantalla arriba
        // del todo, como una visita normal a la página, en vez de saltar a
        // mitad de camino.
        saltarScrollAlAbrirVocabulario = false;
        // Antes este scrollTo(top:0) se disparaba una sola vez y de
        // inmediato. En ese momento el avatar del héroe y las tarjetas de
        // categoría todavía se están acomodando (animación de entrada por
        // IntersectionObserver, imágenes/fuentes terminando de cargar), así
        // que el alto del documento sigue cambiando justo después: el
        // "scroll anchoring" del navegador compensa ese cambio arriba del
        // scroll y termina arrastrando la pantalla de nuevo a mitad de
        // camino (el "cortado" reportado). Se reutiliza la misma estrategia
        // de espera + vigilancia que ya usa scrollAlPrimerResultado(), pero
        // apuntando al techo de la página (top:0) en vez de a un elemento.
        scrollArribaEstable();
    } else if (!avisoVocabularioMostrado) {
        // Siempre llevar el scroll al principio de la página (donde está el título)
        scrollArribaEstable();
        panelCategorias.classList.add("highlight-anim");
        seccionFavoritos.classList.add("highlight-anim");
        seccionHistorial.classList.add("highlight-anim");
        setTimeout(() => {
            panelCategorias.classList.remove("highlight-anim");
            seccionFavoritos.classList.remove("highlight-anim");
            seccionHistorial.classList.remove("highlight-anim");
        }, 2000);
    }
});

// --- BARRA DE NAVEGACIÓN INFERIOR (solo móvil/tablet) ---
// Cada botón de la barra de abajo solo simula el clic del enlace
// equivalente del menú de arriba (data-vinculado guarda su id), así
// que no duplicamos ninguna lógica: toda la navegación real sigue
// pasando por los mismos handlers de siempre.
document.querySelectorAll(".mbn-item").forEach(boton => {
    boton.addEventListener("click", () => {
        const idVinculado = boton.dataset.vinculado;
        document.querySelectorAll(".mbn-item").forEach(b => b.classList.remove("active"));
        boton.classList.add("active");
        const elementoOriginal = idVinculado && document.getElementById(idVinculado);
        if(elementoOriginal) elementoOriginal.click();
    });
});

// "Jugar", "Alfabetización" y "Subtítulos" ya no tienen botón propio en
// el menú: viven todos juntos, cada uno en su bloque independiente,
// dentro de "Herramientas" (ver mostrarSeccionHerramientas más abajo).
const seccionQuiz = document.getElementById("seccionQuiz");

// El acceso flotante "🎮 Jugar" lleva directo a la sección Jugar (el
// menú con "Completar la palabra", "Unir con flechas" y "Quiz"),
// saltándose el selector de Herramientas (ver abrirJugarDirecto más abajo).
const btnAccesoJugar = document.getElementById("btnAccesoJugar");
if(btnAccesoJugar){
    btnAccesoJugar.addEventListener("click", (e) => {
        e.preventDefault();
        abrirJugarDirecto();
    });
}

// --- PANTALLA COMPLETA DE LA SECCIÓN "JUGAR" (compartida por TODOS los
// juegos: Quiz, Completar la palabra, Unir con flechas y Matemáticas) ---
// El botón #btnQuizFullscreen vive en el encabezado de #seccionQuiz, por
// fuera de cada juego individual, así que su lógica no puede depender de
// qué módulo (QuizV2, AlfabetizacionV2, MatematicasV2) esté activo en ese
// momento: antes vivía solo dentro de js/quiz.js y por eso el botón no
// hacía nada si se entraba a otro juego sin haber abierto el Quiz primero.
let jugarPantallaCompletaActiva = false;
let jugarTimeoutAvisoFullscreen = null;

function jugarElementoPantallaCompletaActivo(){
    return document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement || null;
}

function jugarActualizarIconoPantallaCompleta(){
    const btn = document.getElementById("btnQuizFullscreen");
    if(btn) btn.textContent = jugarPantallaCompletaActiva ? "⤢" : "⛶";
}

// Al entrar a la pantalla completa NATIVA (no la simulada), Chrome en
// Android muestra unos segundos su propio aviso pegado a la parte de
// abajo de la pantalla, que puede tapar botones al fondo de la tarjeta.
// Mientras dura ese aviso, le damos un margen extra abajo a la sección.
function jugarAplicarEspacioAvisoNativoFullscreen(seccion, activo){
    if(!seccion) return;
    clearTimeout(jugarTimeoutAvisoFullscreen);
    if(activo){
        seccion.style.paddingBottom = "110px";
        jugarTimeoutAvisoFullscreen = setTimeout(() => { seccion.style.paddingBottom = ""; }, 3500);
    } else {
        seccion.style.paddingBottom = "";
    }
}

// Alternativa para navegadores que no soportan pantalla completa en este
// elemento (por ejemplo, Safari en iOS): simulamos el efecto con estilos
// a pantalla completa dentro de la propia página.
function jugarActivarPantallaCompletaSimulada(){
    const seccion = document.getElementById("seccionQuiz");
    if(!seccion) return;
    jugarPantallaCompletaActiva = true;
    seccion.classList.add("quiz-fullscreen");
    jugarActualizarIconoPantallaCompleta();
    window.scrollTo({ top: 0, behavior: "smooth" });
}

function alternarPantallaCompletaJugar(){
    const seccion = document.getElementById("seccionQuiz");
    if(!seccion) return;

    // Si ya estamos en pantalla completa (real o simulada), salimos.
    if(jugarElementoPantallaCompletaActivo() || jugarPantallaCompletaActiva){
        const salirFn = document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen;
        if(jugarElementoPantallaCompletaActivo() && salirFn){
            salirFn.call(document);
        } else {
            jugarPantallaCompletaActiva = false;
            seccion.classList.remove("quiz-fullscreen");
            jugarActualizarIconoPantallaCompleta();
        }
        return;
    }

    // Intentamos la API real de pantalla completa del navegador.
    const solicitarFn = seccion.requestFullscreen || seccion.webkitRequestFullscreen || seccion.msRequestFullscreen;
    if(solicitarFn){
        Promise.resolve(solicitarFn.call(seccion)).catch(jugarActivarPantallaCompletaSimulada);
    } else {
        jugarActivarPantallaCompletaSimulada();
    }
}

// Mantiene el ícono y el estado sincronizados si el usuario sale de
// pantalla completa con Esc, el gesto del navegador, etc.
function jugarManejarCambioPantallaCompleta(){
    const seccion = document.getElementById("seccionQuiz");
    const activo = !!jugarElementoPantallaCompletaActivo();
    jugarPantallaCompletaActiva = activo;
    if(seccion) seccion.classList.toggle("quiz-fullscreen", activo);
    jugarActualizarIconoPantallaCompleta();
    jugarAplicarEspacioAvisoNativoFullscreen(seccion, activo);
}

// Se llama al volver al menú de juegos o al cerrar toda la sección
// Jugar, sin importar qué módulo estuviera activo.
function salirDePantallaCompletaJugar(){
    if(jugarPantallaCompletaActiva || jugarElementoPantallaCompletaActivo()) alternarPantallaCompletaJugar();
}

const btnQuizFullscreen = document.getElementById("btnQuizFullscreen");
if(btnQuizFullscreen) btnQuizFullscreen.addEventListener("click", alternarPantallaCompletaJugar);

["fullscreenchange", "webkitfullscreenchange", "MSFullscreenChange"].forEach((evt) => {
    document.addEventListener(evt, jugarManejarCambioPantallaCompleta);
});

// --- PANTALLAS DENTRO DE "JUGAR" ---
// La sección Jugar ahora arranca siempre en un menú (#quizMenuJuegos)
// para elegir "Completar la palabra", "Unir con flechas" o "Quiz".
// Los dos primeros juegos viven en js/alfabetizacion.js (AlfabetizacionV2)
// y el Quiz en js/quiz.js (QuizV2); esta lista cubre TODAS las pantallas
// posibles dentro de #seccionQuiz para poder ocultarlas de una sola vez
// antes de mostrar la que corresponde, sin importar de qué módulo venga.

// --- LENGUAJE VISUAL COMÚN DE LOS JUEGOS ---
const FeedbackJuegosLSPedia = (function(){
    function limpiar(clase){ document.querySelectorAll("."+clase).forEach(n=>n.remove()); }
    // Aviso grande y claro (símbolo + color + palabra), pensado para quien aprende con la vista.
    function reaccion(tipo,duracion=900){
        limpiar("lsp-game-reaccion");
        const ok=tipo==="ok";
        const capa=document.createElement("div"); capa.className="lsp-game-reaccion"; capa.setAttribute("aria-hidden","true");
        capa.innerHTML='<div class="lsp-game-badge '+(ok?"lsp-game-badge-ok":"lsp-game-badge-error")+'">'
            +'<span class="lsp-game-badge-icono">'+(ok?"✓":"✕")+'</span>'
            +'<span class="lsp-game-badge-texto">'+(ok?"¡Muy bien!":"Intenta otra vez")+'</span></div>';
        document.body.appendChild(capa);
        setTimeout(()=>capa.remove(),duracion);
    }
    function confeti(){
        limpiar("lsp-game-confeti");
        const capa=document.createElement("div"); capa.className="lsp-game-confeti";
        const colores=["#ef4444","#f59e0b","#facc15","#22c55e","#06b6d4","#3b82f6","#8b5cf6","#ec4899"];
        for(let i=0;i<34;i++){
            const p=document.createElement("i"); p.style.left=(Math.random()*100)+"vw";
            p.style.background=colores[i%colores.length]; p.style.animationDelay=(Math.random()*.28)+"s";
            p.style.setProperty("--dx",(Math.random()*120-60).toFixed(0)+"px");
            const t=7+Math.random()*7; p.style.width=t+"px"; p.style.height=(i%3===0?t:t*1.9)+"px";
            if(i%3===0) p.style.borderRadius="50%";
            p.style.animationDuration=(1.25+Math.random()*.7)+"s";
            capa.appendChild(p);
        }
        document.body.appendChild(capa); setTimeout(()=>capa.remove(),2100);
    }
    function flash(clase,ms){ limpiar(clase); const n=document.createElement("div"); n.className=clase; document.body.appendChild(n); setTimeout(()=>n.remove(),ms); }
    function correcto(opciones={}){ flash("lsp-game-flash-ok",760); reaccion("ok"); if(opciones.confeti!==false) confeti(); }
    function error(){ flash("lsp-game-flash-error",520); reaccion("error",800); if(navigator.vibrate){try{navigator.vibrate([150,60,150])}catch(_){}} }
    return {correcto,error};
})();
window.FeedbackJuegosLSPedia=FeedbackJuegosLSPedia;

function animarEntradaVistaJuego(nodo,regreso=false){
    if(!nodo) return;
    nodo.classList.remove("lsp-vista-juego-entrando","lsp-vista-juego-regresando");
    void nodo.offsetWidth;
    nodo.classList.add(regreso?"lsp-vista-juego-regresando":"lsp-vista-juego-entrando");
    setTimeout(()=>nodo.classList.remove("lsp-vista-juego-entrando","lsp-vista-juego-regresando"),430);
}

const PANTALLAS_SECCION_JUEGOS = [
    "quizMenuJuegos", "quizCargando", "quizIntro", "quizActivo", "quizMemoria", "quizResultados",
    "alfabCompletar", "alfabUnir", "alfabResultados", "matApp"
];


function ocultarPantallasJuegos(){
    PANTALLAS_SECCION_JUEGOS.forEach((id) => {
        const n = document.getElementById(id);
        if(n) n.classList.add("d-none");
    });
}

function mostrarPantallaJuegos(id){
    ocultarPantallasJuegos();
    const n = document.getElementById(id);
    if(n){
        n.classList.remove("d-none");
        animarEntradaVistaJuego(n,id === "quizMenuJuegos");
    }
    if(id === "quizMenuJuegos") reproducirAnimacionMenuJuegos();
}

// Reinicia la animación de entrada en cascada de las 4 tarjetas del
// menú "¿A qué quieres jugar?" cada vez que se muestra (no solo la
// primera vez): quitamos y volvemos a poner la clase forzando un
// reflow en el medio, porque solo re-agregar la misma clase no
// reinicia una animación CSS ya terminada.
function reproducirAnimacionMenuJuegos(){
    document.querySelectorAll("#quizMenuJuegos .menu-juego-col").forEach((col) => {
        col.classList.remove("menu-juego-anim");
        void col.offsetWidth;
        col.classList.add("menu-juego-anim");
    });
}

function mostrarMenuJuegos(){
    if(window.QuizV2 && typeof QuizV2.salir === "function") QuizV2.salir();
    if(window.AlfabetizacionV2 && typeof AlfabetizacionV2.detenerJuegosActivos === "function") AlfabetizacionV2.detenerJuegosActivos();
    if(window.MatematicasV2 && typeof MatematicasV2.salir === "function") MatematicasV2.salir();
    salirDePantallaCompletaJugar();
    mostrarPantallaJuegos("quizMenuJuegos");
}

function abrirJuegoCompletar(opciones = {}){
    if(!opciones.sinHistorial && window.HistorialJuegosLSPedia && typeof HistorialJuegosLSPedia.registrarJuego === "function"){
        HistorialJuegosLSPedia.registrarJuego("completar","menu");
    }
    mostrarPantallaJuegos("quizCargando");
    if(window.AlfabetizacionV2 && typeof AlfabetizacionV2.mostrarJuego === "function") AlfabetizacionV2.mostrarJuego("completar");
}

function abrirJuegoUnir(opciones = {}){
    if(!opciones.sinHistorial && window.HistorialJuegosLSPedia && typeof HistorialJuegosLSPedia.registrarJuego === "function"){
        HistorialJuegosLSPedia.registrarJuego("unir","menu");
    }
    mostrarPantallaJuegos("quizCargando");
    if(window.AlfabetizacionV2 && typeof AlfabetizacionV2.mostrarJuego === "function") AlfabetizacionV2.mostrarJuego("unir");
}

function abrirJuegoQuiz(opciones = {}){
    if(!opciones.sinHistorial && window.HistorialJuegosLSPedia && typeof HistorialJuegosLSPedia.registrarJuego === "function"){
        HistorialJuegosLSPedia.registrarJuego("quiz","menu");
    }
    mostrarPantallaJuegos("quizCargando");
    if(window.QuizV2 && typeof QuizV2.iniciar === "function") {
        QuizV2.iniciar();
    } else if (window.LSPediaModulos && typeof window.LSPediaModulos.cargar === "function") {
        window.LSPediaModulos.cargar("quiz").then(() => {
            if(window.QuizV2 && typeof QuizV2.iniciar === "function") QuizV2.iniciar();
        }).catch(err => console.error("No se pudo cargar Quiz:", err));
    }
}

function abrirJuegoMatematicas(opciones = {}){
    if(!opciones.sinHistorial && window.HistorialJuegosLSPedia && typeof HistorialJuegosLSPedia.registrarJuego === "function"){
        HistorialJuegosLSPedia.registrarJuego("matematicas","menu");
    }
    mostrarPantallaJuegos("matApp");
    if(window.MatematicasV2 && typeof MatematicasV2.iniciar === "function") MatematicasV2.iniciar();
}

function abrirJuegoChatEspanol(){
    window.location.assign("juegos/chat-espanol.html?v=20260925-7");
}

function abrirJuegoCarrera(){
    window.location.assign("juegos/carrera-matematica.html?v=20261010-fullscreen-2");
}

const btnMenuJuegoChatEspanol = document.getElementById("btnMenuJuegoChatEspanol");
if(btnMenuJuegoChatEspanol) btnMenuJuegoChatEspanol.addEventListener("click", abrirJuegoChatEspanol);

const btnMenuJuegoCompletar = document.getElementById("btnMenuJuegoCompletar");
if(btnMenuJuegoCompletar) btnMenuJuegoCompletar.addEventListener("click", abrirJuegoCompletar);

const btnMenuJuegoUnir = document.getElementById("btnMenuJuegoUnir");
if(btnMenuJuegoUnir) btnMenuJuegoUnir.addEventListener("click", abrirJuegoUnir);

const btnMenuJuegoQuiz = document.getElementById("btnMenuJuegoQuiz");
if(btnMenuJuegoQuiz) btnMenuJuegoQuiz.addEventListener("click", abrirJuegoQuiz);

const btnMenuJuegoMatematicas = document.getElementById("btnMenuJuegoMatematicas");
if(btnMenuJuegoMatematicas) btnMenuJuegoMatematicas.addEventListener("click", abrirJuegoMatematicas);

const btnMenuJuegoCarrera = document.getElementById("btnMenuJuegoCarrera");
if(btnMenuJuegoCarrera) btnMenuJuegoCarrera.addEventListener("click", abrirJuegoCarrera);

document.querySelectorAll(".btn-volver-menu-juegos").forEach((btn) => {
    btn.addEventListener("click", () => {
        if(window.HistorialJuegosLSPedia && typeof HistorialJuegosLSPedia.volverAlMenuJuegosDesdeBoton === "function"){
            HistorialJuegosLSPedia.volverAlMenuJuegosDesdeBoton();
        } else {
            mostrarMenuJuegos();
        }
    });
});

function ocultarQuiz(){
    if(seccionQuiz) seccionQuiz.classList.add("d-none");
    // El Quiz ahora es independiente (QuizV2) y tiene sus propios datos desde Google Sheets.
    if(window.QuizV2 && typeof QuizV2.salir === "function") QuizV2.salir();
    // "Completar la palabra" y "Unir con flechas" (AlfabetizacionV2) también viven aquí ahora.
    if(window.AlfabetizacionV2 && typeof AlfabetizacionV2.detenerJuegosActivos === "function") AlfabetizacionV2.detenerJuegosActivos();
    // "Matemáticas Visuales" (MatematicasV2) también vive aquí.
    if(window.MatematicasV2 && typeof MatematicasV2.salir === "function") MatematicasV2.salir();
    salirDePantallaCompletaJugar();
}

// --- SECCIÓN ALFABETIZACIÓN (ahora solo el módulo "Aprender") ---
// Ya no tiene botón propio en el menú: vive dentro de "Herramientas"
// (ver mostrarSeccionHerramientas más abajo), junto a Jugar y Subtítulos.
const seccionAlfabetizacion = document.getElementById("seccionAlfabetizacion");

function ocultarAlfabetizacion(){
    if(seccionAlfabetizacion) seccionAlfabetizacion.classList.add("d-none");
    // js/alfabetizacion.js (namespace AlfabetizacionV2) tiene sus propios datos desde Google Sheets.
    if(window.AlfabetizacionV2 && typeof AlfabetizacionV2.salir === "function") AlfabetizacionV2.salir();
}

// --- SECCIÓN SUBTÍTULOS EN TIEMPO REAL (independiente: micrófono + Web Speech API) ---
// Ya no tiene botón propio en el menú: vive dentro de "Herramientas"
// (ver mostrarSeccionHerramientas más abajo), junto a Jugar y Alfabetización.
const seccionSubtitulos = document.getElementById("seccionSubtitulos");

function ocultarSubtitulos(){
    if(seccionSubtitulos) seccionSubtitulos.classList.add("d-none");
    // js/subtitulos.js (namespace SubtitulosV2) apaga el micrófono al salir,
    // por privacidad, aunque el usuario no haya pulsado "Detener".
    if(window.SubtitulosV2 && typeof SubtitulosV2.salir === "function") SubtitulosV2.salir();
}

const btnSubtitulosSalir = document.getElementById("btnSubtitulosSalir");
if(btnSubtitulosSalir){
    btnSubtitulosSalir.addEventListener("click", (e) => {
        e.preventDefault();
        ocultarSubtitulos();
        volverAlMenuHerramientasMovilSiCorresponde();
    });
}

// --- SECCIÓN "HERRAMIENTAS" (fusiona Subtítulos + Jugar + Alfabetización) ---
// A diferencia de como funcionaban antes por separado, acá los 3
// módulos se muestran TODOS a la vez, uno debajo del otro, cada uno en
// su propio bloque (<section>) para que no se confundan entre sí.
// Orden pedido: primero Subtítulos, luego Jugar, y al final Alfabetización.
const btnHerramientas = document.getElementById("btnHerramientas");
if(btnHerramientas){
    btnHerramientas.addEventListener("click", (e) => {
        e.preventDefault();
        activarBotonMenu("btnHerramientas");
        mostrarSeccionHerramientas();
    });
}

// Oculta y "apaga" los 3 módulos de Herramientas de una sola vez
// (se usa al salir hacia Inicio o Temas orden).
function ocultarSeccionHerramientas(){
    ocultarSubtitulos();
    ocultarQuiz();
    ocultarAlfabetizacion();
    const menuMovil = document.getElementById("herramientasMenuMovil");
    if(menuMovil) menuMovil.classList.add("d-none");
}

// Mismo punto de corte que usa el resto de la barra inferior móvil
// (ver el media query "max-width: 1199.98px" del CSS, equivalente al
// breakpoint "xl" de Bootstrap).
function esVistaMovilHerramientas(){
    // Recursos abre siempre primero la cuadrícula de tarjetas (computadora,
    // tablet y celular): aprovecha mejor el espacio que apilar los módulos.
    // Las reglas de abajo se conservan por si algún día se vuelve al diseño
    // anterior de escritorio (módulos apilados).
    return true;
    // eslint-disable-next-line no-unreachable
    // En la versión de escritorio, Herramientas también usa el selector
    // de 3 botones grandes (Subtítulos / Jugar / Alfabetización), igual
    // que en móvil, sin importar el ancho de la ventana.
    if (document.documentElement.classList.contains("modo-escritorio-forzado")) return true;
    // Celular/tablet real (ver el script que agrega "modo-movil-real" en
    // index.html): siempre debe verse el selector de 3 botones grandes,
    // incluso en horizontal, aunque en ese momento el ancho de la
    // ventana llegue a superar los 1200px (antes, en tablets grandes
    // horizontales, esto hacía que Herramientas abriera directo en
    // Subtítulos en vez de mostrar el selector).
    if (document.documentElement.classList.contains("modo-movil-real")) return true;
    return window.innerWidth < 1200;
}

// Decide si "Sobre Nosotros" debe verse en el layout ancho de escritorio
// (video fijo a la izquierda, texto a la derecha) o en la ventanita
// flotante/arrastrable de siempre (pantalla angosta, celular/tablet real,
// o una ventana de escritorio achicada, por ejemplo a la mitad de la
// pantalla). Mismo breakpoint "xl" de Bootstrap (1200px) que usa el resto
// del sitio para pasar de diseño móvil a diseño de escritorio.
function esVistaAnchaNosotros(){
    if (document.documentElement.classList.contains("modo-movil-real")) return false;
    return window.innerWidth >= 1200;
}

// Agrega o quita "nosotros-layout-ancho" en <html> según corresponda (ver
// el CSS de ese selector). Se llama al cargar, al cambiar el tamaño de la
// ventana y al entrar a la sección, para que el cambio de ventana
// completa <-> mitad de pantalla se refleje al instante.
// Recuerda el último modo confirmado (true = ancho, false = angosto/
// flotante) para solo reacomodar el video al CAMBIAR de uno a otro, sin
// deshacer un arrastre que el usuario haya hecho a propósito ante
// cualquier resize dentro del mismo modo (por ejemplo, al aparecer o
// desaparecer una barra de scroll).
let nosotrosLayoutAnchoAnterior = null;

function actualizarLayoutAnchoNosotros(){
    const anchoActivo = esVistaAnchaNosotros();
    const cambioDeModo = nosotrosLayoutAnchoAnterior !== null && nosotrosLayoutAnchoAnterior !== anchoActivo;
    document.documentElement.classList.toggle("nosotros-layout-ancho", anchoActivo);
    // Si antes se arrastró la ventanita flotante, queda "position: fixed"
    // y left/top/transform puestos en línea por JS (ver moverA en
    // configurarArrastreNosotros), que pesan más que el CSS. Al pasar de
    // un modo a otro (angosto <-> ancho) se limpian para que el video
    // vuelva a su posición por defecto de ese modo; dentro del mismo modo
    // se respeta dónde el usuario lo haya dejado.
    if (cambioDeModo) {
        const wrap = document.getElementById("nosotrosVideoWrap");
        if (wrap && !wrap.classList.contains("nosotros-pantalla-completa")) {
            wrap.style.position = "";
            wrap.style.left = "";
            wrap.style.top = "";
            wrap.style.transform = "";
            nosotrosPosicionGuardada = null;
        }
    }
    nosotrosLayoutAnchoAnterior = anchoActivo;
}
document.addEventListener("DOMContentLoaded", actualizarLayoutAnchoNosotros);
window.addEventListener("resize", actualizarLayoutAnchoNosotros);

// En móvil, "Salir" de cualquiera de los 3 módulos regresa al selector
// de botones grandes en vez de dejar la pantalla vacía. En escritorio no
// hace nada (ahí los 3 bloques siguen mostrándose juntos, como antes).
function volverAlMenuHerramientasMovilSiCorresponde(){
    if(!esVistaMovilHerramientas()) return;
    const menuMovil = document.getElementById("herramientasMenuMovil");
    if(menuMovil){
        menuMovil.classList.remove("d-none");
        centrarHerramientasEnPantalla(menuMovil);
    }
    actualizarVistaUrl("herramientas");
}

// Dentro de "Herramientas" no se muestra ni la seña del día, ni el
// título principal, ni el buscador, ni el botón de "Índice alfabético",
// ni el panel de Estadísticas, ni el bloque "¿Falta alguna palabra?"
// (se ven solo en Inicio/Temas orden).
function ocultarBloqueInicio(){
    // Marca la sección completa como oculta; la tablet no debe reservar
    // una fila de hero ni volver a mostrar Descubre por CSS !important.
    document.body.classList.add("lsp-inicio-oculto");
    const senal = document.getElementById("senalDelDia");
    if(senal) senal.style.display = "none";
    const titulo = document.getElementById("bloqueTituloPrincipal");
    if(titulo) titulo.style.display = "none";
    const bloqueBuscador = document.getElementById("bloqueBuscador");
    if(bloqueBuscador) bloqueBuscador.classList.add("d-none");
    const bloqueBuscadorCategorias = document.getElementById("bloqueBuscadorCategorias");
    if(bloqueBuscadorCategorias) bloqueBuscadorCategorias.classList.add("d-none");
    // CORRECCION_FUGA_VOCABULARIO_HERRAMIENTAS_20260909
    // Esta lista informativa pertenece exclusivamente a Vocabulario. Antes
    // no formaba parte de ocultarBloqueInicio(), por eso podía quedarse
    // visible al pasar a Herramientas y también al abrir uno de sus módulos.
    // Se oculta de forma centralizada acá; actualizarTituloPrincipal()
    // vuelve a mostrarla únicamente cuando la vista activa es Vocabulario.
    const listaVocabulario = document.getElementById("vocabularioIntroLista");
    if(listaVocabulario) listaVocabulario.classList.add("d-none");
    // La tarjeta de Carlos pertenece únicamente a Vocabulario; se oculta
    // también al entrar en Herramientas o Sobre Nosotros.
    const colaboradorLSP = document.getElementById("lspModeloLinguistico");
    if(colaboradorLSP) colaboradorLSP.classList.add("d-none");
    // La tarjeta del creador pertenece solo al Diccionario.
    const creadorLSP = document.getElementById("lspCreador");
    if(creadorLSP) creadorLSP.classList.add("d-none");
    const filaBotonIndice = document.getElementById("filaBotonIndiceAlfabetico");
    if(filaBotonIndice) filaBotonIndice.style.display = "none";
    const filaIndice = document.getElementById("filaIndiceAlfabetico");
    if(filaIndice) filaIndice.style.display = "none";
    const filaCategoriasDicc = document.getElementById("filaCategoriasDiccionario");
    if(filaCategoriasDicc) filaCategoriasDicc.style.display = "none";
    const statsPanel = document.querySelector(".stats-panel-destacado");
    if(statsPanel) statsPanel.style.display = "none";
    const sugerencias = document.getElementById("seccionSugerencias");
    if(sugerencias) sugerencias.style.display = "none";
    const bloqueEjemplosInicio = document.getElementById("bloqueEjemplos");
    if(bloqueEjemplosInicio) bloqueEjemplosInicio.style.display = "none";
    // El avatar y la cabecera "ESTADÍSTICAS | LSPedia" solo deben verse en
    // Diccionario y Vocabulario, no en Herramientas ni en Sobre Nosotros.
    const colAvatarHero = document.getElementById("colAvatarHero");
    if(colAvatarHero) colAvatarHero.classList.add("oculto-por-seccion");
    const statsHeader = document.querySelector(".stats-header");
    if(statsHeader) statsHeader.style.display = "none";
}

function mostrarBloqueInicio(){
    document.body.classList.remove("lsp-inicio-oculto");
    const colaboradorLSP = document.getElementById("lspModeloLinguistico");
    if(colaboradorLSP) colaboradorLSP.classList.add("d-none");
    const listaVocabulario = document.getElementById("vocabularioIntroLista");
    if(listaVocabulario) listaVocabulario.classList.add("d-none");
    const titulo = document.getElementById("bloqueTituloPrincipal");
    if(titulo) titulo.style.display = "";
    const bloqueBuscador = document.getElementById("bloqueBuscador");
    if(bloqueBuscador) bloqueBuscador.classList.remove("d-none");
    const bloqueBuscadorCategorias = document.getElementById("bloqueBuscadorCategorias");
    if(bloqueBuscadorCategorias) bloqueBuscadorCategorias.classList.add("d-none");
    const filaBotonIndice = document.getElementById("filaBotonIndiceAlfabetico");
    if(filaBotonIndice) filaBotonIndice.style.display = "";
    const filaIndice = document.getElementById("filaIndiceAlfabetico");
    if(filaIndice) filaIndice.style.display = "";
    const filaCategoriasDicc = document.getElementById("filaCategoriasDiccionario");
    if(filaCategoriasDicc) filaCategoriasDicc.style.display = "";
    const statsPanel = document.querySelector(".stats-panel-destacado");
    if(statsPanel) statsPanel.style.display = "";
    const sugerencias = document.getElementById("seccionSugerencias");
    if(sugerencias) sugerencias.style.display = "";
    const bloqueEjemplosInicio = document.getElementById("bloqueEjemplos");
    if(bloqueEjemplosInicio) bloqueEjemplosInicio.style.display = "";
    // Sortea un nuevo grupo de 5 "Palabras sugeridas" cada vez que se
    // vuelve a entrar a Diccionario (función definida en index.html, junto
    // al resto de la lógica de esos chips).
    if (typeof window.recalcularChipsSugeridos === "function") {
        window.recalcularChipsSugeridos();
    }
    const colAvatarHero = document.getElementById("colAvatarHero");
    if(colAvatarHero) colAvatarHero.classList.remove("oculto-por-seccion");
    const statsHeader = document.querySelector(".stats-header");
    if(statsHeader) statsHeader.style.display = "";
    // La seña del día se vuelve a mostrar junto con el resto del bloque
    // de inicio (antes se quedaba oculta para siempre tras la primera
    // vez que se entraba a Vocabulario/Herramientas/Nosotros, porque
    // ocultarBloqueInicio() la ocultaba pero nadie la revertía).
    const senal = document.getElementById("senalDelDia");
    if(senal) senal.style.display = "";
}

// Lleva Recursos a la parte de arriba de la pantalla, con un pequeño
// espacio bajo la barra superior, para que el bloque se vea completo y no
// quede pegado al borde. (Antes se centraba en el área visible y, cuando el
// bloque era casi tan alto como la pantalla, quedaba a unos 7 px del borde.)
const ESPACIO_SUPERIOR_RECURSOS = 18;

function centrarHerramientasEnPantalla(elemento){
    if(!elemento) return;

    const reducirMovimiento = window.matchMedia
        && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function calcularDestino(){
        const rect = elemento.getBoundingClientRect();
        const scrollActual = window.pageYOffset || document.documentElement.scrollTop || 0;

        // Alto de la barra superior solo si está fija o pegajosa: si va en
        // el flujo normal ya se fue con el scroll y no hay que descontarla.
        const navbar = document.querySelector("nav.navbar");
        let altoSuperior = 0;
        if(navbar){
            const posicion = getComputedStyle(navbar).position;
            if(posicion === "fixed" || posicion === "sticky"){
                altoSuperior = Math.max(0, navbar.getBoundingClientRect().height);
            }
        }

        return Math.max(0, scrollActual + rect.top - altoSuperior - ESPACIO_SUPERIOR_RECURSOS);
    }

    // Espera dos frames para que ocultar/mostrar los módulos termine de
    // recalcular alturas antes de decidir dónde subir.
    // Posición inmediata, antes del primer dibujo: el menú aparece ya en su sitio y la pantalla
    // no se desplaza ni da saltos (antes subía con una animación después de aparecer).
    // Va en una microtarea: así corre justo después de que los demás módulos terminan de
    // ocultar sus bloques (por ejemplo «Mi LSPedia») y el cálculo usa el alto ya definitivo.
    Promise.resolve().then(() => {
        try { window.scrollTo({ top: calcularDestino(), behavior: "instant" }); } catch(_e) {}
    });

    requestAnimationFrame(() => requestAnimationFrame(() => {
        // Si al terminar de acomodarse el alto cambió un poco, se corrige sin animación.
        const destinoInicial = calcularDestino();
        const actualInicial = window.pageYOffset || document.documentElement.scrollTop || 0;
        if(Math.abs(actualInicial - destinoInicial) > 2){
            window.scrollTo({ top: destinoInicial, behavior: "instant" });
        }

        // Último ajuste por si fuentes o iconos cambian el alto.
        setTimeout(() => {
            const destino = calcularDestino();
            const actual = window.pageYOffset || document.documentElement.scrollTop || 0;
            if(Math.abs(actual - destino) > 8){
                window.scrollTo({
                    top: destino,
                    behavior: "instant"
                });
            }
        }, 420);
    }));
}

function mostrarSeccionHerramientas(){
    resultado.innerHTML = "";
    panelCategorias.innerHTML = "";
    resultadoCategorias.innerHTML = "";
    resultadoCategoriasDiccionario.innerHTML = "";
    categoriaActualMostrada = null;
    coleccionActualMostrada = null;
    ultimasPalabras.innerHTML = "";
    // Bug: faltaba limpiar también #ultimasPalabrasCategorias (donde se
    // pintan las tarjetas de "Puede que también te interese" cuando se
    // abrió una palabra desde la vista Categorías). Sin esto, ese panel
    // se quedaba visible al pasar a Herramientas, aunque no tenga nada
    // que ver con esta sección.
    if(ultimasPalabrasCategorias) ultimasPalabrasCategorias.innerHTML = "";
    ocultarPanelesGuardados();
    ocultarBloqueInicio();
    ocultarSeccionNosotros();
    document.body.classList.remove("vista-temas-movil");
    actualizarVistaUrl("herramientas");

    const menuMovil = document.getElementById("herramientasMenuMovil");

    if(esVistaMovilHerramientas() && menuMovil){
        // EN MÓVIL: primero se muestra el selector con los 3 botones
        // grandes (Subtítulos / Jugar / Alfabetización), SIN iniciar
        // ningún módulo todavía. Antes se intentaba arrancar los 3 a la
        // vez (incluyendo el micrófono de Subtítulos), y si alguno fallaba
        // al iniciar, los que venían después -como Jugar- se quedaban sin
        // cargar. Ahora cada módulo solo se inicia cuando el usuario toca
        // su botón (ver btnHerrMovilJugar y compañía más abajo).
        ocultarSubtitulos();
        ocultarQuiz();
        ocultarAlfabetizacion();
        menuMovil.classList.remove("d-none");
        // El selector de Herramientas debe quedar centrado dentro del área
        // realmente visible (entre la barra superior y la navegación inferior),
        // igual que cuando se vuelve desde una herramienta. scrollIntoView()
        // lo dejaba pegado arriba y visualmente descentrado.
        centrarHerramientasEnPantalla(menuMovil);

        // Precarga en segundo plano de "Alfabeto y números": a diferencia
        // de Subtítulos (pide permiso de micrófono) y Jugar (solo abre un
        // menú, no tiene datos que descargar), Alfabetización sí depende
        // de un fetch a Google Sheets que puede tardar. Se llama a
        // iniciar() ya mismo, con #seccionAlfabetizacion todavía en
        // "d-none" (oculto), para que cargarDatos()/cambiarModulo() dejen
        // el bloque "Aprender" listo y pintado por dentro sin que se vea
        // nada en pantalla. Así, cuando el usuario toca la tarjeta
        // "Alfabeto y números", btnHerrMovilAlfabetizacion solo necesita
        // destaparlo (ya no hay que esperar la carga en ese momento).
        try {
            if(window.AlfabetizacionV2 && typeof AlfabetizacionV2.iniciar === "function"){
                AlfabetizacionV2.iniciar();
            }
        } catch(err){ console.error("No se pudo precargar Alfabetización:", err); }

        // Precarga (o "asegura") en segundo plano el banco de preguntas
        // del Quiz: aunque QuizV2 ya se precarga solo apenas carga la
        // página, en una conexión lenta esa primera precarga puede seguir
        // en camino (o haber fallado) para cuando el usuario llega hasta
        // acá. asegurarBancoCargado() es seguro de llamar las veces que
        // haga falta: no dispara una petición nueva si ya hay una en
        // curso o si el banco ya tiene datos, así que apenas el usuario
        // toca la tarjeta "Jugar" → "Quiz", lo más probable es que las
        // preguntas ya estén listas en vez de tener que esperar a que
        // arranque recién en ese momento.
        try {
            if(window.QuizV2 && typeof QuizV2.asegurarBancoCargado === "function"){
                QuizV2.asegurarBancoCargado();
            }
        } catch(err){ console.error("No se pudo precargar el Quiz:", err); }

        return;
    }

    // EN ESCRITORIO (ya no se usa: esVistaMovilHerramientas() siempre es
    // true): los 3 bloques se muestran juntos, uno debajo del otro.
    if(menuMovil) menuMovil.classList.add("d-none");

    // 1) Subtítulos
    if(seccionSubtitulos){
        seccionSubtitulos.classList.remove("d-none");
        try {
            if(window.SubtitulosV2 && typeof SubtitulosV2.iniciar === "function"){
                SubtitulosV2.iniciar();
            }
        } catch(err){ console.error("No se pudo iniciar Subtítulos:", err); }
    }

    // 2) Jugar
    if(seccionQuiz){
        seccionQuiz.classList.remove("d-none");
        try { mostrarMenuJuegos(); } catch(err){ console.error("No se pudo abrir Jugar:", err); }
        // Mismo motivo que en la rama móvil de más arriba: nos aseguramos
        // de que el banco de preguntas del Quiz esté cargado (o en camino)
        // sin duplicar peticiones.
        try {
            if(window.QuizV2 && typeof QuizV2.asegurarBancoCargado === "function"){
                QuizV2.asegurarBancoCargado();
            }
        } catch(err){ console.error("No se pudo precargar el Quiz:", err); }
    }

    // 3) Alfabetización
    if(seccionAlfabetizacion){
        seccionAlfabetizacion.classList.remove("d-none");
        try {
            if(window.AlfabetizacionV2 && typeof AlfabetizacionV2.iniciar === "function"){
                AlfabetizacionV2.iniciar();
            }
        } catch(err){ console.error("No se pudo iniciar Alfabetización:", err); }
    }

    if(seccionSubtitulos) centrarHerramientasEnPantalla(seccionSubtitulos);
}

// --- SECCIÓN "SOBRE NOSOTROS" (reemplaza el antiguo modal) ---
function ocultarSeccionNosotros(){
    const seccion = document.getElementById("seccionNosotros");
    if(seccion) seccion.classList.add("d-none");

    // Si la persona sale antes de que termine de cargar la API de YouTube,
    // anulamos el video pendiente. Antes, la API podía terminar de cargar
    // después y crear el reproductor con autoplay aunque esta sección ya
    // estuviera oculta, por eso el audio seguía sonando en Herramientas.
    ytVideoNosotrosPendiente = null;
    nosotrosSegundoPendiente = null;

    if(nosotrosPantallaCompletaActiva) toggleNosotrosPantallaCompleta(true);
    if(ytPlayerNosotros && typeof ytPlayerNosotros.pauseVideo === "function") ytPlayerNosotros.pauseVideo();
}

function mostrarSeccionNosotros(){
    resultado.innerHTML = "";
    panelCategorias.innerHTML = "";
    resultadoCategorias.innerHTML = "";
    resultadoCategoriasDiccionario.innerHTML = "";
    categoriaActualMostrada = null;
    coleccionActualMostrada = null;
    ultimasPalabras.innerHTML = "";
    // Mismo bug que en mostrarSeccionHerramientas(): faltaba limpiar
    // #ultimasPalabrasCategorias.
    if(ultimasPalabrasCategorias) ultimasPalabrasCategorias.innerHTML = "";
    ocultarPanelesGuardados();
    ocultarSeccionHerramientas();
    ocultarBloqueInicio();
    document.body.classList.remove("vista-temas-movil");
    actualizarVistaUrl("nosotros");

    const seccion = document.getElementById("seccionNosotros");
    if(seccion){
        seccion.classList.remove("d-none");
        seccion.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    // El texto arranca justo debajo del video (que ahora "flota" fijo
    // sobre la página, ver .nosotros-video-wrap.nosotros-fijo en el
    // CSS). Como el alto real del video+leyenda+controles varía según
    // el ancho de pantalla, se mide después de que el layout se asiente
    // (por eso el pequeño delay) en vez de usar un valor fijo adivinado.
    setTimeout(ajustarEspacioVideoNosotros, 60);
    // Por si la ventana cambió de tamaño mientras se estaba en otra
    // sección (ver actualizarLayoutAnchoNosotros): al entrar de nuevo acá
    // se confirma si corresponde el layout ancho (video a la izquierda)
    // o la ventanita flotante de siempre.
    actualizarLayoutAnchoNosotros();
    // iniciarReproductorNosotros ya espera, cuadro a cuadro, a que el
    // contenedor tenga su tamaño real antes de crear el reproductor de
    // YouTube (ver crearReproductorNosotrosCuandoVisible más abajo), así
    // que no hace falta ningún margen fijo de frames acá.
    iniciarReproductorNosotros();
}

const btnSobreNosotros = document.getElementById("btnSobreNosotros");
if(btnSobreNosotros){
    btnSobreNosotros.addEventListener("click", (e) => {
        e.preventDefault();
        activarBotonMenu("btnSobreNosotros");
        mostrarSeccionNosotros();
    });
}

// Acceso directo a "Jugar" (usado por el botón flotante 🎮): a
// diferencia de mostrarSeccionHerramientas(), acá NO se pasa primero
// por el selector de 3 botones grandes (Subtítulos/Jugar/Alfabetización):
// se muestra de una el menú "Elige a qué quieres jugar" (quizMenuJuegos),
// igual que en la imagen de referencia.
function abrirJugarDirecto(){
    resultado.innerHTML = "";
    panelCategorias.innerHTML = "";
    resultadoCategorias.innerHTML = "";
    resultadoCategoriasDiccionario.innerHTML = "";
    categoriaActualMostrada = null;
    coleccionActualMostrada = null;
    ultimasPalabras.innerHTML = "";
    ocultarPanelesGuardados();
    ocultarBloqueInicio();
    document.body.classList.remove("vista-temas-movil");
    actualizarVistaUrl("herramientas-jugar");

    // Se ocultan el selector de Herramientas y los otros 2 módulos
    // (Subtítulos/Alfabetización): solo debe quedar visible Jugar.
    const menuMovil = document.getElementById("herramientasMenuMovil");
    if(menuMovil) menuMovil.classList.add("d-none");
    ocultarSubtitulos();
    ocultarAlfabetizacion();

    if(seccionQuiz){
        seccionQuiz.classList.remove("d-none");
        try { mostrarMenuJuegos(); } catch(err){ console.error("No se pudo abrir Jugar:", err); }
        seccionQuiz.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

// --- BOTONES GRANDES DEL MENÚ DE HERRAMIENTAS (solo móvil) ---
// Cada uno oculta el selector y recién ahí carga/muestra su módulo
// correspondiente, uno a la vez (nunca los 3 juntos en móvil).
const btnHerrMovilSubtitulos = document.getElementById("btnHerrMovilSubtitulos");
if(btnHerrMovilSubtitulos){
    btnHerrMovilSubtitulos.addEventListener("click", () => {
        const menuMovil = document.getElementById("herramientasMenuMovil");
        if(menuMovil) menuMovil.classList.add("d-none");
        if(seccionSubtitulos){
            seccionSubtitulos.classList.remove("d-none");
            try {
                if(window.SubtitulosV2 && typeof SubtitulosV2.iniciar === "function"){
                    SubtitulosV2.iniciar();
                }
            } catch(err){ console.error("No se pudo iniciar Subtítulos:", err); }
            seccionSubtitulos.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        actualizarVistaUrl("herramientas-subtitulos");
    });
}

const btnHerrMovilJugar = document.getElementById("btnHerrMovilJugar");
if(btnHerrMovilJugar){
    btnHerrMovilJugar.addEventListener("click", () => {
        const menuMovil = document.getElementById("herramientasMenuMovil");
        if(menuMovil) menuMovil.classList.add("d-none");
        if(seccionQuiz){
            seccionQuiz.classList.remove("d-none");
            try { mostrarMenuJuegos(); } catch(err){ console.error("No se pudo abrir Jugar:", err); }
            seccionQuiz.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        actualizarVistaUrl("herramientas-jugar");
    });
}

const btnHerrMovilAlfabetizacion = document.getElementById("btnHerrMovilAlfabetizacion");
if(btnHerrMovilAlfabetizacion){
    btnHerrMovilAlfabetizacion.addEventListener("click", () => {
        const menuMovil = document.getElementById("herramientasMenuMovil");
        if(menuMovil) menuMovil.classList.add("d-none");
        if(seccionAlfabetizacion){
            seccionAlfabetizacion.classList.remove("d-none");
            try {
                if(window.AlfabetizacionV2 && typeof AlfabetizacionV2.iniciar === "function"){
                    AlfabetizacionV2.iniciar();
                }
            } catch(err){ console.error("No se pudo iniciar Alfabetización:", err); }
            seccionAlfabetizacion.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        actualizarVistaUrl("herramientas-alfabetizacion");
    });
}

// "Salir" de cada módulo: en móvil regresa al selector de botones
// grandes; en escritorio solo oculta ese bloque puntual (como antes).
const btnQuizSalir = document.getElementById("btnQuizSalir");
if(btnQuizSalir){
    btnQuizSalir.addEventListener("click", (e) => {
        e.preventDefault();
        ocultarQuiz();
        volverAlMenuHerramientasMovilSiCorresponde();
    });
}

const btnAlfabSalir = document.getElementById("btnAlfabSalir");
if(btnAlfabSalir){
    btnAlfabSalir.addEventListener("click", (e) => {
        e.preventDefault();
        ocultarAlfabetizacion();
        volverAlMenuHerramientasMovilSiCorresponde();
    });
}

// --- CARGA DE DATOS CENTRALIZADA ---
const App = {
    datos: [],
    estadoDatos: "cargando",
    iniciar: function() {
        // Precarga en segundo plano el banco del Quiz (Vocabulario) desde el
        // primer instante, sin esperar a que el usuario busque algo o
        // entre a la sección Quiz. js/quiz.js ya dispara su propia carga
        // automática al cargar la página; esta llamada es una segunda
        // garantía explícita (no hace nada si ya está cargando o cargado)
        // para que quede claro, en un solo lugar, que las palabras de la
        // Vocabulario deben estar disponibles lo antes posible.
        if (window.QuizV2 && typeof QuizV2.asegurarBancoCargado === "function") {
            QuizV2.asegurarBancoCargado();
        }
        cargarPalabrasJson();
    }
};

// Guarda en el dispositivo la última copia de palabras.json que sí se pudo
// cargar con éxito. Es el respaldo que se usa cuando la red no responde.
//
// IMPORTANTE (2026-09): la caché ya no es "guardar y usar hasta la próxima
// visita". Ahora funciona como stale-while-revalidate:
//   1) se muestra la copia local de inmediato;
//   2) se comprueba la versión real del servidor en segundo plano;
//   3) si cambió, App.datos se actualiza EN ESTA MISMA SESIÓN;
//   4) una respuesta vacía/dañada nunca reemplaza una copia buena.
const CLAVE_CACHE_PALABRAS = "lspedia_cache_palabras_v1";

function datosPalabrasValidos(data) {
    return Array.isArray(data) && data.length > 0 && data.some(p =>
        p && typeof p === "object" && p.palabra && p.categoria
    );
}

// Firma sencilla y determinista para saber si palabras.json cambió. No es
// criptográfica ni necesita serlo: solo se usa para evitar repintados y
// escrituras innecesarias cuando el JSON recién descargado es idéntico al
// que ya estaba guardado.
function firmaPalabras(data) {
    try {
        return JSON.stringify(data);
    } catch (e) {
        return "";
    }
}

function guardarCachePalabras(data) {
    if (!datosPalabrasValidos(data)) return false;
    try {
        const payload = {
            datos: data,
            guardadoEn: Date.now(),
            firma: firmaPalabras(data)
        };
        localStorage.setItem(CLAVE_CACHE_PALABRAS, JSON.stringify(payload));
        return true;
    } catch (e) {
        // localStorage lleno, en modo privado, o no disponible: no es
        // crítico. Los datos de red igualmente pueden usarse en memoria.
        return false;
    }
}

function leerCachePalabras() {
    try {
        const crudo = localStorage.getItem(CLAVE_CACHE_PALABRAS);
        if (!crudo) return null;
        const parsed = JSON.parse(crudo);

        // Compatibilidad con una posible caché antigua guardada directamente
        // como array. La versión anterior de LSPedia guardaba un objeto, pero
        // aceptar ambos formatos evita perder el respaldo por una migración.
        if (Array.isArray(parsed)) {
            if (!datosPalabrasValidos(parsed)) return null;
            return { datos: parsed, guardadoEn: 0, firma: firmaPalabras(parsed) };
        }

        if (!parsed || !datosPalabrasValidos(parsed.datos)) return null;
        return {
            datos: parsed.datos,
            guardadoEn: Number(parsed.guardadoEn) || 0,
            firma: parsed.firma || firmaPalabras(parsed.datos)
        };
    } catch (e) {
        return null;
    }
}

function mismaVersionPalabras(cache, dataNueva) {
    if (!cache || !datosPalabrasValidos(cache.datos) || !datosPalabrasValidos(dataNueva)) return false;
    const firmaNueva = firmaPalabras(dataNueva);
    const firmaCache = cache.firma || firmaPalabras(cache.datos);
    return !!firmaNueva && firmaNueva === firmaCache;
}

// Centraliza el filtro real del Diccionario. Mantenerlo en una función
// evita que la carga inicial y la actualización en segundo plano terminen
// aplicando reglas distintas.
function obtenerDatosDiccionarioPublicables(data) {
    if (!Array.isArray(data)) return [];

    // Regla pública vigente del Diccionario: palabra + definición + categoría + imagen real.
    // El video es opcional: una ficha completa sin video sigue siendo buscable. Si security.js ya instaló el filtro compartido,
    // se reutiliza para mantener una única definición en tiempo de ejecución.
    try {
        if (window.LSPediaPublicacionDiccionario &&
            typeof window.LSPediaPublicacionDiccionario.filtrar === 'function') {
            return window.LSPediaPublicacionDiccionario.filtrar(data);
        }
    } catch (_error) {}

    return data.filter(function (p) {
        if (!(p && p.palabra && p.categoria && String(p.definicion || '').trim())) return false;
        const imagen = String(p.imagen || '').split(',')[0].trim();
        if (!imagen) return false;
        return /^(?:https?:\/\/|\/|\.\.?\/|img\/)/i.test(imagen) &&
            /\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#].*)?$/i.test(imagen);
    });
}

// Aplica una versión nueva de palabras.json sin reiniciar toda la interfaz.
// Así una persona que ya está leyendo una ficha no es expulsada de ella ni
// sufre un salto de scroll cuando termina el fetch de segundo plano.
function aplicarPalabrasActualizadasEnSesion(data) {
    if (!datosPalabrasValidos(data)) return;

    App.datos = obtenerDatosDiccionarioPublicables(data);
    App.estadoDatos = "listo";

    migrarFavoritosEHistorialAIds();
    // Estas zonas dependen directamente de App.datos y pueden refrescarse
    // sin alterar la pantalla en la que está el usuario.
    renderCategoriasDiccionario();
    actualizarEstadisticas();
    mostrarFavoritos();

    const params = new URLSearchParams(window.location.search);
    const palabraAbierta = params.get("p");
    const letraAbierta = params.get("letra");
    const categoriaAbierta = params.get("categoriaDiccionario");

    // Si hay una ficha abierta, no la repintamos automáticamente: puede
    // contener video en reproducción y no vale la pena interrumpirlo. App.datos
    // ya quedó actualizado y la próxima interacción usará la versión nueva.
    if (!palabraAbierta) {
        if (letraAbierta) {
            filtrarPorLetra(letraAbierta, { noActualizarHistorial: true });
        } else if (categoriaAbierta) {
            filtrarPorCategoriaDiccionario(categoriaAbierta, {
                noActualizarHistorial: true,
                sinScroll: true
            });
        } else if (buscar && buscar.value && buscar.value.trim() && sugerencias && sugerencias.style.display !== "none") {
            // Si estaba escribiendo en el buscador, actualiza las sugerencias
            // en ese mismo momento para que una palabra recién publicada pueda
            // aparecer sin que el usuario tenga que recargar la página.
            buscarPalabras();
        }
    }

    // Evento opcional para otros módulos presentes/futuros. No muestra ningún
    // aviso al usuario; simplemente informa que los datos en memoria cambiaron.
    try {
        document.dispatchEvent(new CustomEvent("lspedia:palabrasActualizadas", {
            detail: { total: App.datos.length }
        }));
    } catch (e) {
        // CustomEvent no disponible en un navegador muy antiguo: no es crítico.
    }
}

// Avisa al resto de la página (ver index.html, splash screen) que ya se
// sabe si hay datos para mostrar o no, sea porque llegaron de la red, de
// la copia guardada, o porque definitivamente no se pudo conseguir ninguna.
function avisarDatosListos() {
    if(App.estadoDatos !== "listo") App.estadoDatos = "error";
    document.dispatchEvent(new Event("lspedia:datosListos"));
}

// --- CARGA DE data/palabras.json: CACHÉ RÁPIDA + REVALIDACIÓN REAL ---
//
// Se fuerza una petición fresca con `cache: "no-store"` y un parámetro
// temporal. Esto evita que el navegador/CDN responda con una copia vieja
// justo cuando estamos intentando comprobar si palabras.json cambió.
const TIMEOUT_INTENTO_PALABRAS_MS = 6000;

function unIntentoDeCargaPalabras() {
    const controlador = (typeof AbortController !== "undefined") ? new AbortController() : null;
    const separador = "data/palabras.json".includes("?") ? "&" : "?";
    const urlFresca = "data/palabras.json" + separador + "_lspedia=" + Date.now();

    const opcionesFetch = { cache: "no-store" };
    if (controlador) opcionesFetch.signal = controlador.signal;

    const promesaFetch = fetch(urlFresca, opcionesFetch)
        .then(res => {
            if (!res.ok) throw new Error("HTTP " + res.status);
            return res.json();
        })
        .then(data => {
            if (!datosPalabrasValidos(data)) {
                throw new Error("palabras.json llegó vacío o con un formato inválido");
            }
            return data;
        });

    let idTimeout = null;
    const promesaTimeout = new Promise((_, reject) => {
        idTimeout = setTimeout(() => reject(new Error("Tiempo de espera agotado")), TIMEOUT_INTENTO_PALABRAS_MS);
    });

    return Promise.race([promesaFetch, promesaTimeout])
        .finally(() => {
            if (idTimeout) clearTimeout(idTimeout);
        })
        .catch(error => {
            if (controlador) { try { controlador.abort(); } catch (e) { /* no crítico */ } }
            throw error;
        });
}

// Reintenta unos pocos intentos rápidos, sin esperas largas entre ellos.
function cargarPalabrasConReintentos(intentosRestantes, alExito, alFallar) {
    unIntentoDeCargaPalabras()
        .then(alExito)
        .catch(error => {
            console.error("Error al cargar LSPedia:", error);
            if (intentosRestantes > 1) {
                setTimeout(() => cargarPalabrasConReintentos(intentosRestantes - 1, alExito, alFallar), 1000);
            } else {
                alFallar(error);
            }
        });
}

function cargarPalabrasJson() {
    const cache = leerCachePalabras();

    if (cache && cache.datos.length) {
        // 1) Inicio instantáneo con la copia guardada.
        procesarDatosApp(cache.datos);
        avisarDatosListos();

        // 2) Revalidación silenciosa. Si palabras.json cambió, además de
        // guardarlo se aplica a App.datos AHORA, no en la visita siguiente.
        cargarPalabrasConReintentos(2, (data) => {
            const cambio = !mismaVersionPalabras(cache, data);
            guardarCachePalabras(data);
            if (cambio) {
                aplicarPalabrasActualizadasEnSesion(data);
                console.info("LSPedia: palabras.json actualizado en esta sesión.");
            }
        }, () => {
            // Sin conexión ahora mismo: se conserva la copia buena que ya se
            // está mostrando. Nunca se borra ni se reemplaza por datos vacíos.
        });
    } else {
        // Primera visita (o caché inválida): hace falta una respuesta válida
        // de red. Solo después de validarla se guarda y se muestra.
        cargarPalabrasConReintentos(2, (data) => {
            guardarCachePalabras(data);
            procesarDatosApp(data);
            avisarDatosListos();
        }, () => {
            mostrarErrorCargaInicial();
            avisarDatosListos();
        });
    }
}

// --- RED DE SEGURIDAD FINAL ---
// Último resguardo por si algún error no contemplado (por ejemplo, una
// excepción dentro de procesarDatosApp) impide que se llegue a mostrar
// contenido o el aviso de error. Si 15 segundos después de cargar la
// página "Seña del día" sigue mostrando "Cargando..." y no hay datos, se
// fuerza el aviso con botón "Reintentar" en vez de dejarlo así para
// siempre.
// IMPORTANTE: este temporizador NO depende de "window.load" a propósito.
// window.load solo se dispara cuando TODA la página terminó de cargar
// (imágenes, miniaturas de YouTube, fuentes, etc.), no solo el JSON de
// palabras. Con señal débil, window.load puede tardar mucho más que estos
// 15s (o no llegar nunca si algún recurso de terceros nunca responde),
// dejando "Seña del día" y "Categorías" en "Cargando..." para siempre, sin
// que este aviso de error/Reintentar llegue a mostrarse nunca. Al colgar
// el contador directamente del momento en que este script se ejecuta (ya
// va casi al final del <body>, así que el HTML relevante ya existe),
// queda garantizado que el aviso aparece sí o sí, sin importar cuánto
// tarden en llegar el resto de recursos de la página.
setTimeout(() => {
    const senal = document.getElementById("senalDelDia");
    const panel = document.getElementById("panelCategoriasDiccionario");
    // Antes esto solo miraba "App.datos.length === 0": si un error a
    // mitad de procesarDatosApp dejaba App.datos ya asignado pero el resto
    // de la función sin terminar (ver el try/catch de ahí), esta condición
    // nunca era verdadera y el aviso de error nunca se mostraba. Ahora se
    // fija en lo que el usuario realmente sigue viendo en pantalla.
    const senalSigueCargando = senal && senal.textContent && senal.textContent.indexOf("Cargando") !== -1;
    const panelSigueCargando = panel && panel.textContent && panel.textContent.indexOf("Cargando") !== -1;
    if (senalSigueCargando || panelSigueCargando) {
        console.warn("Red de seguridad: una sección quedó colgada, forzando aviso de error.");
        mostrarErrorCargaInicial();
        avisarDatosListos();
    }
}, 15000);

function procesarDatosApp(data) {
          // Todo el cuerpo va envuelto en try/catch a propósito: si CUALQUIER
          // línea de acá abajo lanza una excepción (por ejemplo, un dato mal
          // escrito en el Google Sheet de origen que rompe alguna de estas
          // funciones), antes la función se detenía en silencio ahí mismo.
          // Como App.datos ya se había asignado en la primera línea, la "red
          // de seguridad" de más abajo (que solo revisa si App.datos sigue
          // vacío) nunca se activaba, y "Seña del día"/"Categorías" se
          // quedaban en "Cargando…" para siempre sin ningún aviso. Con el
          // catch, cualquier error futuro termina mostrando el aviso de
          // error + botón "Reintentar" en vez de un spinner mudo.
          try {
            // Regla pública del Diccionario: palabra + definición + categoría + imagen real.
            // El video es opcional; una descripción de imagen o placeholder NO cuenta como imagen.
            App.datos = obtenerDatosDiccionarioPublicables(data);
            App.estadoDatos = "listo";
            migrarFavoritosEHistorialAIds();
            // Las categorías reales del diccionario (Diccionario, columna C)
            // recién están disponibles acá, así que se pintan las tarjetas
            // en cuanto llegan las palabras.
            renderCategoriasDiccionario();
            actualizarEstadisticas();
            mostrarFavoritos();

            const urlParams = new URLSearchParams(window.location.search);
            // Enlaces antiguos de «novedades compartidas» apuntaban a Diccionario;
            // «Lo nuevo» ahora vive solo en Vocabulario (página de inicio).
            if (urlParams.get("vista") === "diccionario" && urlParams.getAll("nuevo").length) {
                urlParams.set("vista", "vocabulario");
            }
            const palabraEnUrl = urlParams.get("p");
            // La vista destino se lee ANTES de pintar la seña del día: si
            // el usuario en realidad va a "Temas orden", "Herramientas" o
            // "Sobre Nosotros", mostrarSenalDelDia() nunca llega a pintarse
            // con el título "Diccionario" de por medio. Antes se pintaba
            // siempre y recién después se simulaba el clic a la otra
            // sección, lo que dejaba ver un parpadeo con contenido
            // mezclado (título de Diccionario + tarjetas de Vocabulario).
            // Vocabulario es la página de inicio: sin vista/palabra/letra/
            // categoría en la URL se abre Vocabulario (ver urlSinDestinoInicial).
            const inicioEnVocabulario = urlSinDestinoInicial(urlParams);
            const vistaEnUrlPrevia = inicioEnVocabulario ? "vocabulario" : urlParams.get("vista");
            if (!palabraEnUrl && (vistaEnUrlPrevia === "vocabulario" || vistaEnUrlPrevia === "temas" || vistaEnUrlPrevia === "nosotros" || (vistaEnUrlPrevia && vistaEnUrlPrevia.indexOf("herramientas") === 0))) {
                // Vocabulario también lleva la tarjeta Descubre: se pinta antes de
                // ocultar el bloque de inicio (el clic a Vocabulario la vuelve a mostrar).
                if (vistaEnUrlPrevia === "vocabulario" || vistaEnUrlPrevia === "temas") {
                    try { mostrarSenalDelDia(); } catch (errorSenalVocabulario) {
                        console.error("No se pudo pintar Descubre en Vocabulario:", errorSenalVocabulario);
                    }
                }
                ocultarBloqueInicio();
            } else {
                mostrarSenalDelDia();
            }

            if (palabraEnUrl) {
                const fuentePalabraEnUrl = String(urlParams.get("fuente") || "").toLowerCase();
                if(fuentePalabraEnUrl === "vocabulario"){
                    // Restauramos primero la pantalla Vocabulario sin crear
                    // una nueva entrada de historial; después se abre la
                    // ficha exacta de Vocabulario cuando su banco esté listo.
                    restaurandoHistorialNavegador = true;
                    saltarScrollAlAbrirVocabulario = true;
                    omitirAvisoVocabularioUnaVez = true;
                    const btnCategorias = document.getElementById("btnCategorias");
                    if(btnCategorias) btnCategorias.click();
                    restaurandoHistorialNavegador = false;
                    restaurarPalabraDesdeUrl(palabraEnUrl, {
                        noActualizarHistorial: true,
                        fuente: "vocabulario",
                        enCategorias: true
                    });
                } else {
                    // La página arranca marcada en Vocabulario; una ficha del
                    // Diccionario debe dejar marcado "Diccionario" en el menú.
                    activarBotonMenu("btnInicio");
                    restaurarPalabraDesdeUrl(palabraEnUrl, {
                        noActualizarHistorial: true,
                        fuente: "diccionario",
                        enCategorias: false
                    });
                }
            } else {
                // Si no hay una palabra específica que restaurar, revisa si
                // el usuario estaba en "Temas orden" o "Herramientas" antes
                // del refresh (ver actualizarVistaUrl) y lo deja ahí mismo
                // en vez de mandarlo siempre a Inicio.
                const vistaEnUrl = vistaEnUrlPrevia;
                const letraEnUrl = urlParams.get("letra");
                const categoriaDiccionarioEnUrl = urlParams.get("categoriaDiccionario");
                // Esta navegación es una RESTAURACIÓN de la URL que ya
                // existe al cargar/F5; no debe crear nuevas entradas.
                restaurandoHistorialNavegador = true;
                if (letraEnUrl) {
                    irAlBuscador({ sinEnfoque: true, irArriba: true });
                    filtrarPorLetra(letraEnUrl, { noActualizarHistorial: true });
                } else if (categoriaDiccionarioEnUrl) {
                    irAlBuscador({ sinEnfoque: true, irArriba: true });
                    filtrarPorCategoriaDiccionario(categoriaDiccionarioEnUrl, { noActualizarHistorial: true });
                } else if (vistaEnUrl === "diccionario") {
                    // Diccionario ya no es la pantalla por defecto: tiene su
                    // propia URL (?vista=diccionario).
                    irAlBuscador({ sinEnfoque: true, irArriba: true });
                } else if (vistaEnUrl === "vocabulario" || vistaEnUrl === "temas") {
                    const btnCategorias = document.getElementById("btnCategorias");
                    // Apertura por enlace directo: no mostrar el aviso modal ni
                    // disparar animaciones/scrolls de una entrada manual.
                    saltarScrollAlAbrirVocabulario = true;
                    omitirAvisoVocabularioUnaVez = true;
                    if (btnCategorias) btnCategorias.click();
                    // (antes, un segundo toque en "Vocabulario" desde la barra
                    // inferior forzaba un refresco real de la página y acá se
                    // restauraba la búsqueda/categoría; esa función ya no
                    // existe, pero esta restauración sigue sirviendo para un
                    // refresco manual normal del navegador, ej. F5).
                    const textoBusquedaUrl = urlParams.get("buscar");
                    const categoriaUrl = destinoVocabularioInicialPendiente && destinoVocabularioInicialPendiente.tipo === "categoria"
                        ? destinoVocabularioInicialPendiente.nombre
                        : urlParams.get("categoria");
                    const coleccionUrl = destinoVocabularioInicialPendiente && destinoVocabularioInicialPendiente.tipo === "coleccion"
                        ? destinoVocabularioInicialPendiente.nombre
                        : urlParams.get("coleccion");
                    if (textoBusquedaUrl && buscarCategorias) {
                        buscarCategorias.value = textoBusquedaUrl;
                        buscarEnCategorias();
                    } else if (coleccionUrl && typeof mostrarEtiquetaVocabulario === "function") {
                        // Conserva el destino, pero no pinta una colección vacía
                        // mientras data/vocabulario.json sigue cargando.
                        coleccionActualMostrada = coleccionUrl;
                        categoriaActualMostrada = null;
                        const apiVocabulario = window.LSPediaVocabularioPublico;
                        if(apiVocabulario && typeof apiVocabulario.cargar === "function"){
                            apiVocabulario.cargar();
                        }
                        if(apiVocabulario && typeof apiVocabulario.listo === "function" && apiVocabulario.listo()){
                            restaurarDestinoVocabularioInicial();
                        }
                    } else if (categoriaUrl && typeof mostrarCategoria === "function") {
                        // La categoría puede pedirse antes de que QuizV2 termine
                        // de cargar. Conservamos el destino y la repintamos en
                        // cuanto llegue el banco, evitando una grilla vacía.
                        categoriaActualMostrada = categoriaUrl;
                        mostrarCategoria(categoriaUrl, { noActualizarHistorial: true });
                    }
                } else if (vistaEnUrl === "nosotros") {
                    const btnSobreNosotros = document.getElementById("btnSobreNosotros");
                    if (btnSobreNosotros) btnSobreNosotros.click();
                } else if (vistaEnUrl && vistaEnUrl.indexOf("herramientas") === 0) {
                    // A diferencia de "temas" y "nosotros" (que restauran
                    // simulando el clic real del botón del menú, y por lo
                    // tanto ya pasan por activarBotonMenu), acá se llamaba
                    // directo a mostrarSeccionHerramientas() sin marcar
                    // "Herramientas" como botón activo del menú. Como
                    // "Inicio" arranca con la clase "active" fija en el
                    // HTML, tras un refresco en Herramientas ese botón
                    // seguía figurando "activo", y el bloque de "Palabras
                    // sugeridas" (que se calcula mirando si Inicio está
                    // activo, ver el script de chips más abajo en
                    // index.html) terminaba mostrándose también acá, cuando
                    // debe verse solo en Diccionario.
                    activarBotonMenu("btnHerramientas");
                    mostrarSeccionHerramientas();
                    // Si además había un módulo puntual abierto (selector móvil /
                    // modo escritorio forzado), lo reabre tal cual estaba.
                    if (vistaEnUrl === "herramientas-subtitulos" && btnHerrMovilSubtitulos) {
                        btnHerrMovilSubtitulos.click();
                    } else if (vistaEnUrl === "herramientas-jugar" && btnHerrMovilJugar) {
                        btnHerrMovilJugar.click();
                    } else if (vistaEnUrl === "herramientas-alfabetizacion" && btnHerrMovilAlfabetizacion) {
                        btnHerrMovilAlfabetizacion.click();
                    }
                }
                restaurandoHistorialNavegador = false;
            }
          } catch (error) {
            restaurandoHistorialNavegador = false;
            console.error("Error al procesar los datos del diccionario:", error);
            if (!window.App || !Array.isArray(App.datos) || App.datos.length === 0) {
                mostrarErrorCargaInicial();
            } else {
                try { renderCategoriasDiccionario(); } catch (errorCategorias) {
                    console.error("No se pudieron recuperar las categorías:", errorCategorias);
                }
                try { mostrarSenalDelDia(); } catch (errorSenal) {
                    console.error("No se pudo recuperar Descubre:", errorSenal);
                }
            }
          }
}

// Aviso + botón "Reintentar" cuando, tras varios intentos, no se pudo
// cargar data/palabras.json (típico de una conexión móvil inestable). Sin
// esto, "Seña del día" se quedaba con el título/descripción vacíos (ver
// captura reportada) y "Categorías" se quedaba con el encabezado pero sin
// ninguna tarjeta debajo, sin ninguna pista de que algo había fallado.
function mostrarErrorCargaInicial() {
    const senal = document.getElementById("senalDelDia");
    const label = document.getElementById("labelSenalDelDia");
    const titulo = document.getElementById("tituloDelDia");
    const descripcion = document.getElementById("descripcionDelDia");
    const categoria = document.getElementById("categoriaDelDia");
    const btnVer = document.getElementById("btnVerDelDia");
    const miniaturaWrap = document.getElementById("miniaturaDelDiaWrap");

    if (senal) senal.style.display = "";
    if (label) label.textContent = "⚠️ No se pudo cargar";
    if (titulo) titulo.textContent = "Sin conexión";
    if (descripcion) descripcion.textContent = "Revisa tu conexión a internet e inténtalo de nuevo.";
    if (categoria) categoria.textContent = "";
    if (miniaturaWrap) miniaturaWrap.classList.add("d-none");
    if (btnVer) {
        btnVer.textContent = "🔄 Reintentar";
        btnVer.onclick = () => location.reload();
        btnVer.setAttribute("aria-label", "Reintentar la carga");
        btnVer.setAttribute("title", "Reintentar la carga");
    }

    const panelCategorias = document.getElementById("panelCategoriasDiccionario");
    if (panelCategorias) {
        panelCategorias.innerHTML = `<div class="col-12 text-center text-muted small py-3">No se pudieron cargar las categorías. Revisa tu conexión e <button type="button" class="btn btn-sm btn-outline-primary ms-1" onclick="location.reload()">inténtalo de nuevo</button>.</div>`;
    }
}
// "const App = {...}" NO se agrega solo a window (a diferencia de "var"
// o de una función declarada), así que hay que exponerlo a mano, igual
// que QuizV2/AlfabetizacionV2/SubtitulosV2 — por si algún otro módulo
// necesita leer App.datos más adelante.
window.App = App;

document.addEventListener("DOMContentLoaded", () => {
    App.iniciar();
    setTimeout(() => {
        try {
            const api = window.LSPediaVocabularioPublico;
            if(destinoVocabularioInicialPendiente && api && typeof api.cargar === "function"){
                Promise.resolve(api.cargar()).then(() => restaurarDestinoVocabularioInicial());
            }
        } catch(error){
            console.warn("No se pudo restaurar el destino inicial de Vocabulario:", error);
        }
    }, 0);
});

// --- TARJETAS DE ESTADÍSTICAS CLICABLES ---
const statCardPalabras = document.getElementById("statCardPalabras");
if (statCardPalabras) {
    statCardPalabras.addEventListener("click", () => {
        // Estadísticas se ven tanto en Vocabulario (inicio) como en
        // Diccionario: cada vista abre su propio índice A-Z.
        const enVocabulario = document.body.classList.contains("vista-temas-movil");
        const indice = document.getElementById(enVocabulario ? "indiceAlfabeticoVocabulario" : "indiceAlfabetico");
        const botonIndice = document.getElementById(enVocabulario ? "btnToggleAbcVocabulario" : "btnToggleAbc");
        if (!indice || !botonIndice) return;
        const yaAbierto = indice.classList.contains("show");
        if (!yaAbierto) {
            botonIndice.click();
        }
        indice.scrollIntoView({ behavior: "smooth", block: "center" });
    });
}

const statCardCategorias = document.getElementById("statCardCategorias");
if (statCardCategorias) {
    statCardCategorias.addEventListener("click", () => {
        // Antes llevaba a "Vocabulario" (btnCategorias.click()). Ahora se
        // queda dentro de la misma sección "Diccionario": el panel de
        // categorías (#filaCategoriasDiccionario, con las tarjetas
        // Vivienda/Familia/Alimentos/etc.) ya vive arriba en esta misma
        // pantalla, así que solo se hace scroll y un resalte breve para
        // que la persona lo ubique, igual que hace la tarjeta "PALABRAS"
        // con el índice A-Z.
        // En Vocabulario (inicio) las categorías viven en #panelCategorias.
        const enVocabularioCat = document.body.classList.contains("vista-temas-movil");
        const panel = document.getElementById(enVocabularioCat ? "panelCategorias" : "filaCategoriasDiccionario");
        if (panel) {
            // Antes usaba block:"center": como el panel es alto (header +
            // grid de tarjetas), centrarlo
            // dejaba la mitad de arriba fuera de pantalla en móvil y el
            // bloque quedaba "cortado". Con scrollAlPrimerResultado (la
            // misma función que usa filtrarPorCategoriaDiccionario) el
            // panel queda anclado arriba, con su encabezado y sus tarjetas
            // visibles desde la primera hasta donde entre en pantalla.
            panel.classList.add("highlight-anim");
            setTimeout(() => panel.classList.remove("highlight-anim"), 2000);
            scrollAlPrimerResultado(panel);
        }
    });
}

const statCardVideos = document.getElementById("statCardVideos");
if (statCardVideos) {
    statCardVideos.addEventListener("click", () => {
        window.open("https://www.youtube.com/@LSPedia-sign/playlists", "_blank", "noopener");
    });
}

const indiceAlfabetico = document.getElementById("indiceAlfabetico");
if(indiceAlfabetico){
    // El diseño actual ya no usa una flecha giratoria: el propio botón
    // El botón A-Z compacto se muestra en Diccionario, pero las letras
    // arrancan cerradas en cualquier tamaño para ahorrar espacio.
    colapsarIndiceAlfabetico();
    desplegarIndiceAlfabetico();
}

// --- BANCO DE LA HOJA 2 (VOCABULARIO / QUIZ) ---
// QuizV2 (js/quiz.js) ya precarga la Vocabulario en segundo plano apenas
// carga la página. Vocabulario reutiliza esa data en vivo, pero desde
// ahora NUNCA se fusiona con App.datos (Diccionario): que ambas fuentes
// tengan una palabra con el mismo nombre es válido y cada ficha conserva
// su propio video, categoría y navegación.
// Una sola fuente pública para búsqueda, independiente del banco de Quiz.
function obtenerBancoHoja2() {
    return window.LSPediaVocabularioPublico ? window.LSPediaVocabularioPublico.obtener() : [];
}
function asegurarBancoVocabularioParaBusqueda() {
    const api = window.LSPediaVocabularioPublico;
    return api ? api.cargar() : Promise.resolve();
}
function resolverPrioridadBusqueda(consulta) {
    if(App.estadoDatos !== 'listo') return { tipo: App.estadoDatos, fuente: 'diccionario' };
    const api = window.LSPediaVocabularioPublico;
    const estado = api ? api.estado() : 'cargando';
    return window.LSPediaBusquedaCore.resolver(consulta, App.datos, obtenerBancoHoja2(), estado);
}
function mostrarEstadoBusqueda(tipo) {
    const faltaDiccionario = App.estadoDatos !== 'listo';
    sugerencias.style.display = 'block';
    sugerencias.innerHTML = tipo === 'error'
        ? '<div class="list-group-item" role="status">No pudimos completar la búsqueda. <button type="button" class="btn btn-sm btn-primary" id="reintentarBusqueda">Reintentar</button></div>'
        : '<div class="list-group-item" role="status">Buscando también en Vocabulario…</div>';
    if(tipo === 'cargando' && faltaDiccionario) sugerencias.textContent = 'Cargando Diccionario…';
    const boton = document.getElementById('reintentarBusqueda');
    if (boton) boton.onclick = (evento) => {
        evento.preventDefault();
        evento.stopPropagation();
        if(faltaDiccionario) { App.estadoDatos = 'cargando'; cargarPalabrasJson(); }
        window.LSPediaVocabularioPublico.recargar();
        buscarPalabras();
    };
}
// Refrescar solo una consulta que sigue abierta: no reabrir la lista sobre una ficha.
function restaurarDestinoVocabularioInicial(){
    const api = window.LSPediaVocabularioPublico;
    if(!api || typeof api.listo !== 'function' || !api.listo()) return false;

    const destino = destinoVocabularioInicialPendiente;
    const coleccion = destino && destino.tipo === 'coleccion'
        ? destino.nombre
        : coleccionActualMostrada;
    const categoria = destino && destino.tipo === 'categoria'
        ? destino.nombre
        : categoriaActualMostrada;

    if(coleccion){
        coleccionActualMostrada = coleccion;
        categoriaActualMostrada = null;
        mostrarEtiquetaVocabulario(coleccion, {
            noActualizarHistorial: true,
            sinScroll: true,
            animarEntrada: true,
            centrarAlAbrir: true
        });
        const url = '/?vista=vocabulario&coleccion=' + encodeURIComponent(coleccion);
        window.history.replaceState(
            { tipo: 'coleccionVocabulario', coleccion },
            '',
            url
        );
        destinoVocabularioInicialPendiente = null;
        return true;
    }

    if(categoria){
        categoriaActualMostrada = categoria;
        coleccionActualMostrada = null;
        mostrarCategoria(categoria, {
            noActualizarHistorial: true,
            sinScroll: true,
            animarEntrada: true,
            centrarAlAbrir: true
        });
        const url = '/?vista=vocabulario&categoria=' + encodeURIComponent(categoria);
        window.history.replaceState(
            { tipo: 'categoriaVocabulario', categoria },
            '',
            url
        );
        destinoVocabularioInicialPendiente = null;
        return true;
    }
    return false;
}

document.addEventListener('lspedia:vocabularioPublicoListo', () => {
    if (buscar.value.trim() && sugerencias.style.display !== 'none') buscarPalabras();

    // Una ficha compartida de Vocabulario debe restaurarse desde ESTA fuente
    // pública, que es la misma que alimenta la sección. Antes este listener
    // salía inmediatamente al detectar ?p=..., mientras restaurarPalabraDesdeUrl
    // esperaba exclusivamente a QuizV2. Si QuizV2 no terminaba de cargar, la
    // URL quedaba indefinidamente en "Cargando..." aunque Vocabulario ya estaba listo.
    const paramsInicio = new URLSearchParams(location.search);
    const palabraInicio = paramsInicio.get('p');
    const fuenteInicio = String(paramsInicio.get('fuente') || '').toLowerCase();
    if(palabraInicio){
        if(fuenteInicio === 'vocabulario'){
            const item = buscarPalabraPorReferencia(palabraInicio, obtenerDatosVocabulario());
            if(item){
                mostrarPalabraSimplificada(item, {
                    noActualizarHistorial: true,
                    fuente: 'vocabulario',
                    enCategorias: true
                });
            }
        }
        return;
    }

    if(restaurarDestinoVocabularioInicial()) return;

    if (coleccionActualMostrada) {
        const claveColeccion = norm(coleccionActualMostrada);
        const yaPintada = resultadoCategorias
            && resultadoCategorias.dataset.lspColeccion === claveColeccion
            && resultadoCategorias.querySelector('.categoria-resultado-item');
        if(!yaPintada){
            mostrarEtiquetaVocabulario(coleccionActualMostrada, {
                noActualizarHistorial: true,
                sinScroll: true
            });
        }
    } else if (categoriaActualMostrada) {
        const claveCategoria = norm(categoriaActualMostrada);
        const yaPintada = resultadoCategorias
            && resultadoCategorias.dataset.lspCategoria === claveCategoria
            && resultadoCategorias.querySelector('.categoria-resultado-item');
        if(!yaPintada){
            mostrarCategoria(categoriaActualMostrada, {
                noActualizarHistorial: true,
                sinScroll: true
            });
        }
    } else if (document.body.classList.contains('vista-temas-movil')) {
        mostrarCategorias();
    }
});

document.addEventListener('lspedia:datosListos', () => {
    if (buscar.value.trim() && sugerencias.style.display !== 'none') buscarPalabras();
});
document.addEventListener('lspedia:vocabularioPublicoError', () => {
    if (buscar.value.trim() && sugerencias.style.display !== 'none') buscarPalabras();
});

// Busca una palabra en Vocabulario sin mezclar sus resultados con el
// Diccionario. La prioridad es estricta:
//   0 = palabra exacta
//   1 = variante/forma exacta (incluye conjugaciones si están registradas
//       en la columna "variantes")
//   2 = coincidencia por forma relacionada muy cercana
// No usamos coincidencias parciales aquí: una palabra del Vocabulario solo
// se ofrece como alternativa cuando existe una relación lingüística clara.
function generarConjugacionesRegulares(...args) { return window.LSPediaBusquedaCore.generarConjugacionesRegulares(...args); }

// Busca una palabra en Vocabulario sin mezclar sus resultados con el
// Diccionario. Prioridad:
//   0 = palabra exacta
//   1 = variante registrada exactamente
//   2 = conjugación regular de un verbo cuyo infinitivo está en Vocabulario
//
// No usamos similitud ortográfica aquí. Si una persona escribe mal una
// palabra y no existe una variante/conjugación válida, el flujo pasa a
// "¿Quizás quisiste decir...?".
function buscarCoincidenciaEnVocabulario(texto, opciones = {}){
    const consulta = norm(String(texto || "").trim());
    if(!consulta) return null;

    const banco = obtenerBancoHoja2();
    if(!Array.isArray(banco) || banco.length === 0) return null;

    const exacta = banco.find(registro => registro && norm(registro.palabra) === consulta);
    if(exacta) return { registro: exacta, tipo: "exacta", forma: exacta.palabra };
    for(const registro of banco){
        if(!registro) continue;
        const variantes = String(registro.variantes || "")
            .split(",")
            .map(v => v.trim())
            .filter(Boolean);

        const varianteExacta = variantes.find(v => norm(v) === consulta);
        if(varianteExacta){
            return { registro, tipo: "variante", forma: varianteExacta };
        }
    }

    if(opciones.permitirConjugacion !== false){
        for(const registro of banco){
            if(!registro || !/^[a-záéíóúñ]+(ar|er|ir)$/i.test(String(registro.palabra || "").trim())) continue;
            const conjugaciones = generarConjugacionesRegulares(registro.palabra);
            const conjugacion = conjugaciones.find(v => norm(v) === consulta);
            if(conjugacion && norm(registro.palabra) !== consulta){
                return { registro, tipo: "conjugacion", forma: conjugacion };
            }
        }
    }

    return null;
}
// Compatibilidad con el nombre anterior.
function buscarCoincidenciaExactaEnVocabulario(texto){
    const resultado = buscarCoincidenciaEnVocabulario(texto, { permitirRelacionCercana: false });
    return resultado ? resultado.registro : null;
}

// Abre directamente la ficha de Vocabulario encontrada desde una búsqueda
// sin resultado en Diccionario.
function abrirResultadoVocabularioDesdeBusqueda(palabra){
    if(!palabra) return false;
    // Usa la misma apertura que las fichas de «Lo nuevo»: activa Vocabulario
    // antes de pintar para no heredar la cuadrícula de escritorio de Diccionario.
    return mostrarPalabraVocabularioPorReferencia(obtenerIdPalabra(palabra));
}

// La precarga en segundo plano de QuizV2 puede tardar unos segundos en
// llegar (esperando un "momento libre" del navegador + la respuesta de
// Google Sheets). Para que el buscador no dependa de esa espera:
// 1) Apenas hay algo escrito en el buscador, le pedimos a QuizV2 que
//    apure la carga si todavía no la tiene (asegurarBancoCargado no hace
//    nada si ya está cargada o si ya hay una petición en curso).
// 2) Nos suscribimos a onBancoListo para volver a ejecutar la búsqueda
//    en cuanto lleguen los datos, así el usuario ve aparecer los
//    resultados de la Vocabulario sin tener que volver a escribir.
document.addEventListener("DOMContentLoaded", () => {
    if (window.QuizV2 && typeof QuizV2.onBancoListo === "function") {
        QuizV2.onBancoListo(() => {
            actualizarEstadisticas();
            // Si la persona ya está escribiendo una búsqueda, actualizamos
            // inmediatamente las sugerencias para que una coincidencia de
            // Vocabulario aparezca sin tener que volver a escribir.
            if(buscar && buscar.value && buscar.value.trim()){
                buscarPalabras();
            }
            // QuizV2 ya no repinta Vocabulario/Colecciones. La interfaz
            // pública usa data/vocabulario.json y escucha únicamente
            // lspedia:vocabularioPublicoListo. Tener dos fuentes de "listo"
            // hacía que una colección se vaciara o se repintara varias veces.
        });
    } else {
        console.debug("QuizV2 aún no está cargado: las categorías mostrarán sus palabras cuando termine de cargar.");
    }
});

// --- BUSCADOR INTELIGENTE (solo Diccionario) ---
buscar.addEventListener("input", buscarPalabras);

// Normaliza texto para comparar sin importar tildes (adios === Adiós) ni
// mayúsculas/minúsculas, y tratando "ñ" como "n" para que la búsqueda
// también funcione si el usuario escribe sin tilde de la eñe (ano ~ año).
// Se usa en ambos lados de cada comparación para que el buscador tolere
// errores comunes de escritura.
const norm = window.LSPediaBusquedaCore.norm;
function normalizarFormaBusqueda(...args) { return window.LSPediaBusquedaCore.normalizarFormaBusqueda(...args); }
function formasInglesBusqueda(...args) { return window.LSPediaBusquedaCore.formasInglesBusqueda(...args); }
function obtenerVarianteQueCoincide(...args) { return window.LSPediaBusquedaCore.obtenerVarianteQueCoincide(...args); }
function clasificarCoincidencia(...args) { return window.LSPediaBusquedaCore.clasificarCoincidencia(...args); }
function ordenarYLimitarCoincidencias(...args) { return window.LSPediaBusquedaCore.ordenarYLimitarCoincidencias(...args); }
function levenshtein(...args) { return window.LSPediaBusquedaCore.levenshtein(...args); }

function buscarCercanosVocabulario(texto){
    if(texto.length < 3) return [];
    const banco = obtenerBancoHoja2();
    if(!Array.isArray(banco) || !banco.length) return [];

    const normalizarFoneticoBusqueda = (valor) => norm(valor)
        .replace(/h/g, "")
        .replace(/[bv]/g, "b")
        .replace(/ll/g, "y")
        .replace(/z/g, "s")
        .replace(/qu/g, "k")
        .replace(/c(?=[ei])/g, "s")
        .replace(/g(?=[ei])/g, "j");

    const maxDistancia = texto.length >= 11 ? 3 : (texto.length >= 6 ? 2 : 1);
    const qFonetica = normalizarFoneticoBusqueda(texto);
    const candidatos = [];

    banco.forEach(registro => {
        if(!registro || !registro.palabra) return;
        const formas = [registro.palabra]
            .concat(String(registro.variantes || "").split(","))
            .concat(formasInglesBusqueda(registro))
            .map(v => String(v || "").trim())
            .filter(Boolean);

        let mejor = Infinity;
        formas.forEach(forma => {
            mejor = Math.min(mejor, levenshtein(texto, norm(forma)));
            mejor = Math.min(mejor, levenshtein(qFonetica, normalizarFoneticoBusqueda(forma)) + 0.25);
        });

        if(mejor <= maxDistancia){
            candidatos.push({registro, puntaje: mejor});
        }
    });

    candidatos.sort((a,b) => a.puntaje - b.puntaje || norm(a.registro.palabra).localeCompare(norm(b.registro.palabra), "es"));
    return candidatos.slice(0,3).map(x => x.registro);
}

function buscarCercanos(texto, datos) {
    if (texto.length < 3) return [];

    // Además de la distancia de edición normal, usamos una comparación
    // fonética muy conservadora para errores frecuentes del español peruano
    // (por ejemplo aver -> haber, b/v, s/z y la h muda). Solo se usa cuando
    // la búsqueda normal NO encontró nada, así no reemplaza coincidencias reales.
    const normalizarFoneticoBusqueda = (valor) => norm(valor)
        .replace(/h/g, "")
        .replace(/[bv]/g, "b")
        .replace(/ll/g, "y")
        .replace(/z/g, "s")
        .replace(/qu/g, "k")
        .replace(/c(?=[ei])/g, "s")
        .replace(/g(?=[ei])/g, "j");

    // Una palabra larga admite un poco más de error que una corta. El límite
    // sigue siendo pequeño para no sugerir palabras sin relación.
    const maxDistancia = texto.length >= 11 ? 3 : (texto.length >= 6 ? 2 : 1);
    const textoFonetico = normalizarFoneticoBusqueda(texto);
    const candidatos = [];

    (Array.isArray(datos) ? datos : []).forEach(p => {
        const formas = [p && p.palabra]
            .concat(p && p.variantes ? p.variantes.split(',') : [])
            .map(v => String(v || "").trim())
            .filter(Boolean);

        let mejorDistancia = Infinity;
        let mejorDistanciaFonetica = Infinity;
        formas.forEach(forma => {
            mejorDistancia = Math.min(mejorDistancia, levenshtein(texto, norm(forma)));
            mejorDistanciaFonetica = Math.min(
                mejorDistanciaFonetica,
                levenshtein(textoFonetico, normalizarFoneticoBusqueda(forma))
            );
        });

        const coincidePorEdicion = mejorDistancia <= maxDistancia;
        // La vía fonética debe ser todavía más estricta: 0 para palabras
        // cortas y como máximo 1 para palabras de 6+ letras.
        const limiteFonetico = texto.length >= 6 ? 1 : 0;
        const coincidePorFonetica = mejorDistanciaFonetica <= limiteFonetico;

        if (coincidePorEdicion || coincidePorFonetica) {
            candidatos.push({
                p,
                puntaje: Math.min(mejorDistancia, mejorDistanciaFonetica + 0.25)
            });
        }
    });

    candidatos.sort((a, b) =>
        a.puntaje - b.puntaje || a.p.palabra.localeCompare(b.p.palabra, "es")
    );

    // Evita que una misma palabra entre dos veces si varias variantes se
    // parecen a la consulta.
    const vistos = new Set();
    const unicos = [];
    candidatos.forEach(({ p }) => {
        const id = obtenerIdPalabra(p) || norm(p.palabra);
        if (vistos.has(id)) return;
        vistos.add(id);
        unicos.push(p);
    });
    return unicos.slice(0, 3);
}

// Registra únicamente búsquedas confirmadas (Enter/lupa) que no tuvieron
// resultados ni una sugerencia cercana. No se registra cada tecla escrita.
// Tampoco enviamos consultas que parezcan correos, URLs o números largos.
function registrarBusquedaSinResultado(consulta, origen = "diccionario") {
    const termino = String(consulta || "").trim().replace(/\s+/g, " ").slice(0, 80);
    if (termino.length < 2) return;
    if (/@/.test(termino) || /https?:\/\//i.test(termino) || /www\./i.test(termino)) return;
    if (/(?:\d[\s.-]*){7,}/.test(termino)) return;

    try {
        if (typeof window.gtag === "function") {
            window.gtag("event", "search_no_results", {
                search_term: termino,
                search_origin: origen
            });
        }
    } catch (error) {
        console.warn("No se pudo registrar una búsqueda sin resultados:", error);
    }
}

// BUSQUEDAS_POPULARES_GA4_V1_20260911
// Registra únicamente búsquedas explícitas (Enter o lupa), no cada tecla.
// GA4 usa el evento recomendado view_search_results y el parámetro search_term.
function registrarBusquedaGA4(termino, origen){
    const limpio = String(termino || "").trim().replace(/\s+/g, " ").slice(0, 80);
    if(limpio.length < 2) return;
    if(/@/.test(limpio) || /https?:\/\//i.test(limpio) || /www\./i.test(limpio)) return;
    if(/(?:\d[\s.-]*){7,}/.test(limpio)) return;

    try {
        if(typeof window.gtag === "function"){
            window.gtag("event", "view_search_results", {
                search_term: limpio.toLocaleLowerCase("es-PE"),
                search_origin: String(origen || "lspedia")
            });
        }
    } catch(error){
        console.warn("No se pudo registrar la búsqueda en GA4:", error);
    }
}

// Tarjeta visual para una búsqueda del Diccionario que solo existe en
// Vocabulario. Está pensada para comprenderse de un vistazo: miniatura,
// palabra, categoría y una ruta visual Diccionario ✕ → Vocabulario ✓.
function obtenerMiniaturaDerivacionVocabulario(registro){
    const item = registro || {};
    const idVideo = extraerIdYouTube(item.video);
    const primeraImagen = String(item.imagen || "").split(",")[0].trim();
    const imagenSegura = normalizarUrlImagenSegura(primeraImagen);
    return {
        src: imagenSegura || (idVideo ? "https://i.ytimg.com/vi/" + encodeURIComponent(idVideo) + "/mqdefault.jpg" : ""),
        idVideo
    };
}

function etiquetaCoincidenciaDerivacionVocabulario(coincidencia){
    const tipo = String((coincidencia && coincidencia.tipo) || "").toLowerCase();
    if(tipo === "variante") return "Coincide por variante";
    if(tipo === "conjugacion" || tipo === "conjugación") return "Coincide por conjugación";
    return "Resultado exacto";
}

function crearTarjetaDerivacionVocabulario(coincidencia){
    const registro = coincidencia && coincidencia.registro;
    if(!registro) return null;

    const palabra = String(registro.palabra || coincidencia.forma || "Vocabulario").trim();
    const categoria = String(registro.categoria || "Vocabulario").trim();
    const miniatura = obtenerMiniaturaDerivacionVocabulario(registro);

    const tarjeta = document.createElement("button");
    tarjeta.type = "button";
    tarjeta.className = "list-group-item list-group-item-action lsp-vocab-deriva-card";
    tarjeta.setAttribute("aria-label", "Abrir " + palabra + " en Vocabulario");

    const media = document.createElement("span");
    media.className = "lsp-vocab-deriva-media";
    media.setAttribute("aria-hidden", "true");

    const placeholder = document.createElement("span");
    placeholder.className = "lsp-vocab-deriva-placeholder";
    placeholder.textContent = "🤟";
    media.appendChild(placeholder);

    if(miniatura.src){
        const img = document.createElement("img");
        img.className = "lsp-vocab-deriva-thumb";
        img.src = miniatura.src;
        img.alt = "";
        img.loading = "lazy";
        img.decoding = "async";
        img.addEventListener("error", function(){
            img.remove();
        }, { once:true });
        media.appendChild(img);
    }

    if(miniatura.idVideo){
        const play = document.createElement("span");
        play.className = "lsp-vocab-deriva-play";
        play.textContent = "▶";
        media.appendChild(play);
    }

    const contenido = document.createElement("span");
    contenido.className = "lsp-vocab-deriva-content";

    const meta = document.createElement("span");
    meta.className = "lsp-vocab-deriva-meta";

    const badge = document.createElement("span");
    badge.className = "lsp-vocab-deriva-badge";
    badge.textContent = "🗂️ Vocabulario";

    const cat = document.createElement("span");
    cat.className = "lsp-vocab-deriva-category";
    cat.textContent = categoria;

    const match = document.createElement("span");
    match.className = "lsp-vocab-deriva-match";
    match.textContent = etiquetaCoincidenciaDerivacionVocabulario(coincidencia);

    meta.append(badge, cat, match);

    const titulo = document.createElement("span");
    titulo.className = "lsp-vocab-deriva-title";
    titulo.textContent = palabra;

    const ruta = document.createElement("span");
    ruta.className = "lsp-vocab-deriva-route";

    const origen = document.createElement("span");
    origen.className = "lsp-vocab-deriva-source is-missing";
    origen.innerHTML = '<span aria-hidden="true">📘</span><span>Diccionario</span><span class="lsp-vocab-deriva-mark" aria-hidden="true">✕</span>';

    const flecha = document.createElement("span");
    flecha.className = "lsp-vocab-deriva-arrow";
    flecha.textContent = "→";
    flecha.setAttribute("aria-hidden", "true");

    const destino = document.createElement("span");
    destino.className = "lsp-vocab-deriva-source is-found";
    destino.innerHTML = '<span aria-hidden="true">🗂️</span><span>Vocabulario</span><span class="lsp-vocab-deriva-mark" aria-hidden="true">✓</span>';

    ruta.append(origen, flecha, destino);

    const cta = document.createElement("span");
    cta.className = "lsp-vocab-deriva-cta";
    cta.innerHTML = '<span aria-hidden="true">▶&nbsp;</span> Ver esta seña <span aria-hidden="true">&nbsp;→</span>';

    contenido.append(meta, titulo, ruta, cta);
    tarjeta.append(media, contenido);

    tarjeta.addEventListener("click", function(evento){
        evento.preventDefault();
        evento.stopPropagation();
        abrirResultadoVocabularioDesdeBusqueda(registro);
    });

    return tarjeta;
}

function mostrarDerivacionVocabulario(coincidencia){
    const tarjeta = crearTarjetaDerivacionVocabulario(coincidencia);
    if(!tarjeta) return false;
    sugerencias.replaceChildren(tarjeta);
    sugerencias.style.display = "block";
    return true;
}

function buscarPalabras(){
    asegurarBancoVocabularioParaBusqueda();

    const texto = norm(buscar.value.trim());
    ocultarQuiz();
    ocultarAlfabetizacion();
    document.querySelectorAll(".btn-abc.active").forEach(boton => boton.classList.remove("active"));
    sugerencias.innerHTML = "";
    //resultado.innerHTML = "";
    //ultimasPalabras.innerHTML = ""; 
    //panelCategorias.innerHTML = "";
    categoriaActualMostrada = null;
    coleccionActualMostrada = null;
    ocultarPanelesGuardados(); 

    if(texto === "") {
        sugerencias.style.display = "none";
        return;
    }

    // "Descubre" forma parte de la pantalla principal y debe permanecer
    // visible mientras la persona escribe y revisa sugerencias. Solo se
    // oculta cuando realmente se abre una ficha o se cambia de sección.
    const descubreDuranteBusqueda = document.getElementById("senalDelDia");
    if(descubreDuranteBusqueda) descubreDuranteBusqueda.style.display = "";

    // Ordena de lo más exacto a lo más aproximado (ver clasificarCoincidencia
    // y ordenarYLimitarCoincidencias más arriba). Las coincidencias exactas
    // o que empiezan con el texto escrito nunca se recortan; solo se
    // limita cuántas coincidencias "de relleno" (que solo contienen el
    // texto en otra parte) se agregan al final.
    const coincidencias = [];
    App.datos.forEach(p => {
        const rango = clasificarCoincidencia(p, texto);
        if (rango >= 0) coincidencias.push({ p, rango });
    });

    const encontrados = ordenarYLimitarCoincidencias(coincidencias, 15);

    sugerencias.style.display = "block";

    const prioridad = resolverPrioridadBusqueda(texto);
    if(prioridad.tipo === 'cargando' || prioridad.tipo === 'error') {
        mostrarEstadoBusqueda(prioridad.tipo);
        return;
    }
    const coincidenciaVocabulario = prioridad.tipo === 'vocabulario'
        ? { registro: prioridad.registro, tipo: 'exacta', forma: prioridad.forma }
        : (prioridad.tipo === 'aproximada' && !encontrados.some(p => clasificarCoincidencia(p, texto) <= 5)
            ? buscarCoincidenciaEnVocabulario(texto) : null);

    if(encontrados.length===0 || coincidenciaVocabulario){
        if(coincidenciaVocabulario){
            mostrarDerivacionVocabulario(coincidenciaVocabulario);
            return;
        }

                const cercanos = buscarCercanos(texto, App.datos);
        if(cercanos.length > 0){
            sugerencias.innerHTML = `
                <div class="list-group-item text-center py-2" style="background-color: #343a40; border: none;">
                    <span class="text-white d-block small">¿Quisiste decir...?</span>
                </div>`;
            cercanos.forEach(p => {
                const boton = document.createElement("button");
                boton.className = "list-group-item list-group-item-action text-start";
                boton.dataset.lspRef = obtenerIdPalabra(p);

                // Mantiene el mismo formato visual de las sugerencias normales:
                // miniatura de YouTube cuando existe y un marcador si no hay video.
                const idVideoSugerencia = extraerIdYouTube(p.video);
                const miniatura = idVideoSugerencia
                    ? `<div class="sugerencia-thumb-wrap">
                           <img src="https://i.ytimg.com/vi/${encodeURIComponent(idVideoSugerencia)}/mqdefault.jpg" alt="Seña de ${escaparAtributoHtml(p.palabra)}" loading="lazy" onerror="this.closest('.sugerencia-thumb-wrap').classList.add('sin-video');this.remove();">
                           <span class="sugerencia-thumb-play">▶</span>
                       </div>`
                    : `<div class="sugerencia-thumb-wrap sin-video" aria-hidden="true">🤟</div>`;

                boton.innerHTML = `
                    <div class="sugerencia-fila">
                        ${miniatura}
                        <div class="sugerencia-texto">
                            <strong>${escaparHtml(p.palabra)}</strong>
                            <span class="badge" style="font-size: 10px;">${escaparHtml((p.categoria || "").trim())}</span>
                        </div>
                    </div>`;
                boton.onclick = (evento) => {
                    evento.preventDefault();
                    evento.stopPropagation();
                    mostrarPalabra(p);
                };
                sugerencias.appendChild(boton);
            });
            return;
        }

        sugerencias.innerHTML = `
            <div class="list-group-item text-center py-3" style="background-color: #343a40; border: none;">
                <span class="text-white d-block mb-2 small">No hay resultados para "${escaparHtml(texto)}"</span>
                <button class="btn btn-sm btn-warning w-100 fw-bold text-dark" data-bs-toggle="modal" data-bs-target="#modalSugerencia" onclick="document.getElementById('sugerencias').style.display='none'">
                    Sugerir esta palabra
                </button>
            </div>`;
        return;
    }

    encontrados.forEach(p=>{
        const boton=document.createElement("button");
        boton.className="list-group-item list-group-item-action text-start";
        boton.dataset.lspRef = obtenerIdPalabra(p);
        let textoMatch = `<strong>${escaparHtml(p.palabra)}</strong>`;
        const varianteCoincidente = obtenerVarianteQueCoincide(p.variantes, texto);
        if(varianteCoincidente && !norm(p.palabra).includes(texto)){
            textoMatch += ` <small class="text-primary ms-2 fw-bold" style="font-size: 11px;">(Variante: ${escaparHtml(varianteCoincidente)})</small>`;
        }
        const rangoCoincidencia = clasificarCoincidencia(p, texto);
        if(rangoCoincidencia >= 6){
            textoMatch += ` <small class="text-secondary ms-2 fw-bold" style="font-size: 11px;">(en el significado)</small>`;
        }

        // Video-first: miniatura de la seña junto a cada sugerencia,
        // así se reconoce visualmente antes de leer la palabra.
        const idVideoSugerencia = extraerIdYouTube(p.video);
        const miniatura = idVideoSugerencia
            ? `<div class="sugerencia-thumb-wrap">
                   <img src="https://i.ytimg.com/vi/${idVideoSugerencia}/mqdefault.jpg" alt="Seña de ${escaparAtributoHtml(p.palabra)}" loading="lazy">
                   <span class="sugerencia-thumb-play">▶</span>
               </div>`
            : `<div class="sugerencia-thumb-wrap sin-video">🤟</div>`;

        boton.innerHTML=`
            <div class="sugerencia-fila">
                ${miniatura}
                <div class="sugerencia-texto">
                    ${textoMatch}
                    <span class="badge" style="font-size: 10px;">${escaparHtml(p.categoria.trim())}</span>
                </div>
            </div>`;
        boton.onclick=(e)=>{ e.preventDefault(); e.stopPropagation(); mostrarPalabra(p); };
        sugerencias.appendChild(boton);
    });
}

// --- BUSQUEDA DIRECTA ---
if(btnBuscar) btnBuscar.addEventListener("click", ejecutarBusquedaDirecta);
buscar.addEventListener("keypress", (e) => { if (e.key === "Enter") { e.preventDefault(); ejecutarBusquedaDirecta(); } });

// Limpia toda la consulta con un solo toque y vuelve a dejar el buscador listo.
function limpiarBuscadorPrincipal(){
    if(!buscar) return;
    buscar.value = "";
    buscarPalabras();
    sugerencias.style.display = "none";
    buscar.focus({ preventScroll: true });
}

const btnLimpiarBuscar = document.getElementById("btnLimpiarBuscar");
if(btnLimpiarBuscar){
    btnLimpiarBuscar.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        limpiarBuscadorPrincipal();
    });
}

function actualizarBotonLimpiarBuscar(){
    if(!btnLimpiarBuscar || !buscar) return;
    const tieneTexto = String(buscar.value || "").trim().length > 0;
    btnLimpiarBuscar.style.display = tieneTexto ? "flex" : "none";
    btnLimpiarBuscar.setAttribute("aria-hidden", tieneTexto ? "false" : "true");
}

if(buscar){
    buscar.addEventListener("input", actualizarBotonLimpiarBuscar);
    actualizarBotonLimpiarBuscar();
}

async function ejecutarBusquedaDirecta() {
    const consultaOriginal = buscar.value.trim();
    const texto = norm(consultaOriginal);
    if(texto === "") return;
    let prioridad = resolverPrioridadBusqueda(texto);
    if(prioridad.tipo === 'cargando') {
        mostrarEstadoBusqueda('cargando');
        if(App.estadoDatos === 'cargando') {
            await new Promise(resolve => document.addEventListener('lspedia:datosListos', resolve, {once:true}));
        }
        await asegurarBancoVocabularioParaBusqueda();
        if(buscar.value.trim() !== consultaOriginal || sugerencias.style.display === 'none') return;
        prioridad = resolverPrioridadBusqueda(texto);
    }
    if(prioridad.tipo === 'error' || prioridad.tipo === 'cargando') {
        mostrarEstadoBusqueda(prioridad.tipo);
        return;
    }
    registrarBusquedaGA4(consultaOriginal, "diccionario");
    sugerencias.innerHTML = "";
    sugerencias.style.display = "none";

    // Usamos el mismo ranking del autocompletado para que Enter/lupa y las
    // sugerencias se comporten igual. Las coincidencias por nombre/variante
    // abren la ficha; si solo coincide el significado, mostramos la lista
    // para no abrir automáticamente una palabra ambigua.
    const coincidencias = [];
    App.datos.forEach(p => {
        const rango = clasificarCoincidencia(p, texto);
        if (rango >= 0) coincidencias.push({ p, rango });
    });

    if(prioridad.tipo !== "vocabulario" && coincidencias.length > 0 && coincidencias.some(c => c.rango <= 5)) {
        const mejorRango = Math.min(...coincidencias.map(c => c.rango));
        if(mejorRango <= 5) {
            const ordenadas = ordenarYLimitarCoincidencias(coincidencias, 15);
            if(ordenadas.length > 0) {
                mostrarPalabra(ordenadas[0]);
                return;
            }
        }

        // Coincidencia encontrada en significado/ejemplo: dejamos visibles
        // las sugerencias para que la persona elija la palabra correcta.
        buscarPalabras();
        if(sugerencias && sugerencias.children.length) {
            setTimeout(() => sugerencias.scrollIntoView({ behavior: "smooth", block: "nearest" }), 80);
        }
        return;
    }

    // Si no existe en Diccionario, comprobamos Vocabulario en este orden:
    // palabra exacta → variante/conjugación registrada → forma relacionada
    // muy cercana.
    const coincidenciaVocabulario = buscarCoincidenciaEnVocabulario(texto);
    if(coincidenciaVocabulario){
        buscar.blur();
        panelCategorias.innerHTML = "";
        resultadoCategoriasDiccionario.innerHTML = "";
        categoriaActualMostrada = null;
    coleccionActualMostrada = null;
        ultimasPalabras.innerHTML = "";
        ocultarPanelesGuardados();
        const filaCategoriasDiccVocab = document.getElementById("filaCategoriasDiccionario");
        if(filaCategoriasDiccVocab) filaCategoriasDiccVocab.style.display = "none";
        const statsPanelVocab = document.querySelector(".stats-panel-destacado");
        if(statsPanelVocab) statsPanelVocab.style.display = "none";
        const statsHeaderVocab = document.querySelector(".stats-header");
        if(statsHeaderVocab) statsHeaderVocab.style.display = "none";

        const etiqueta = coincidenciaVocabulario.tipo === "exacta"
            ? "coincidencia exacta"
            : (coincidenciaVocabulario.tipo === "variante" ? "variante" : "conjugación");
        resultado.innerHTML =
            '<div class="card shadow-sm mb-4 border-0 animate-fade-in" style="border-radius: 15px; background-color: #f8f9fa;">' +
            '<div class="card-body p-4 text-center">' +
            '<div class="mb-2" style="font-size: 42px;">🗂️</div>' +
            '<h4 class="fw-bold mb-2 text-primary">"' + escaparHtml(consultaOriginal) + '" no está en el Diccionario</h4>' +
            '<p class="fw-bold text-primary mb-3">Encontramos "' + escaparHtml(coincidenciaVocabulario.forma || coincidenciaVocabulario.registro.palabra) + '" en Vocabulario.</p>' +
            '<button type="button" class="btn btn-primary px-4 py-2 rounded-pill fw-bold" id="btnIrVocabularioBusquedaDirecta">🗂️ Ver en Vocabulario</button>' +
            '</div></div>';
        const btnIrVocabulario = document.getElementById("btnIrVocabularioBusquedaDirecta");
        if(btnIrVocabulario) btnIrVocabulario.onclick = () => abrirResultadoVocabularioDesdeBusqueda(coincidenciaVocabulario.registro);
        setTimeout(() => resultado.scrollIntoView({ behavior: "smooth", block: "start" }), 300);
        return;
    }
    // Antes de sugerir una corrección del Diccionario, buscamos también
    // coincidencias cercanas en Vocabulario. Una corrección nunca debe
    // ignorar una entrada válida de la segunda fuente.
    const cercanosVocabulario = buscarCercanosVocabulario(texto);
    if(cercanosVocabulario.length > 0){
        resultado.innerHTML =
            '<div class="card shadow-sm mb-4 border-0 animate-fade-in" style="border-radius:15px;background-color:#f8f9fa;">' +
            '<div class="card-body p-4 text-center">' +
            '<div class="mb-2" style="font-size:42px;">🗂️</div>' +
            '<h4 class="fw-bold mb-2 text-primary">¿Quizás quisiste buscar en Vocabulario?</h4>' +
            '<p class="text-muted small mb-3">Encontramos una palabra parecida: <strong>' + escaparHtml(cercanosVocabulario[0].palabra) + '</strong>.</p>' +
            '<button type="button" class="btn btn-primary px-4 py-2 rounded-pill fw-bold" id="btnIrVocabularioCercano">🗂️ Ver en Vocabulario</button>' +
            '</div></div>';
        const btnVocabCercano = document.getElementById("btnIrVocabularioCercano");
        if(btnVocabCercano) btnVocabCercano.onclick = () => abrirResultadoVocabularioDesdeBusqueda(cercanosVocabulario[0]);
        setTimeout(() => resultado.scrollIntoView({ behavior: "smooth", block: "start" }), 300);
        return;
    }

    // Solo si ninguna fuente tiene una coincidencia razonable, mostramos
    // una corrección del Diccionario.
    const cercanos = buscarCercanos(texto, App.datos);
    if(cercanos.length > 0) {
        buscarPalabras();
        buscar.blur();
        if(sugerencias && sugerencias.children.length) {
            setTimeout(() => sugerencias.scrollIntoView({ behavior: "smooth", block: "nearest" }), 80);
        }
        return;
    }

    // Antes de mostrar "no encontramos", la coincidencia exacta en
    // Vocabulario ya fue comprobada arriba.

    // Solo ahora sabemos que fue una búsqueda confirmada sin resultados.
    registrarBusquedaSinResultado(consultaOriginal, "diccionario");

    buscar.blur();
    panelCategorias.innerHTML = "";
    resultadoCategoriasDiccionario.innerHTML = "";
    categoriaActualMostrada = null;
    coleccionActualMostrada = null;
    ultimasPalabras.innerHTML = "";
    ocultarPanelesGuardados();
    const filaCategoriasDiccBusq = document.getElementById("filaCategoriasDiccionario");
    if(filaCategoriasDiccBusq) filaCategoriasDiccBusq.style.display = "none";
    const statsPanelBusq = document.querySelector(".stats-panel-destacado");
    if(statsPanelBusq) statsPanelBusq.style.display = "none";
    const statsHeaderBusq = document.querySelector(".stats-header");
    if(statsHeaderBusq) statsHeaderBusq.style.display = "none";
    resultado.innerHTML = `
    <div class="card shadow-sm mb-4 border-0 animate-fade-in" style="border-radius: 15px; background-color: #f8f9fa;">
        <div class="card-body p-5 text-center">
            <div style="width: 140px; height: 140px; margin: 0 auto 10px;">
                <video autoplay muted loop playsinline disablepictureinpicture poster="img/avatar_sin_fondo.webp" aria-label="Personaje de LSPedia buscando con una lupa, sin encontrar resultados" style="width: 100%; height: 100%; object-fit: contain;">
                    <source src="img/avatar_lupa.webm" type="video/webm">
                </video>
            </div>
            <h4 class="fw-bold mb-2 text-primary">No encontramos "${escaparHtml(consultaOriginal)}"</h4>
            <p class="text-muted small mb-3">Esta búsqueda se registra sin un identificador personal para ayudarnos a saber qué palabras hacen falta en LSPedia.</p>
            <button class="btn btn-warning px-4 py-2 rounded-pill fw-bold text-dark" data-bs-toggle="modal" data-bs-target="#modalSugerencia">Sugerir esta palabra</button>
        </div>
    </div>`;
    setTimeout(() => resultado.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
}

// --- MOSTRAR PALABRA ---
// Extrae el ID de video de un enlace de YouTube en cualquiera de sus
// formatos comunes (watch?v=, youtu.be/, embed/, shorts/). Si lo que
// llega ya es un ID "pelado" de 11 caracteres (como usa la columna
// "video"), lo devuelve tal cual. Si no reconoce nada, devuelve "".
function extraerIdYouTube(valor) {
    if (valor === null || valor === undefined) return "";
    const texto = String(valor).trim();
    const match = texto.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([A-Za-z0-9_-]{11})/);
    if (match) return match[1];
    if (/^[A-Za-z0-9_-]{11}$/.test(texto)) return texto;
    return "";
}

// --- COMPARTIR ENLACE DE UNA PALABRA (Diccionario y Vocabulario) ---
// Genera el botón que va junto al título de la ficha. Diccionario mantiene
// sus enlaces ?p=..., mientras Vocabulario agrega fuente=vocabulario para
// que una palabra homónima se restaure desde la colección correcta.
function generarBotonCompartir(){
    return `<button type="button" id="btnCompartir" class="btn btn-sm btn-compartir py-1 px-3" title="Compartir esta palabra" aria-label="Compartir esta palabra"><span class="btn-compartir-icono">🔗</span> Compartir</button>`;
}

// Si el navegador soporta la Web Share API (la mayoría de celulares), abre
// el panel nativo para compartir a redes sociales, WhatsApp, etc. Si no
// (la mayoría de escritorios), copia el enlace al portapapeles y lo avisa
// con un pequeño mensaje flotante. Como último respaldo (navegadores muy
// viejos o sin permiso de portapapeles), muestra un prompt con el enlace
// ya seleccionado para copiar a mano.
function compartirPalabra(palabraOReferencia){
    const p = (palabraOReferencia && typeof palabraOReferencia === "object")
        ? palabraOReferencia
        : buscarPalabraPorReferencia(palabraOReferencia, App.datos);
    const nombrePalabra = p && p.palabra ? p.palabra : String(palabraOReferencia || "");
    const referencia = p ? obtenerIdPalabra(p) : String(palabraOReferencia || "");
    const base = window.location.origin + window.location.pathname;
    const url = p
        ? construirUrlPalabra(base, p)
        : base + "?p=" + encodeURIComponent(referencia);
    const textoCompartir = `Descubre el significado de "${nombrePalabra}" en LSPedia 📖`;
    if (navigator.share) {
        navigator.share({ title: "LSPedia", text: textoCompartir, url: url }).catch(() => {});
        return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url)
            .then(() => mostrarAvisoCompartir("🔗 Enlace copiado"))
            .catch(() => window.prompt("Copia este enlace para compartir:", url));
        return;
    }
    window.prompt("Copia este enlace para compartir:", url);
}

// --- COMPARTIR CATEGORÍAS ---
// Las categorías tienen URL propia. En móviles usa el panel nativo y,
// cuando no está disponible, copia el enlace para compartirlo.
function copiarEnlaceCategoriaLSPedia(url){
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url)
            .then(() => mostrarAvisoCompartir("🔗 Enlace de categoría copiado"))
            .catch(() => window.prompt("Copia este enlace para compartir:", url));
        return;
    }
    window.prompt("Copia este enlace para compartir:", url);
}

function compartirCategoriaLSPedia(nombre, fuente){
    const categoria = String(nombre || "").trim();
    if(!categoria) return;

    const esVocabulario = fuente === "vocabulario";
    const referenciaCategoria = categoria.normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    // Compartimos la página SEO estática para que WhatsApp y otras redes
    // reciban título, descripción e imagen de esta categoría sin ejecutar JS.
    const url = window.location.origin
        + "/categoria/" + (esVocabulario ? "vocabulario" : "diccionario")
        + "/" + encodeURIComponent(referenciaCategoria) + "/compartir-20260925-3/";
    const titulo = categoria + " | LSPedia";
    const texto = esVocabulario
        ? `Explora la categoría "${categoria}" en el Vocabulario de LSPedia.`
        : `Explora la categoría "${categoria}" en el Diccionario de LSPedia.`;

    if (navigator.share) {
        navigator.share({ title: titulo, text: texto, url })
            .catch(error => {
                if(error && error.name === "AbortError") return;
                copiarEnlaceCategoriaLSPedia(url);
            });
        return;
    }
    copiarEnlaceCategoriaLSPedia(url);
}

function agregarBotonCompartirCategoria(tarjeta, nombre, fuente){
    if(!tarjeta || tarjeta.querySelector(".btn-compartir-categoria")) return;
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "btn-compartir-categoria";
    boton.setAttribute("aria-label", `Compartir categoría ${nombre}`);
    boton.setAttribute("title", "Compartir categoría");
    boton.innerHTML = '<span aria-hidden="true">↗</span>';
    boton.addEventListener("click", evento => {
        evento.preventDefault();
        evento.stopPropagation();
        compartirCategoriaLSPedia(nombre, fuente);
    });
    tarjeta.appendChild(boton);
}

// Mensaje flotante breve (estilo "toast") que confirma que el enlace se
// copió. Se crea una sola vez y se reutiliza en cada llamada.
function mostrarAvisoCompartir(mensaje){
    let toast = document.getElementById("toastCompartir");
    if (!toast) {
        toast = document.createElement("div");
        toast.id = "toastCompartir";
        toast.className = "toast-compartir";
        document.body.appendChild(toast);
    }
    toast.textContent = mensaje;
    clearTimeout(toast._timeoutId);
    toast.classList.add("mostrar");
    toast._timeoutId = setTimeout(() => toast.classList.remove("mostrar"), 2200);
}

// DEFINICION_COLAPSABLE_DICCIONARIO_V1_20260911
// Las definiciones largas del Diccionario se muestran resumidas para que el
// video quede visible mucho antes. El contenido original no se modifica:
// solo se limita visualmente a 4 líneas en móvil y 6 en escritorio.
function inicializarDefinicionColapsable(contenedor){
    if(!contenedor) return;
    const bloque = contenedor.querySelector('[data-definicion-colapsable]');
    if(!bloque) return;

    const texto = bloque.querySelector('.definicion-colapsable-texto');
    const boton = bloque.querySelector('[data-definicion-toggle]');
    if(!texto || !boton) return;

    const medir = () => {
        const ancho = texto.getBoundingClientRect().width;
        if(!ancho) return;

        const estilos = window.getComputedStyle(texto);
        const altoLinea = Number.parseFloat(estilos.lineHeight) || 24;
        const lineasVisibles = window.matchMedia('(max-width: 767.98px)').matches ? 4 : 6;

        // Se mide una copia sin line-clamp para saber si realmente hace falta
        // el botón. Así las definiciones cortas siguen viéndose completas.
        const copia = texto.cloneNode(true);
        copia.removeAttribute('id');
        copia.className = '';
        copia.style.cssText = [
            'position:absolute',
            'visibility:hidden',
            'pointer-events:none',
            'display:block',
            'overflow:visible',
            'height:auto',
            'max-height:none',
            '-webkit-line-clamp:unset',
            '-webkit-box-orient:initial',
            'width:' + ancho + 'px',
            'font-size:' + estilos.fontSize,
            'font-family:' + estilos.fontFamily,
            'font-weight:' + estilos.fontWeight,
            'line-height:' + estilos.lineHeight,
            'letter-spacing:' + estilos.letterSpacing,
            'white-space:normal'
        ].join(';');
        bloque.appendChild(copia);
        const alturaCompleta = copia.scrollHeight;
        copia.remove();

        const esLarga = alturaCompleta > (altoLinea * lineasVisibles + 2);
        if(!esLarga){
            bloque.classList.remove('definicion-colapsable-cerrada');
            boton.hidden = true;
            boton.setAttribute('aria-expanded', 'true');
            return;
        }

        boton.hidden = false;
        if(!bloque.dataset.definicionInicializada){
            bloque.classList.add('definicion-colapsable-cerrada');
            bloque.dataset.definicionInicializada = '1';
        }
    };

    boton.addEventListener('click', () => {
        const estabaCerrada = bloque.classList.contains('definicion-colapsable-cerrada');
        bloque.classList.toggle('definicion-colapsable-cerrada', !estabaCerrada);
        const expandida = estabaCerrada;
        boton.setAttribute('aria-expanded', expandida ? 'true' : 'false');
        boton.innerHTML = expandida ? 'Ver menos <span aria-hidden="true">↑</span>' : 'Ver más <span aria-hidden="true">↓</span>';

        if(!expandida){
            requestAnimationFrame(() => {
                bloque.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            });
        }
    });

    requestAnimationFrame(medir);
}

function mostrarPalabra(p, opciones = {}){
    p = normalizarRegistroPalabraParaFicha(p);
    if(!p || !p.palabra) return;
    // Barrera de separación: una entrada marcada como Vocabulario nunca debe
    // renderizarse con la ficha ni la navegación del Diccionario. Esto también
    // protege flujos antiguos que todavía pudieran llamar mostrarPalabra().
    if(obtenerFuentePalabra(p) === "vocabulario"){
        mostrarPalabraSimplificada(marcarFuenteVocabulario(p), {
            ...opciones,
            fuente: "vocabulario",
            enCategorias: opciones.enCategorias !== false
        });
        return;
    }

    // Vocabulario es la página de inicio y desde ella (Lo nuevo, Mi LSPedia,
    // Descubre...) se pueden abrir fichas del Diccionario. Esa ficha se pinta
    // en la vista Diccionario, así que primero se pasa a esa vista; si no, el
    // resultado quedaba dentro de la pantalla de Vocabulario y borraba sus
    // categorías.
    if(!opciones.enCategorias && document.body.classList.contains("vista-temas-movil")){
        irAlBuscador({ sinEnfoque: true });
    }

    // opciones.enCategorias === true  ->  este resultado viene de la vista
    // "Temas orden" (categorías): se pinta dentro de #resultadoCategorias,
    // con el botón "Atrás" arriba (incluso arriba del video), en vez de en
    // #resultado (que queda por encima del buscador de categorías y
    // provocaba que el botón "Atrás" y la lista de resultados aparecieran
    // debajo del video en vez de arriba).
    // Esta ficha pertenece exclusivamente al Diccionario (Diccionario).
    // Una entrada homónima de Vocabulario se mantiene independiente.
    cerrarPantallaCompletaVideoPalabra();
    const enCategorias = !!opciones.enCategorias;
    ocultarQuiz();
    ocultarAlfabetizacion();
    if(!enCategorias){
        buscar.value = p.palabra;
        buscar.blur();
        sugerencias.innerHTML="";
        sugerencias.style.display = "none";
        panelCategorias.innerHTML = ""; 
        categoriaActualMostrada = null;
    coleccionActualMostrada = null;
        resultado.innerHTML = "";
        ultimasPalabras.innerHTML = "";
        // Al mostrar el resultado de una palabra (búsqueda o categoría)
        // en Diccionario, se ocultan las tarjetas de Categorías y el
        // panel de Estadísticas que quedan arriba del buscador: no
        // aportan nada mientras se está viendo una ficha, y vuelven a
        // aparecer al regresar al inicio (ver mostrarBloqueInicio()).
        const filaCategoriasDicc = document.getElementById("filaCategoriasDiccionario");
        if(filaCategoriasDicc) filaCategoriasDicc.style.display = "none";
        const creadorResultado = document.getElementById("lspCreador");
        if(creadorResultado) creadorResultado.classList.add("d-none");
        const statsPanelResultado = document.querySelector(".stats-panel-destacado");
        if(statsPanelResultado) statsPanelResultado.style.display = "none";
        const statsHeaderResultado = document.querySelector(".stats-header");
        if(statsHeaderResultado) statsHeaderResultado.style.display = "none";
    } else {
        // No tocamos el buscador principal ni las tarjetas de categoría
        // (siguen visibles arriba, igual que al buscar dentro de una
        // categoría o con el buscador de "Temas orden"). Las sugerencias
        // en este modo se pintan en #ultimasPalabrasCategorias (justo
        // debajo de #resultadoCategorias), no en #ultimasPalabras (que
        // queda arriba, lejos de la tarjeta, y no debe tocarse acá).
        resultado.innerHTML = "";
        if(ultimasPalabrasCategorias) ultimasPalabrasCategorias.innerHTML = "";
    }
    ocultarPanelesGuardados();
    const referenciaPalabra = obtenerIdPalabra(p);
    const nuevaUrl = construirUrlPalabra(window.location.pathname, p);
    if(!opciones.noActualizarHistorial){
        registrarUrlEnHistorial(nuevaUrl, {
            tipo: "palabra",
            palabra: referenciaPalabra,
            fuente: "diccionario",
            enCategorias: enCategorias
        });
    }
    actualizarSeoPalabra(p);
    agregarAHistorial(referenciaPalabra);
    registrarProgresoPalabra(p);
    const enFavoritos = esFavorito(referenciaPalabra);
    const textoBoton = enFavoritos ? "★ En favoritos" : "⭐ Agregar a favoritos";
    const botonCompartir = generarBotonCompartir();
    // La columna "imagen" puede traer varias URLs separadas por coma para
    // mostrar más de un ejemplo por palabra. Con una sola imagen se
    // mantiene el comportamiento de siempre (clic para ampliar, sin
    // flechas); con dos o más se arma un carrusel deslizable.
    // Solo imágenes propias: una imagen genérica de categoría no representa necesariamente la palabra.
    const imagenesPalabra = String(p.imagen || "").split(",").map(normalizarUrlImagenSegura).filter(Boolean);
    const bloqueImagen = generarBloqueImagenApoyo(imagenesPalabra, p.palabra);
    const hayVideo = p.video && p.video.trim() !== "";
    const bloqueVideo = hayVideo
        ? `<div id="reproductorPalabra"></div>`
        : `<div class="d-flex flex-column align-items-center justify-content-center h-100 bg-light text-muted text-center p-3">
                <span class="fs-1 mb-2">🤟</span>
                <span class="small fw-bold">Video próximamente</span>
                <span class="small">Todavía no hemos grabado la seña de esta palabra.</span>
           </div>`;
    const bloqueControlesVideo = hayVideo
            ? `<div class="controles-video d-flex align-items-center justify-content-center gap-2 mt-2 flex-nowrap">
                <button type="button" class="btn btn-sm btn-outline-secondary" id="btnRetroceder10" disabled data-inicio-youtube title="Retroceder 1 segundo" aria-label="Retroceder 1 segundo">⏪ <span class="controles-video-texto">1s</span></button>
                <button type="button" class="btn btn-sm btn-primary" id="btnPlayPause" disabled data-inicio-youtube title="Reproducir o pausar" aria-label="Reproducir o pausar">▶️ <span class="controles-video-texto">Iniciar</span></button>
                <button type="button" class="btn btn-sm btn-outline-secondary" id="btnReiniciarPalabra" disabled data-inicio-youtube title="Reiniciar desde el principio" aria-label="Reiniciar desde el principio">↺ <span class="controles-video-texto">Más</span></button>
                <button type="button" class="btn btn-sm btn-outline-secondary" id="btnAvanzar10" disabled data-inicio-youtube title="Avanzar 3 segundos" aria-label="Avanzar 3 segundos"><span class="controles-video-texto">3s</span> ⏩</button>
                <div class="controles-video-velocidad">
                    <button type="button" class="btn btn-sm btn-outline-secondary" id="btnPalabraVelocidadLenta" title="Reducir velocidad" aria-label="Reducir velocidad">🐢</button>
                    <span class="small fw-bold text-muted" id="palabraVelocidadLabel">1x</span>
                    <button type="button" class="btn btn-sm btn-outline-secondary" id="btnPalabraVelocidadRapida" title="Aumentar velocidad" aria-label="Aumentar velocidad">🐇</button>
                </div>
                <button type="button" class="btn btn-sm btn-outline-secondary" id="btnPalabraFullscreen" title="Ver en pantalla completa" aria-label="Ver en pantalla completa">⛶</button>
           </div>`
        : "";
    const variantes = String(p.variantes || "").trim();
    const bloqueVariantes = variantes ? `<p class="vocab-ficha-variantes">(${escaparHtml(variantes)})</p>` : "";

    // Columna "senaSugerida" de la Diccionario: es un ID/URL de YouTube, así que
    // en vez de mostrarla como texto se arma una tercera caja con su propio
    // reproductor controlable (mismos botones que el video principal, pero
    // con IDs "...Sugerida" para no chocar con los del reproductor principal).
    const idVideoSugerida = extraerIdYouTube(p.senasugerida);
    const bloqueSenaSugerida = idVideoSugerida
        ? `<div class="apoyo-panel mt-3 mt-lg-0">
                <span class="apoyo-panel-titulo">💡 Seña</span>
                <div class="reproductor-palabra-wrap shadow-sm rounded overflow-hidden border mx-0" id="reproductorSugeridaWrap" style="max-width: none;">
                    <div id="reproductorSugerida"></div>
                </div>
                <div class="controles-video controles-video-compactos d-flex align-items-center justify-content-center gap-2 mt-2 flex-nowrap">
                    <button type="button" class="btn btn-sm btn-outline-secondary" id="btnRetroceder10Sugerida" disabled data-inicio-youtube title="Retroceder 1 segundo" aria-label="Retroceder 1 segundo">⏪ 1s</button>
                    <button type="button" class="btn btn-sm btn-primary" id="btnPlayPauseSugerida" disabled data-inicio-youtube title="Reproducir o pausar" aria-label="Reproducir o pausar">▶️ Iniciar</button>
                    <button type="button" class="btn btn-sm btn-outline-secondary" id="btnReiniciarSugerida" disabled data-inicio-youtube title="Reiniciar desde el principio" aria-label="Reiniciar desde el principio">↺ Más</button>
                    <button type="button" class="btn btn-sm btn-outline-secondary" id="btnAvanzar10Sugerida" disabled data-inicio-youtube title="Avanzar 3 segundos" aria-label="Avanzar 3 segundos">3s ⏩</button>
                    <div class="controles-video-velocidad">
                        <button type="button" class="btn btn-sm btn-outline-secondary" id="btnVelocidadLentaSugerida" title="Reducir velocidad" aria-label="Reducir velocidad">🐢</button>
                        <span class="small fw-bold text-muted" id="velocidadLabelSugerida">1x</span>
                        <button type="button" class="btn btn-sm btn-outline-secondary" id="btnVelocidadRapidaSugerida" title="Aumentar velocidad" aria-label="Aumentar velocidad">🐇</button>
                    </div>
                    <button type="button" class="btn btn-sm btn-outline-secondary" id="btnSugeridaFullscreen" title="Ver en pantalla completa" aria-label="Ver en pantalla completa">⛶</button>
                </div>
           </div>`
        : "";

    const contenedorDestino = enCategorias ? resultadoCategorias : resultado;
    contenedorDestino.innerHTML = `
    ${enCategorias ? botonAtrasCategorias() : ""}
    <div class="card shadow-sm mb-4 animate-fade-in vocab-ficha dicc-ficha" style="border-radius: 15px; border-color: #dceefc;">
        <div class="card-body vocab-ficha-cuerpo">
            <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
                <span class="badge bg-primary" style="font-size: 11px;">${escaparHtml(p.categoria.trim())}</span>
                <div class="d-flex gap-2 flex-shrink-0 flex-wrap justify-content-end">
                    ${botonCompartir}
                    <button id="btnFavorito" class="btn btn-sm btn-outline-primary py-1 px-3" style="border-radius: 15px; font-size: 12px; font-weight: bold;">${textoBoton}</button>
                </div>
            </div>
            <div class="vocab-ficha-encabezado">
                <h3 class="vocab-ficha-palabra">${escaparHtml(p.palabra)}</h3>
                ${bloqueVariantes}
            </div>
            <div class="definicion-colapsable definicion-colapsable-cerrada mb-3" data-definicion-colapsable>
                <div class="definicion-colapsable-contenido">
                    <div class="definicion-colapsable-texto" id="definicionPalabraTexto">${formatearDefinicion(p.definicion)}</div>
                </div>
                <button type="button" class="definicion-colapsable-toggle" data-definicion-toggle aria-expanded="false" aria-controls="definicionPalabraTexto" hidden>
                    Ver más <span aria-hidden="true">↓</span>
                </button>
            </div>
            <div class="vocab-ficha-medios">
                <div class="vocab-ficha-video">
                    <span class="text-muted d-block small fw-bold mb-2 uppercase tracking-wider text-md-start">🤟 Significado:</span>
                    <div class="reproductor-palabra-wrap shadow-sm rounded overflow-hidden border" id="reproductorPalabraWrap">
                        ${bloqueVideo}
                    </div>
                    ${bloqueControlesVideo}
                </div>
                <div class="vocab-ficha-apoyos d-flex flex-column gap-3">
                    <figure class="apoyo-panel apoyo-panel-vocabulario vocab-ficha-imagen">
                        <figcaption class="vocab-ficha-etiqueta">${escaparHtml(p.palabra)}</figcaption>
                        <div class="apoyo-panel-caja">
                            ${bloqueImagen}
                        </div>
                    </figure>
                    ${bloqueSenaSugerida}
                </div>
            </div>
            ${hayVideo || idVideoSugerida ? invitacionCanalLSPedia() : ""}
        </div>
    </div>`;
    inicializarDefinicionColapsable(contenedorDestino);
    document.getElementById("btnFavorito").addEventListener("click", () => {
        const ahoraEnFavoritos = alternarFavorito(referenciaPalabra);
        document.getElementById("btnFavorito").textContent = ahoraEnFavoritos ? "★ En favoritos" : "⭐ Agregar a favoritos";
        mostrarFavoritos();
    });
    const btnCompartirDicc = document.getElementById("btnCompartir");
    if (btnCompartirDicc) btnCompartirDicc.addEventListener("click", () => compartirPalabra(p));
    if (!enCategorias) {
        mostrarSugerenciasRelacionadas(p, ultimasPalabras);
    } else {
        mostrarSugerenciasRelacionadas(p, ultimasPalabrasCategorias, { clickAbreEnCategorias: true });
    }
    if (hayVideo) {
        inicializarReproductorPalabra(p.video);
    } else {
        ytPlayerPalabra = null;
    }
    if (idVideoSugerida) {
        inicializarReproductorSugerida(idVideoSugerida);
    } else {
        ytPlayerSugerida = null;
    }
    scrollAlPrimerResultado(contenedorDestino);
}


// FIX_BUSQUEDA_FICHAS_20260922_V1
function normalizarRegistroPalabraParaFicha(p){
    if(!p || typeof p !== "object") return null;
    // Los datos pueden venir de JSON o de Google Sheets. Antes de construir
    // la ficha se fuerzan a texto los campos que usan .trim(), .split() o
    // helpers de URL, evitando que un valor vacío/null rompa el clic.
    return {
        ...p,
        palabra: String(p.palabra ?? "").trim(),
        categoria: String(p.categoria ?? "").trim(),
        definicion: String(p.definicion ?? ""),
        variantes: String(p.variantes ?? ""),
        ejemplo: String(p.ejemplo ?? ""),
        video: String(p.video ?? ""),
        senasugerida: String(p.senasugerida ?? ""),
        imagen: String(p.imagen ?? "")
    };
}

// --- FICHA DE VOCABULARIO PARA PALABRAS DE LA HOJA 2 ---
// Vocabulario sigue usando el mismo banco que el Quiz, pero su ficha puede
// mostrar definición, variantes e ilustración propias cuando esos campos
// existen. El Quiz conserva su miniatura del video de YouTube.
// No toca favoritos ni historial (viven ligados a App.datos), pero SÍ
// actualiza la URL (?p=...) para que restaurarPalabraDesdeUrl() pueda
// recuperar este mismo resultado si el usuario refresca la página.
function mostrarPalabraSimplificada(p, opciones = {}){
    p = normalizarRegistroPalabraParaFicha(p);
    if(!p || !p.palabra) return;
    p = marcarFuenteVocabulario(p);
    registrarProgresoPalabra(p);
    // opciones.enCategorias === true -> viene de "Temas orden" (categorías):
    // se pinta en #resultadoCategorias con el botón "Atrás" arriba del
    // video, y no se tocan el buscador principal ni las tarjetas de
    // categoría (ver mostrarPalabra() para la misma lógica en detalle).
    const enCategorias = !!opciones.enCategorias;
    cerrarPantallaCompletaVideoPalabra();
    ocultarQuiz();
    ocultarAlfabetizacion();
    if(!enCategorias){
        buscar.value = p.palabra;
        buscar.blur();
        sugerencias.innerHTML = "";
        sugerencias.style.display = "none";
        // En Vocabulario, las tarjetas de categorías deben permanecer visibles
        // mientras se consulta una palabra. Solo se limpia el resultado anterior.
        ultimasPalabras.innerHTML = "";
        resultado.innerHTML = "";
    } else {
        resultado.innerHTML = "";
        if(ultimasPalabrasCategorias) ultimasPalabrasCategorias.innerHTML = "";
    }
    ocultarPanelesGuardados();
    document.getElementById("senalDelDia").style.display = "none";
    const referenciaPalabra = obtenerIdPalabra(p);
    const nuevaUrl = construirUrlPalabra(window.location.pathname, p);
    if(!opciones.noActualizarHistorial){
        registrarUrlEnHistorial(nuevaUrl, {
            tipo: "palabra",
            palabra: referenciaPalabra,
            fuente: "vocabulario",
            enCategorias: true
        });
    }
    actualizarSeoPalabra(p);

    const idVideo = extraerIdYouTube(p.video);
    const bloqueVideo = idVideo
        ? `<div id="reproductorPalabra"></div>`
        : `<div class="d-flex flex-column align-items-center justify-content-center h-100 bg-light text-muted text-center p-3">
                <span class="fs-1 mb-2">🤟</span>
                <span class="small fw-bold">Video próximamente</span>
           </div>`;
    const bloqueControlesVideo = idVideo
        ? `<div class="controles-video d-flex align-items-center justify-content-center gap-2 mt-2 flex-nowrap">
                <button type="button" class="btn btn-sm btn-outline-secondary" id="btnRetroceder10" disabled data-inicio-youtube title="Retroceder 1 segundo" aria-label="Retroceder 1 segundo">⏪ <span class="controles-video-texto">1s</span></button>
                <button type="button" class="btn btn-sm btn-primary" id="btnPlayPause" disabled data-inicio-youtube title="Reproducir o pausar" aria-label="Reproducir o pausar">▶️ <span class="controles-video-texto">Iniciar</span></button>
                <button type="button" class="btn btn-sm btn-outline-secondary" id="btnReiniciarPalabra" disabled data-inicio-youtube title="Reiniciar desde el principio" aria-label="Reiniciar desde el principio">↺ <span class="controles-video-texto">Más</span></button>
                <button type="button" class="btn btn-sm btn-outline-secondary" id="btnAvanzar10" disabled data-inicio-youtube title="Avanzar 3 segundos" aria-label="Avanzar 3 segundos"><span class="controles-video-texto">3s</span> ⏩</button>
                <div class="controles-video-velocidad">
                    <button type="button" class="btn btn-sm btn-outline-secondary" id="btnPalabraVelocidadLenta" title="Reducir velocidad" aria-label="Reducir velocidad">🐢</button>
                    <span class="small fw-bold text-muted" id="palabraVelocidadLabel">1x</span>
                    <button type="button" class="btn btn-sm btn-outline-secondary" id="btnPalabraVelocidadRapida" title="Aumentar velocidad" aria-label="Aumentar velocidad">🐇</button>
                </div>
                <button type="button" class="btn btn-sm btn-outline-secondary" id="btnPalabraFullscreen" title="Ver en pantalla completa" aria-label="Ver en pantalla completa">⛶</button>
           </div>`
        : "";

    // En esta ficha, una imagen genérica de categoría no debe confundirse con el significado de la palabra.
    const imagenesPalabra = String(p.imagen || "").split(",").map(normalizarUrlImagenSegura).filter(Boolean);
    const bloqueImagen = generarBloqueImagenApoyo(imagenesPalabra, p.palabra);
    const variantes = String(p.variantes || "").trim();
    const bloqueVariantes = variantes ? `<p class="vocab-ficha-variantes">(${escaparHtml(variantes)})</p>` : "";

    const bloqueDefinicionVocabulario =
        p.definicion && String(p.definicion).trim() !== ""
            ? `<p class="mb-3 p-3 rounded" style="background-color: #eef6ff; border-left: 4px solid #0d6efd; font-size: 1rem; line-height: 1.5; color: #1e293b;">${formatearDefinicion(p.definicion)}</p>`
            : "";

    const contenedorDestino = enCategorias ? resultadoCategorias : resultado;
    contenedorDestino.innerHTML = `
    ${enCategorias ? botonAtrasCategorias() : ""}
    <div class="card shadow-sm mb-4 animate-fade-in vocab-ficha" style="border-radius: 15px; border-color: #dceefc;">
        <div class="card-body vocab-ficha-cuerpo">
            <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
                <div>
                    <span class="badge bg-warning text-dark" style="font-size: 11px;">📚 Vocabulario</span>
                    ${p.categoria ? `<span class="badge bg-primary ms-1" style="font-size: 11px;">${escaparHtml(p.categoria.trim())}</span>` : ""}
                    ${p.nivel ? `<span class="badge bg-secondary ms-1" style="font-size: 11px;">${escaparHtml(p.nivel)}</span>` : ""}
                </div>
                <div class="d-flex gap-2 flex-wrap justify-content-end">${generarBotonCompartir()}</div>
            </div>
            <div class="vocab-ficha-encabezado">
                <h3 class="vocab-ficha-palabra">${escaparHtml(p.palabra)}</h3>
                ${bloqueVariantes}
            </div>
            <div class="vocab-ficha-medios">
                <div class="vocab-ficha-video">
                    <span class="text-muted d-block small fw-bold mb-2 uppercase tracking-wider">🤟 Video de la seña:</span>
                    <div class="reproductor-palabra-wrap shadow-sm rounded overflow-hidden border" id="reproductorPalabraWrap">
                        ${bloqueVideo}
                    </div>
                    ${bloqueControlesVideo}
                </div>
                <figure class="apoyo-panel apoyo-panel-vocabulario vocab-ficha-imagen">
                    <figcaption class="vocab-ficha-etiqueta">${escaparHtml(p.palabra)}</figcaption>
                    <div class="apoyo-panel-caja">
                        ${bloqueImagen}
                    </div>
                </figure>
            </div>
            ${idVideo ? invitacionCanalLSPedia() : ""}
        </div>
    </div>`;

    const btnCompartirVoc = document.getElementById("btnCompartir");
    if (btnCompartirVoc) btnCompartirVoc.addEventListener("click", () => compartirPalabra(p));
    if (!enCategorias) {
        mostrarSugerenciasRelacionadasVocabulario(p, ultimasPalabras);
    } else {
        mostrarSugerenciasRelacionadasVocabulario(p, ultimasPalabrasCategorias, { clickAbreEnCategorias: true });
    }
    if (idVideo) {
        inicializarReproductorPalabra(idVideo);
    } else {
        ytPlayerPalabra = null;
    }
    scrollAlPrimerResultado(contenedorDestino);
}

function invitacionCanalLSPedia() {
    const ingles = document.documentElement.lang.startsWith("en");
    return `<div class="d-flex flex-wrap align-items-center justify-content-center gap-2 mt-3 text-center">
        <span class="small">${ingles ? "Learn more signs with LSPedia" : "Aprende más señas con LSPedia"}</span>
        <a class="btn lsp-yt-canal rounded-pill px-3 py-2 fw-semibold" href="https://www.youtube.com/@LSPedia-sign" target="_blank" rel="noopener noreferrer">
            <svg width="24" height="18" viewBox="0 0 24 18" aria-hidden="true"><rect y="1" width="24" height="16" rx="5" fill="white"/><path d="M10 5.5v7L16 9z" fill="#be1425"/></svg>
            ${ingles ? "Subscribe on YouTube" : "Suscríbete en YouTube"}
        </a>
    </div>`;
}

// --- REPRODUCTOR DE VIDEO CONTROLABLE (YouTube IFrame API) ---
let ytPlayerPalabra = null;
let ytApiListo = false;
let ytVideoIdPendiente = null;
// Igual que ytVideoIdPendiente: recuerda si, cuando se cree el reproductor
// de la palabra pendiente, debe hacerlo en modo de repetición manual inicial
// (ver inicializarReproductorPalabra / crearReproductorPalabra más abajo).
let ytOpcionesReproductorPalabraPendiente = {};
// Declarada acá (y no junto al resto del reproductor "Seña sugerida" más
// abajo) a propósito: onYouTubeIframeAPIReady, justo debajo, ya la usa. Si
// la API de YouTube carga muy rápido, el aviso "temprano" (ver
// window.__ytApiListoTemprano un poco más abajo) puede llamar a esa función
// ANTES de que el script llegue a la línea original de esta declaración,
// lo que rompía todo el resto de la carga (incluyendo Categorías) con un
// "Cannot access 'ytVideoIdSugeridaPendiente' before initialization".
let ytVideoIdSugeridaPendiente = null;

// --- REPRODUCTOR DE VIDEO CONTROLABLE PARA "SOBRE NOSOTROS" ---
const ID_VIDEO_NOSOTROS = "4tQBIrxA5gQ";
let ytPlayerNosotros = null;
let ytVideoNosotrosPendiente = null;
let nosotrosVelocidadIndex = VELOCIDADES_PALABRA.indexOf(1);
let nosotrosPantallaCompletaActiva = false;

// Esta función la llama automáticamente el script de YouTube (iframe_api) cuando está lista.
function onYouTubeIframeAPIReady() {
    ytApiListo = true;
    if (ytVideoIdPendiente) {
        crearReproductorPalabra(ytVideoIdPendiente, ytOpcionesReproductorPalabraPendiente);
        ytVideoIdPendiente = null;
        ytOpcionesReproductorPalabraPendiente = {};
    }
    if (ytVideoIdSugeridaPendiente) {
        crearReproductorSugerida(ytVideoIdSugeridaPendiente);
        ytVideoIdSugeridaPendiente = null;
    }
    if (ytVideoNosotrosPendiente) {
        const videoPendiente = ytVideoNosotrosPendiente;
        ytVideoNosotrosPendiente = null;
        // Ver crearReproductorNosotrosCuandoVisible: se espera a que el
        // contenedor tenga tamaño real (no un número fijo de frames) antes
        // de crear el reproductor, ya que la API de YouTube (script de
        // terceros) suele quedar lista recién después de que la sección
        // "Sobre Nosotros" ya se hizo visible -algo típico justo tras un
        // refresco de la página con esa sección restaurada desde la URL-.
        crearReproductorNosotrosCuandoVisible(videoPendiente);
    }
}
// La API de YouTube ya no se descarga en el <head>. Conservamos el callback
// global que exige iframe_api y la solicitamos únicamente cuando una pantalla
// realmente necesita crear un reproductor.
window.onYouTubeIframeAPIReady = onYouTubeIframeAPIReady;
let ytApiCargaIniciada = false;

function asegurarApiYouTube() {
    if (ytApiListo) return;
    if (window.YT && typeof window.YT.Player === "function") {
        onYouTubeIframeAPIReady();
        return;
    }
    if (ytApiCargaIniciada) return;
    ytApiCargaIniciada = true;

    const existente = document.querySelector('script[src*="youtube.com/iframe_api"]');
    if (existente) return;

    const api = document.createElement("script");
    api.id = "lspediaYoutubeIframeApi";
    api.src = "https://www.youtube.com/iframe_api";
    api.async = true;
    api.onerror = () => {
        ytApiCargaIniciada = false;
        console.warn("No se pudo cargar la API de YouTube. Se reintentará al abrir otro video.");
    };
    document.head.appendChild(api);
}

// El video de "Sobre Nosotros" es fijo (no depende de datos del Sheet), así
// que se intenta crear una sola vez, la primera vez que se abre la sección
// (ver mostrarSeccionNosotros). Si la API de YouTube todavía no cargó, queda
// pendiente igual que el reproductor de palabra.
function iniciarReproductorNosotros() {
    if (ytPlayerNosotros) return; // ya está creado, no se recrea
    if (ytApiListo) {
        crearReproductorNosotrosCuandoVisible(ID_VIDEO_NOSOTROS);
    } else {
        ytVideoNosotrosPendiente = ID_VIDEO_NOSOTROS;
        asegurarApiYouTube();
    }
}

// El margen fijo de "2 frames" no siempre alcanzaba: si justo en ese
// momento el navegador todavía estaba ocupado con otro trabajo pesado
// (típico recién refrescada la página, con muchas cosas cargando a la
// vez), el contenedor podía seguir midiendo 0 y el reproductor de
// YouTube se creaba con tamaño 0, quedando en negro. Acá, en vez de
// asumir que 2 frames alcanzan, se comprueba el tamaño real del
// contenedor cuadro a cuadro y solo se crea el reproductor cuando ya
// mide algo (o, como límite de seguridad, tras ~1 segundo igual se
// crea, para no quedarse esperando para siempre si algo impide que el
// contenedor llegue a tener tamaño).
function crearReproductorNosotrosCuandoVisible(videoId, intentosRestantes) {
    // Este proceso puede quedar esperando varios frames mientras la sección
    // aparece. Si durante esa espera la persona navega a otra sección, se
    // cancela aquí para impedir que el reproductor nazca oculto con autoplay.
    const seccion = document.getElementById("seccionNosotros");
    if (!seccion || seccion.classList.contains("d-none")) {
        ytVideoNosotrosPendiente = null;
        return;
    }

    if (typeof intentosRestantes !== "number") intentosRestantes = 60; // tope de seguridad: ~1s a 60fps
    const contenedor = document.getElementById("reproductorNosotros");
    const rect = contenedor ? contenedor.getBoundingClientRect() : null;
    const yaTieneTamano = rect && rect.width > 0 && rect.height > 0;
    if (yaTieneTamano || intentosRestantes <= 0) {
        crearReproductorNosotros(videoId);
        return;
    }
    requestAnimationFrame(() => crearReproductorNosotrosCuandoVisible(videoId, intentosRestantes - 1));
}

function crearReproductorNosotros(videoId) {
    const contenedor = document.getElementById("reproductorNosotros");
    if (!contenedor) return;
    ytPlayerNosotros = new YT.Player("reproductorNosotros", {
        videoId: videoId,
        playerVars: { rel: 0, modestbranding: 1, controls: 1, disablekb: 1, fs: 0, iv_load_policy: 3, autoplay: 1 },
        events: {
            onReady: configurarControlesVideoNosotros,
            onStateChange: actualizarBotonPlayPauseNosotros
        }
    });
}

// Al tocar el título o cualquier párrafo de un bloque del texto de
// "Sobre Nosotros" (ver [data-tiempo-nosotros] en el HTML), el video
// salta directo a la parte donde se explica ese tema, igual que el
// comportamiento de la Watchtower Online (wol.jw.org): el video queda
// fijo arriba (ver .nosotros-video-wrap.nosotros-fijo en el CSS) y el
// texto se desplaza debajo, así siempre se ve mientras se lee. Si el
// reproductor todavía no existe (la sección no se abrió antes), se crea
// primero y se guarda el segundo pedido para saltarlo apenas esté listo.
let nosotrosSegundoPendiente = null;
function saltarVideoNosotros(segundos) {
    const wrap = document.getElementById("nosotrosVideoWrap");
    if (wrap) wrap.scrollIntoView({ behavior: "smooth", block: "start" });
    if (!ytPlayerNosotros || typeof ytPlayerNosotros.seekTo !== "function") {
        nosotrosSegundoPendiente = segundos;
        iniciarReproductorNosotros();
        return;
    }
    ytPlayerNosotros.seekTo(segundos, true);
    ytPlayerNosotros.playVideo();
}
window.saltarVideoNosotros = saltarVideoNosotros;

// El video de "Sobre Nosotros" es position:fixed (ver .nosotros-fijo en
// el CSS), así que no ocupa espacio real en el flujo del documento. El
// texto que sigue (#nosotrosTextoBajoVideo) necesita un padding-top
// exactamente del alto del video+leyenda+controles para que, al entrar
// a la sección, arranque justo debajo de él en vez de escondido detrás
// desde el principio. Se mide el alto real (no un número fijo) porque
// cambia según el ancho de pantalla (el video es 16:9 dentro de un
// contenedor de ancho variable) y según si el texto de los botones se
// oculta en celulares chicos (ver los estilos de .controles-video).
function ajustarEspacioVideoNosotros(compensarScroll) {
    const video = document.getElementById("nosotrosVideoWrap");
    const texto = document.getElementById("nosotrosTextoBajoVideo");
    if (!video || !texto) return;
    // Posición por defecto: justo debajo de la barra superior, sea cual sea su alto.
    const barraSuperior = document.querySelector("nav.navbar");
    if (barraSuperior) {
        const posicionBarra = getComputedStyle(barraSuperior).position;
        if (posicionBarra === "fixed" || posicionBarra === "sticky") {
            const extra = window.innerWidth >= 1200 ? 12 : 4;
            video.style.setProperty("--nosotros-top", (Math.round(barraSuperior.getBoundingClientRect().bottom) + extra) + "px");
        }
    }
    const rectVideo = video.getBoundingClientRect();
    const alturaVideo = rectVideo.height;
    if (alturaVideo > 0) {
        // Si la persona ya movió el video hacia abajo, no tiene sentido seguir reservándole
        // espacio arriba del texto: el hueco en blanco solo estorbaría la lectura.
        let reservar = true;
        const anchoLayout = document.documentElement.classList.contains("nosotros-layout-ancho");
        if (!anchoLayout && nosotrosPosicionGuardada && getComputedStyle(video).position === "fixed" && !video.classList.contains("nosotros-pantalla-completa")) {
            const base = barraSuperior ? Math.round(barraSuperior.getBoundingClientRect().bottom) : 0;
            reservar = rectVideo.top < base + 60;
        }
        const antes = parseFloat(texto.style.paddingTop) || 0;
        const despues = reservar ? alturaVideo + 24 : 16;
        texto.style.paddingTop = despues + "px";
        // Si ya se estaba leyendo más abajo, se compensa el scroll para que el texto no salte.
        if (compensarScroll && antes && antes !== despues && window.scrollY > 0) {
            window.scrollBy({ top: despues - antes, left: 0, behavior: "instant" });
        }
    }
}
window.addEventListener("resize", () => {
    const seccion = document.getElementById("seccionNosotros");
    if (seccion && !seccion.classList.contains("d-none")) {
        ajustarEspacioVideoNosotros();
    }
});

// Un solo listener delegado (en vez de uno por título/párrafo) alcanza
// para los 4 bloques del texto de "Sobre Nosotros": cualquier clic
// dentro de un elemento [data-tiempo-nosotros] (o alguno de sus hijos,
// como los <li> de la lista) hace saltar el video a ese segundo.
document.addEventListener("click", (e) => {
    const elClicable = e.target.closest("[data-tiempo-nosotros]");
    if (!elClicable) return;
    const segundos = parseInt(elClicable.getAttribute("data-tiempo-nosotros"), 10);
    if (!isNaN(segundos)) saltarVideoNosotros(segundos);
});
document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const elClicable = e.target.closest("[data-tiempo-nosotros]");
    if (!elClicable) return;
    e.preventDefault();
    const segundos = parseInt(elClicable.getAttribute("data-tiempo-nosotros"), 10);
    if (!isNaN(segundos)) saltarVideoNosotros(segundos);
});

function configurarControlesVideoNosotros() {
    const btnRetroceder = document.getElementById("btnRetroceder10Nosotros");
    const btnAvanzar = document.getElementById("btnAvanzar10Nosotros");
    const btnPlayPause = document.getElementById("btnPlayPauseNosotros");
    const btnReiniciar = document.getElementById("btnReiniciarNosotros");
    const btnVelocidadLenta = document.getElementById("btnNosotrosVelocidadLenta");
    const btnVelocidadRapida = document.getElementById("btnNosotrosVelocidadRapida");
    const btnPantallaCompleta = document.getElementById("btnNosotrosPantallaCompleta");
    if (!btnRetroceder || !btnAvanzar || !btnPlayPause || !btnReiniciar || !btnVelocidadLenta || !btnVelocidadRapida || !ytPlayerNosotros) return;

    // Salvaguarda extra contra el video en negro: si aun con los 2 frames
    // de margen (ver mostrarSeccionNosotros y onYouTubeIframeAPIReady) el
    // reproductor se creó cuando el contenedor todavía no tenía su tamaño
    // real, acá -ya en el evento onReady del propio reproductor- se le
    // fuerza un resize con las dimensiones reales ya calculadas del
    // contenedor, en vez de quedar congelado con el tamaño 0 con el que
    // se haya creado.
    const contenedorVideoNosotros = document.getElementById("nosotrosVideoRatio");
    if (contenedorVideoNosotros && typeof ytPlayerNosotros.setSize === "function") {
        const rectVideoNosotros = contenedorVideoNosotros.getBoundingClientRect();
        if (rectVideoNosotros.width > 0 && rectVideoNosotros.height > 0) {
            ytPlayerNosotros.setSize(rectVideoNosotros.width, rectVideoNosotros.height);
        }
    }

    // Si se tocó un título/párrafo del texto ANTES de que el reproductor
    // terminara de crearse (ver saltarVideoNosotros), el salto quedó
    // pendiente acá: se aplica apenas el reproductor ya está listo.
    if (nosotrosSegundoPendiente !== null) {
        const segundoPendiente = nosotrosSegundoPendiente;
        nosotrosSegundoPendiente = null;
        ytPlayerNosotros.seekTo(segundoPendiente, true);
        ytPlayerNosotros.playVideo();
    }
    ajustarEspacioVideoNosotros();

    btnRetroceder.addEventListener("click", () => {
        const tiempoActual = ytPlayerNosotros.getCurrentTime();
        ytPlayerNosotros.seekTo(Math.max(0, tiempoActual - 3), true);
    });

    btnAvanzar.addEventListener("click", () => {
        const tiempoActual = ytPlayerNosotros.getCurrentTime();
        const duracion = ytPlayerNosotros.getDuration();
        ytPlayerNosotros.seekTo(Math.min(duracion, tiempoActual + 5), true);
    });

    btnPlayPause.addEventListener("click", () => {
        const estado = ytPlayerNosotros.getPlayerState();
        if (estado === YT.PlayerState.PLAYING) {
            ytPlayerNosotros.pauseVideo();
        } else {
            ytPlayerNosotros.playVideo();
        }
    });

    btnReiniciar.addEventListener("click", () => {
        ytPlayerNosotros.seekTo(0, true);
        ytPlayerNosotros.playVideo();
    });

    nosotrosVelocidadIndex = VELOCIDADES_PALABRA.indexOf(1);    ytPlayerNosotros.setPlaybackRate(1);
    actualizarLabelVelocidadNosotros();

    btnVelocidadLenta.addEventListener("click", () => cambiarVelocidadNosotros(-1));
    btnVelocidadRapida.addEventListener("click", () => cambiarVelocidadNosotros(1));

    if (btnPantallaCompleta) {
        btnPantallaCompleta.addEventListener("click", toggleNosotrosPantallaCompleta);
    }
}

function cambiarVelocidadNosotros(delta) {
    if (!ytPlayerNosotros) return;
    const max = VELOCIDADES_PALABRA.length - 1;
    nosotrosVelocidadIndex = Math.min(max, Math.max(0, nosotrosVelocidadIndex + delta));
    ytPlayerNosotros.setPlaybackRate(VELOCIDADES_PALABRA[nosotrosVelocidadIndex]);
    actualizarLabelVelocidadNosotros();
}

function actualizarLabelVelocidadNosotros() {
    const label = document.getElementById("nosotrosVelocidadLabel");
    if (label) label.textContent = VELOCIDADES_PALABRA[nosotrosVelocidadIndex] + "x";
}

function actualizarBotonPlayPauseNosotros(evento) {
    const btnPlayPause = document.getElementById("btnPlayPauseNosotros");
    if (!btnPlayPause) return;
    const reproduciendo = evento.data === YT.PlayerState.PLAYING;
    btnPlayPause.innerHTML = reproduciendo
        ? '⏸ <span class="controles-video-texto">Pausar</span>'
        : '<span class="nosotros-icono-iniciar">▶</span> <span class="controles-video-texto">Iniciar</span>';
    alternarTapaPausaYoutube("nosotrosVideoRatio", evento);

    // Seguimiento del bloque de texto activo (ver
    // actualizarBloqueActivoNosotros más abajo): solo tiene sentido
    // recalcularlo a intervalos mientras el video está reproduciéndose;
    // en pausa/terminado se detiene el intervalo para no gastar recursos
    // de más, pero se deja el último resaltado tal como quedó.
    if (reproduciendo) {
        actualizarBloqueActivoNosotros();
        iniciarSeguimientoNosotros();
    } else {
        detenerSeguimientoNosotros();
    }
}

// Recorre los mismos elementos [data-tiempo-nosotros] que ya se usan
// para saltar el video (título + bloque de párrafos de cada tema, ver
// el HTML) y les agrega/quita la clase "nosotros-bloque-activo" (ver
// CSS) según cuál de esos tiempos es el más reciente que ya pasó
// respecto al segundo actual del video. Además, cuando el tema activo
// CAMBIA (no en cada revisión, solo al pasar de un tema a otro), hace
// scroll automático hasta el nuevo título para que la persona no tenga
// que desplazarse a mano: el texto "sigue" solo al video, resaltado en
// celeste, como un subtítulo que se va moviendo con el tiempo.
let nosotrosSeguimientoInterval = null;
let nosotrosTiempoActivoActual = -1;
function actualizarBloqueActivoNosotros() {
    if (!ytPlayerNosotros || typeof ytPlayerNosotros.getCurrentTime !== "function") return;
    const tiempoActual = ytPlayerNosotros.getCurrentTime();
    const elementos = document.querySelectorAll("[data-tiempo-nosotros]");
    let tiempoActivo = -1;
    elementos.forEach((el) => {
        const t = parseInt(el.getAttribute("data-tiempo-nosotros"), 10);
        if (!isNaN(t) && t <= tiempoActual && t > tiempoActivo) tiempoActivo = t;
    });
    // Si el tema activo es el mismo de la última revisión, no hay nada
    // que actualizar (evita repintar clases y, sobre todo, evita
    // relanzar el scroll automático en cada intervalo mientras la
    // persona sigue leyendo el mismo bloque).
    if (tiempoActivo === nosotrosTiempoActivoActual) return;
    nosotrosTiempoActivoActual = tiempoActivo;

    elementos.forEach((el) => {
        const t = parseInt(el.getAttribute("data-tiempo-nosotros"), 10);
        el.classList.toggle("nosotros-bloque-activo", t === tiempoActivo);
    });

    // El título es el primer elemento con ese tiempo (el bloque de
    // párrafos comparte el mismo data-tiempo-nosotros). "center" lo dejamos
    // porque el video queda fijo (position:fixed) tapando la parte
    // superior de la pantalla: con "start" el título podría quedar
    // escondido justo detrás de él.
    const tituloActivo = document.querySelector(
        `.nosotros-titulo-clicable[data-tiempo-nosotros="${tiempoActivo}"]`
    );
    if (tituloActivo) {
        tituloActivo.scrollIntoView({ behavior: "smooth", block: "center" });
    }
}

// Se revisa cada 400ms (no hace falta más frecuencia para texto que no
// cambia palabra por palabra) mientras el video está en reproducción.
function iniciarSeguimientoNosotros() {
    detenerSeguimientoNosotros();
    nosotrosSeguimientoInterval = setInterval(actualizarBloqueActivoNosotros, 400);
}
function detenerSeguimientoNosotros() {
    if (nosotrosSeguimientoInterval) {
        clearInterval(nosotrosSeguimientoInterval);
        nosotrosSeguimientoInterval = null;
    }
}

// Ver comentario en estilos.css (junto a .yt-pausado): agrega/quita la
// clase que muestra los dos parches negros que tapan la barra "Compartir /
// Ver más tarde" y el logo de YouTube que aparecen solos al pausar,
// aunque el reproductor tenga controls:0.
function alternarTapaPausaYoutube(wrapId, evento) {
    const wrap = document.getElementById(wrapId);
    if (!wrap) return;
    const enPausaOTerminado = evento.data === YT.PlayerState.PAUSED || evento.data === YT.PlayerState.ENDED;
    wrap.classList.toggle("yt-pausado", enPausaOTerminado);
}

// Ventana flotante y arrastrable del video de "Sobre Nosotros": el usuario
// mantiene presionada la barrita superior (#nosotrosArrastre, ver HTML) y
// la mueve a cualquier parte de la pantalla. Se usan Pointer Events porque
// funcionan igual con mouse, lápiz o dedo, sin necesitar código aparte
// para touch. La posición queda guardada en nosotrosPosicionGuardada para
// poder restaurarla al salir de pantalla completa (ver
// toggleNosotrosPantallaCompleta), que mientras tanto la desactiva porque
// ahí el video ocupa toda la pantalla y no tiene sentido arrastrarlo.
let nosotrosArrastrando = false;
let nosotrosArrastreOffsetX = 0;
let nosotrosArrastreOffsetY = 0;
let nosotrosPosicionGuardada = null;

function configurarArrastreNosotros() {
    const wrap = document.getElementById("nosotrosVideoWrap");
    const manija = document.getElementById("nosotrosArrastre");
    const barraControles = wrap ? wrap.querySelector(".controles-video") : null;
    if (!wrap || !manija) return;

    // Límites del arrastre: la ventana puede bajar hasta dejar a la vista solo su barra
    // superior (así se puede ver mejor el texto y siempre se puede volver a subir), y
    // moverse a los lados dejando al menos una parte visible. Hacia arriba no pasa de
    // la barra de navegación.
    function limitesArrastre() {
        const visibleLado = 96;
        const visibleAbajo = 44;
        const navbar = document.querySelector("nav.navbar");
        let minY = 4;
        if (navbar) {
            const posicion = getComputedStyle(navbar).position;
            if (posicion === "fixed" || posicion === "sticky") minY = Math.round(navbar.getBoundingClientRect().bottom) + 4;
        }
        // En el celular, la barra inferior de navegación queda por delante: el video no debe bajar de ahí.
        let tope = window.innerHeight;
        const barraInferior = document.getElementById("mobileBottomNav");
        if (barraInferior && getComputedStyle(barraInferior).display !== "none") {
            const rb = barraInferior.getBoundingClientRect();
            if (rb.height > 0 && rb.top > 0) tope = Math.min(tope, Math.round(rb.top));
        }
        return {
            minX: -(wrap.offsetWidth - visibleLado),
            maxX: window.innerWidth - visibleLado,
            minY: minY,
            maxY: Math.max(minY, tope - visibleAbajo)
        };
    }

    function moverA(x, y) {
        const lim = limitesArrastre();
        const nuevoX = Math.max(lim.minX, Math.min(x, lim.maxX));
        const nuevoY = Math.max(lim.minY, Math.min(y, lim.maxY));
        // En el layout ancho de escritorio el video arranca con
        // "position: sticky" (ver CSS de "nosotros-layout-ancho"). Al
        // arrastrarlo se pasa a "fixed" en línea (pesa más que el CSS)
        // para que se pueda mover libremente por toda la pantalla, igual
        // que en pantalla angosta / ventana a la mitad.
        wrap.style.position = "fixed";
        wrap.style.left = nuevoX + "px";
        wrap.style.top = nuevoY + "px";
        wrap.style.transform = "none";
        nosotrosPosicionGuardada = { left: nuevoX, top: nuevoY };
    }

    function empezarArrastre(e, elemento) {
        if (wrap.classList.contains("nosotros-pantalla-completa")) return;
        const rect = wrap.getBoundingClientRect();
        nosotrosArrastreOffsetX = e.clientX - rect.left;
        nosotrosArrastreOffsetY = e.clientY - rect.top;
        nosotrosArrastrando = true;
        wrap.classList.add("nosotros-arrastrando");
        elemento.setPointerCapture(e.pointerId);
        e.preventDefault();
    }

    function soltar(e, elemento) {
        if (!nosotrosArrastrando) return;
        nosotrosArrastrando = false;
        wrap.classList.remove("nosotros-arrastrando");
        try { elemento.releasePointerCapture(e.pointerId); } catch (err) { /* ya liberado */ }
        ajustarEspacioVideoNosotros(true);
    }

    // Mango dedicado (la barrita "⠿ ⠿ ⠿"): arrastra desde cualquier punto.
    manija.addEventListener("pointerdown", (e) => {
        if (e.target.closest && e.target.closest(".nosotros-mini-btn")) return;
        empezarArrastre(e, manija);
    });
    manija.addEventListener("pointermove", (e) => {
        if (nosotrosArrastrando) moverA(e.clientX - nosotrosArrastreOffsetX, e.clientY - nosotrosArrastreOffsetY);
    });
    manija.addEventListener("pointerup", (e) => soltar(e, manija));
    manija.addEventListener("pointercancel", (e) => soltar(e, manija));

    // Barra de controles: también arrastra desde cualquier parte de ella,
    // EXCEPTO si el toque cae justo sobre un botón (o la píldora de
    // velocidad), para no interferir con sus clics normales. closest()
    // sube desde el punto exacto tocado, así que un toque en el "aire"
    // entre botones (o en su padding) sigue iniciando el arrastre.
    if (barraControles) {
        barraControles.addEventListener("pointerdown", (e) => {
            if (e.target.closest("button, .controles-video-velocidad")) return;
            empezarArrastre(e, barraControles);
        });
        barraControles.addEventListener("pointermove", (e) => {
            if (nosotrosArrastrando) moverA(e.clientX - nosotrosArrastreOffsetX, e.clientY - nosotrosArrastreOffsetY);
        });
        barraControles.addEventListener("pointerup", (e) => soltar(e, barraControles));
        barraControles.addEventListener("pointercancel", (e) => soltar(e, barraControles));
    }

    // Botón «–» de la barra: reduce la ventana (deja lo esencial) o la vuelve a ampliar.
    const btnMini = document.getElementById("btnNosotrosMini");
    function aplicarModoReducido(reducido) {
        wrap.classList.toggle("nosotros-mini", reducido);
        if (btnMini) {
            btnMini.textContent = reducido ? "▢" : "–";
            btnMini.title = reducido ? "Ampliar el video" : "Reducir el video";
            btnMini.setAttribute("aria-label", btnMini.title);
            btnMini.setAttribute("aria-pressed", reducido ? "true" : "false");
        }
        try { sessionStorage.setItem("lspedia_nosotros_mini", reducido ? "1" : "0"); } catch (_e) {}
        if (nosotrosPosicionGuardada) moverA(nosotrosPosicionGuardada.left, nosotrosPosicionGuardada.top);
        setTimeout(ajustarEspacioVideoNosotros, 60);
    }
    if (btnMini) {
        btnMini.addEventListener("click", (e) => {
            e.stopPropagation();
            aplicarModoReducido(!wrap.classList.contains("nosotros-mini"));
        });
    }
    let reducidoGuardado = false;
    try { reducidoGuardado = sessionStorage.getItem("lspedia_nosotros_mini") === "1"; } catch (_e) {}
    if (reducidoGuardado) aplicarModoReducido(true);

    // Si la ventana del navegador cambia de tamaño (o gira el celular) y
    // la posición guardada queda fuera del área visible, se reubica
    // dentro de los límites en vez de dejarla cortada fuera de pantalla.
    window.addEventListener("resize", () => {
        if (nosotrosPosicionGuardada && !wrap.classList.contains("nosotros-pantalla-completa")) {
            moverA(nosotrosPosicionGuardada.left, nosotrosPosicionGuardada.top);
        }
    });
}
document.addEventListener("DOMContentLoaded", configurarArrastreNosotros);

// Vista "pantalla completa" del video de Sobre Nosotros: es un overlay
// dentro de la misma ventana (no usa requestFullscreen), así la barra de
// direcciones del navegador se mantiene visible. Se cierra con el mismo
// botón, con la tecla Escape, o al salir de la sección "Sobre Nosotros".
function toggleNosotrosPantallaCompleta(forzarCerrar) {
    const wrap = document.getElementById("nosotrosVideoWrap");
    const btn = document.getElementById("btnNosotrosPantallaCompleta");
    if (!wrap) return;

    const cerrar = forzarCerrar === true || nosotrosPantallaCompletaActiva;
    nosotrosPantallaCompletaActiva = !cerrar;

    wrap.classList.toggle("nosotros-pantalla-completa", nosotrosPantallaCompletaActiva);
    document.body.classList.toggle("nosotros-pantalla-completa-activa", nosotrosPantallaCompletaActiva);

    // La ventana flotante (ver configurarArrastreNosotros) usa left/top/
    // transform en línea. En pantalla completa eso debe desaparecer para
    // que el overlay ocupe toda la pantalla; al salir, se restaura donde
    // el usuario la había dejado (si nunca la arrastró, vuelve sola a su
    // posición centrada de siempre).
    if (nosotrosPantallaCompletaActiva) {
        wrap.style.left = "";
        wrap.style.top = "";
        wrap.style.transform = "";
    } else if (nosotrosPosicionGuardada) {
        wrap.style.position = "fixed";
        wrap.style.left = nosotrosPosicionGuardada.left + "px";
        wrap.style.top = nosotrosPosicionGuardada.top + "px";
        wrap.style.transform = "none";
    }

    if (btn) {
        btn.innerHTML = nosotrosPantallaCompletaActiva ? "✕ Salir" : "⛶";
        btn.title = nosotrosPantallaCompletaActiva ? "Salir de pantalla completa" : "Ver en pantalla completa";
        btn.setAttribute("aria-label", btn.title);
    }

    if (nosotrosPantallaCompletaActiva) {
        document.addEventListener("keydown", salirNosotrosPantallaCompletaConEscape);
    } else {
        document.removeEventListener("keydown", salirNosotrosPantallaCompletaConEscape);
    }
    // El tamaño del video cambia al entrar/salir de pantalla completa,
    // así que el espacio reservado arriba del texto (ver
    // ajustarEspacioVideoNosotros) debe recalcularse en ambos casos.
    setTimeout(ajustarEspacioVideoNosotros, 60);
}

function salirNosotrosPantallaCompletaConEscape(evento) {
    if (evento.key === "Escape") {
        toggleNosotrosPantallaCompleta(true);
    }
}

// Vista "pantalla completa" reutilizable para los videos del diccionario
// (video principal "Significado" y "Seña sugerida"): mismo patrón que
// toggleNosotrosPantallaCompleta (overlay dentro de la misma ventana, sin
// requestFullscreen, así la barra de direcciones se mantiene visible).
// Se cierra con el mismo botón, con Escape, o automáticamente al mostrar
// otra palabra (ver cerrarPantallaCompletaVideoPalabra()).
let wrapIdPantallaCompletaActiva = null;
let wrapIdBtnPantallaCompletaActiva = null;
let estadoPantallaCompletaVideoPalabra = null;
let cerrandoPantallaCompletaVideoPalabra = false;

function restaurarControlesPantallaCompletaVideoPalabra(){
    const estado = estadoPantallaCompletaVideoPalabra;
    if(!estado) return;

    const { wrap, controles, marcadorControles, btn } = estado;

    if(wrap){
        wrap.classList.remove("video-palabra-pantalla-completa");
        wrap.classList.remove("video-palabra-pantalla-completa-fallback");
    }

    if(controles){
        controles.classList.remove("video-palabra-controles-pantalla-completa");
        if(marcadorControles && marcadorControles.parentNode){
            marcadorControles.parentNode.insertBefore(controles, marcadorControles);
            marcadorControles.remove();
        }
    }

    document.body.classList.remove("video-palabra-pantalla-completa-activa");

    if(btn){
        btn.textContent = "⛶";
        btn.setAttribute("aria-label", "Ver en pantalla completa");
        btn.setAttribute("title", "Ver en pantalla completa");
    }

    wrapIdPantallaCompletaActiva = null;
    wrapIdBtnPantallaCompletaActiva = null;
    estadoPantallaCompletaVideoPalabra = null;
}

async function toggleVideoPalabraPantallaCompleta(wrapId, btnId, forzarCerrar) {
    const wrap = document.getElementById(wrapId);
    const btn = document.getElementById(btnId);
    if (!wrap) return;

    const cerrar = forzarCerrar === true || wrapIdPantallaCompletaActiva === wrapId;

    if(cerrar){
        if(cerrandoPantallaCompletaVideoPalabra) return;
        cerrandoPantallaCompletaVideoPalabra = true;
        try {
            if(document.fullscreenElement && document.exitFullscreen){
                await document.exitFullscreen().catch(() => {});
            }
        } finally {
            restaurarControlesPantallaCompletaVideoPalabra();
            cerrandoPantallaCompletaVideoPalabra = false;
        }
        return;
    }

    if(wrapIdPantallaCompletaActiva){
        await toggleVideoPalabraPantallaCompleta(
            wrapIdPantallaCompletaActiva,
            wrapIdBtnPantallaCompletaActiva,
            true
        );
    }

    const hermano = wrap.nextElementSibling;
    const controles = hermano && hermano.classList.contains("controles-video")
        ? hermano
        : null;
    let marcadorControles = null;

    if(controles && controles.parentNode){
        marcadorControles = document.createComment("lspedia-controles-video-origen");
        controles.parentNode.insertBefore(marcadorControles, controles);
        wrap.appendChild(controles);
        controles.classList.add("video-palabra-controles-pantalla-completa");
    }

    wrap.classList.add("video-palabra-pantalla-completa");
    document.body.classList.add("video-palabra-pantalla-completa-activa");
    wrapIdPantallaCompletaActiva = wrapId;
    wrapIdBtnPantallaCompletaActiva = btnId;
    estadoPantallaCompletaVideoPalabra = { wrap, controles, marcadorControles, btn };

    if(btn){
        btn.textContent = "✕";
        btn.setAttribute("aria-label", "Salir de pantalla completa");
        btn.setAttribute("title", "Salir de pantalla completa");
    }

    try {
        if(wrap.requestFullscreen){
            await wrap.requestFullscreen({ navigationUI: "hide" });
        } else {
            wrap.classList.add("video-palabra-pantalla-completa-fallback");
        }
    } catch(error){
        console.warn("No se pudo activar fullscreen nativo; usando respaldo visual.", error);
        wrap.classList.add("video-palabra-pantalla-completa-fallback");
    }
}

document.addEventListener("fullscreenchange", () => {
    if(
        wrapIdPantallaCompletaActiva &&
        !document.fullscreenElement &&
        !cerrandoPantallaCompletaVideoPalabra
    ){
        restaurarControlesPantallaCompletaVideoPalabra();
    }
});

function salirVideoPalabraPantallaCompletaConEscape(evento) {
    if (evento.key === "Escape" && wrapIdPantallaCompletaActiva) {
        toggleVideoPalabraPantallaCompleta(wrapIdPantallaCompletaActiva, wrapIdBtnPantallaCompletaActiva, true);
    }
}

// Se llama al mostrar cualquier palabra nueva (o su versión simplificada),
// para no dejar un video "pegado" en pantalla completa al navegar a otra ficha.
function cerrarPantallaCompletaVideoPalabra() {
    if (wrapIdPantallaCompletaActiva) {
        toggleVideoPalabraPantallaCompleta(wrapIdPantallaCompletaActiva, wrapIdBtnPantallaCompletaActiva, true);
    }
}

function inicializarReproductorPalabra(videoId, opciones = {}) {
    ajustarAspectoReproductorPalabra(videoId);
    if (ytApiListo) {
        crearReproductorPalabra(videoId, opciones);
    } else {
        // La API todavía no cargó: guardamos el video (y estas opciones) y
        // se crea en cuanto esté lista.
        ytVideoIdPendiente = videoId;
        ytOpcionesReproductorPalabraPendiente = opciones;
        asegurarApiYouTube();
    }
}

// Consulta el oEmbed público de YouTube para conocer el ancho/alto reales
// del video (muchos videos de señas son verticales) y ajusta la ventana
// del reproductor a su tamaño real, sin bandas negras ni recortes, en vez
// de forzar siempre un recuadro 16:9 fijo. Mismo patrón que se usa en el
// reproductor del Quiz (js/quiz.js).
function ajustarAspectoReproductorPalabra(videoId) {
    const media = window.LSPediaMedia;
    if (media && typeof media.ajustarAspecto === "function") {
        media.ajustarAspecto("reproductorPalabraWrap", videoId);
        return;
    }
    const wrap = document.getElementById("reproductorPalabraWrap");
    if (wrap) wrap.style.aspectRatio = "16 / 9";
}

function crearReproductorPalabra(videoId, opciones = {}) {
    const contenedor = document.getElementById("reproductorPalabra");
    if (!contenedor) return;
    if (ytPlayerPalabra && typeof ytPlayerPalabra.destroy === "function") {
        ytPlayerPalabra.destroy();
    }
    // El primer toque corresponde al reproductor nativo, también en Vocabulario.
    const playerVars = { rel: 0, controls: 1, autoplay: 0, playsinline: 1, fs: 0, iv_load_policy: 3 };
    Object.assign(playerVars, { loop: 1, playlist: videoId });
    ytPlayerPalabra = new YT.Player("reproductorPalabra", {
        videoId: videoId,
        playerVars: playerVars,
        events: {
            onReady: configurarControlesVideo,
            onStateChange: actualizarBotonPlayPause
        }
    });
}

function configurarControlesVideo() {
    const btnRetroceder = document.getElementById("btnRetroceder10");
    const btnAvanzar = document.getElementById("btnAvanzar10");
    const btnPlayPause = document.getElementById("btnPlayPause");
    const btnReiniciar = document.getElementById("btnReiniciarPalabra");
    const btnVelocidadLenta = document.getElementById("btnPalabraVelocidadLenta");
    const btnVelocidadRapida = document.getElementById("btnPalabraVelocidadRapida");
    const btnPantallaCompleta = document.getElementById("btnPalabraFullscreen");
    if (!btnRetroceder || !btnAvanzar || !btnPlayPause || !btnReiniciar || !btnVelocidadLenta || !btnVelocidadRapida || !ytPlayerPalabra) return;

    // Esta función corre cada vez que un reproductor avisa "listo" (onReady). Si la
    // ficha se dibuja dos veces seguidas (por ejemplo, al abrir un enlace compartido),
    // llegan dos avisos sobre los MISMOS botones y cada clic quedaba enganchado dos
    // veces: pausar/iniciar se anulaba solo, ⏪/⏩ saltaban el doble y el botón de
    // pantalla completa abría y cerraba a la vez (el video quedaba a pantalla completa
    // sin su barra de controles). Los botones ya enganchados se marcan para hacerlo
    // una sola vez; una ficha nueva trae botones nuevos y se engancha por su cuenta.
    if (btnPlayPause.dataset.lspClicsListos !== "1") {
        btnPlayPause.dataset.lspClicsListos = "1";

        if (btnPantallaCompleta) {
            btnPantallaCompleta.addEventListener("click", () => toggleVideoPalabraPantallaCompleta("reproductorPalabraWrap", "btnPalabraFullscreen"));
        }

        btnRetroceder.addEventListener("click", () => {
            const tiempoActual = ytPlayerPalabra.getCurrentTime();
            ytPlayerPalabra.seekTo(Math.max(0, tiempoActual - 1), true);
        });

        btnAvanzar.addEventListener("click", () => {
            const tiempoActual = ytPlayerPalabra.getCurrentTime();
            const duracion = ytPlayerPalabra.getDuration();
            ytPlayerPalabra.seekTo(Math.min(duracion, tiempoActual + 3), true);
        });

        btnPlayPause.addEventListener("click", () => {
            const estado = ytPlayerPalabra.getPlayerState();
            if (estado === YT.PlayerState.PLAYING) {
                ytPlayerPalabra.pauseVideo();
            } else {
                ytPlayerPalabra.playVideo();
            }
        });

        btnReiniciar.addEventListener("click", () => {
            ytPlayerPalabra.seekTo(0, true);
            ytPlayerPalabra.playVideo();
        });

        btnVelocidadLenta.addEventListener("click", () => cambiarVelocidadPalabra(-1));
        btnVelocidadRapida.addEventListener("click", () => cambiarVelocidadPalabra(1));
    }

    // Cada video nuevo arranca en 1x, igual que antes con el <select selected>.
    palabraVelocidadIndex = VELOCIDADES_PALABRA.indexOf(1);
    ytPlayerPalabra.setPlaybackRate(1);
    actualizarLabelVelocidadPalabra();
}

function cambiarVelocidadPalabra(delta) {
    if (!ytPlayerPalabra) return;
    const max = VELOCIDADES_PALABRA.length - 1;
    palabraVelocidadIndex = Math.min(max, Math.max(0, palabraVelocidadIndex + delta));
    ytPlayerPalabra.setPlaybackRate(VELOCIDADES_PALABRA[palabraVelocidadIndex]);
    actualizarLabelVelocidadPalabra();
}

function actualizarLabelVelocidadPalabra() {
    const label = document.getElementById("palabraVelocidadLabel");
    if (label) label.textContent = VELOCIDADES_PALABRA[palabraVelocidadIndex] + "x";
}

function habilitarPracticaYouTube(evento, boton, reproductor) {
    if (!reproductor || evento.target !== reproductor) return;
    // Si YouTube queda detenido al final, reanudar solo una sesión ya iniciada.
    if (evento.data === YT.PlayerState.ENDED && boton.dataset.iniciado === "1") {
        setTimeout(() => {
            if (!boton.isConnected || document.hidden ||
                (reproductor !== ytPlayerPalabra && reproductor !== ytPlayerSugerida) ||
                reproductor.getPlayerState() !== YT.PlayerState.ENDED) return;
            reproductor.seekTo(0, true);
            reproductor.playVideo();
        }, 400);
        return;
    }
    if (evento.data !== YT.PlayerState.PLAYING) return;
    boton.dataset.iniciado = "1";
    const barra = boton.closest(".controles-video");
    if (barra) barra.querySelectorAll("[data-inicio-youtube]").forEach(control => {
        control.disabled = false;
        control.removeAttribute("data-inicio-youtube");
    });
}

function actualizarBotonPlayPause(evento) {
    const btnPlayPause = document.getElementById("btnPlayPause");
    if (!btnPlayPause) return;
    habilitarPracticaYouTube(evento, btnPlayPause, ytPlayerPalabra);
    btnPlayPause.innerHTML = evento.data === YT.PlayerState.PLAYING
        ? '⏸ <span class="controles-video-texto">Pausar</span>'
        : '▶️ <span class="controles-video-texto">Iniciar</span>';
    alternarTapaPausaYoutube("reproductorPalabraWrap", evento);
}

// --- REPRODUCTOR DE VIDEO CONTROLABLE PARA "SEÑA SUGERIDA" (columna G,
// senaSugerida, de la Diccionario). Es una copia independiente del reproductor
// principal (misma API de YouTube, mismos controles: pausar, reiniciar,
// retroceder/avanzar y velocidad) pero con su propia instancia y sus
// propios IDs, para poder mostrarse al mismo tiempo que el video principal
// sin que ambos reproductores se pisen entre sí. ---
let ytPlayerSugerida = null;
// ytVideoIdSugeridaPendiente ahora se declara más arriba, junto a
// ytVideoIdPendiente (ver comentario ahí) — la usa onYouTubeIframeAPIReady,
// que puede llamarse antes de llegar hasta acá.
const VELOCIDADES_SUGERIDA = VELOCIDADES_PALABRA;
let velocidadSugeridaIndex = VELOCIDADES_SUGERIDA.indexOf(1);

function inicializarReproductorSugerida(videoId) {
    ajustarAspectoReproductorSugerida(videoId);
    if (ytApiListo) {
        crearReproductorSugerida(videoId);
    } else {
        // La API de YouTube todavía no cargó (la carga onYouTubeIframeAPIReady
        // ya crea el reproductor principal si estaba pendiente; aquí guardamos
        // también el video de la seña sugerida para crearlo en ese mismo momento).
        ytVideoIdSugeridaPendiente = videoId;
        asegurarApiYouTube();
    }
}

function ajustarAspectoReproductorSugerida(videoId) {
    const media = window.LSPediaMedia;
    if (media && typeof media.ajustarAspecto === "function") {
        media.ajustarAspecto("reproductorSugeridaWrap", videoId);
        return;
    }
    const wrap = document.getElementById("reproductorSugeridaWrap");
    if (wrap) wrap.style.aspectRatio = "16 / 9";
}

function crearReproductorSugerida(videoId) {
    const contenedor = document.getElementById("reproductorSugerida");
    if (!contenedor) return;
    if (ytPlayerSugerida && typeof ytPlayerSugerida.destroy === "function") {
        ytPlayerSugerida.destroy();
    }
    ytPlayerSugerida = new YT.Player("reproductorSugerida", {
        videoId: videoId,
        playerVars: { rel: 0, modestbranding: 1, controls: 1, autoplay: 0, loop: 1, playlist: videoId, playsinline: 1, fs: 0, iv_load_policy: 3 },
        events: {
            onReady: configurarControlesVideoSugerida,
            onStateChange: actualizarBotonPlayPauseSugerida
        }
    });
}

function configurarControlesVideoSugerida() {
    const btnRetroceder = document.getElementById("btnRetroceder10Sugerida");
    const btnAvanzar = document.getElementById("btnAvanzar10Sugerida");
    const btnPlayPause = document.getElementById("btnPlayPauseSugerida");
    const btnReiniciar = document.getElementById("btnReiniciarSugerida");
    const btnVelocidadLenta = document.getElementById("btnVelocidadLentaSugerida");
    const btnVelocidadRapida = document.getElementById("btnVelocidadRapidaSugerida");
    const btnPantallaCompleta = document.getElementById("btnSugeridaFullscreen");
    if (!btnRetroceder || !btnAvanzar || !btnPlayPause || !btnReiniciar || !btnVelocidadLenta || !btnVelocidadRapida || !ytPlayerSugerida) return;

    if (btnPantallaCompleta) {
        btnPantallaCompleta.addEventListener("click", () => toggleVideoPalabraPantallaCompleta("reproductorSugeridaWrap", "btnSugeridaFullscreen"));
    }

    btnRetroceder.addEventListener("click", () => {
        const tiempoActual = ytPlayerSugerida.getCurrentTime();
        ytPlayerSugerida.seekTo(Math.max(0, tiempoActual - 1), true);
    });

    btnAvanzar.addEventListener("click", () => {
        const tiempoActual = ytPlayerSugerida.getCurrentTime();
        const duracion = ytPlayerSugerida.getDuration();
        ytPlayerSugerida.seekTo(Math.min(duracion, tiempoActual + 3), true);
    });

    btnPlayPause.addEventListener("click", () => {
        const estado = ytPlayerSugerida.getPlayerState();
        if (estado === YT.PlayerState.PLAYING) {
            ytPlayerSugerida.pauseVideo();
        } else {
            ytPlayerSugerida.playVideo();
        }
    });

    btnReiniciar.addEventListener("click", () => {
        ytPlayerSugerida.seekTo(0, true);
        ytPlayerSugerida.playVideo();
    });

    velocidadSugeridaIndex = VELOCIDADES_SUGERIDA.indexOf(1);
    ytPlayerSugerida.setPlaybackRate(1);
    actualizarLabelVelocidadSugerida();

    btnVelocidadLenta.addEventListener("click", () => cambiarVelocidadSugerida(-1));
    btnVelocidadRapida.addEventListener("click", () => cambiarVelocidadSugerida(1));
}

function cambiarVelocidadSugerida(delta) {
    if (!ytPlayerSugerida) return;
    const max = VELOCIDADES_SUGERIDA.length - 1;
    velocidadSugeridaIndex = Math.min(max, Math.max(0, velocidadSugeridaIndex + delta));
    ytPlayerSugerida.setPlaybackRate(VELOCIDADES_SUGERIDA[velocidadSugeridaIndex]);
    actualizarLabelVelocidadSugerida();
}

function actualizarLabelVelocidadSugerida() {
    const label = document.getElementById("velocidadLabelSugerida");
    if (label) label.textContent = VELOCIDADES_SUGERIDA[velocidadSugeridaIndex] + "x";
}

function actualizarBotonPlayPauseSugerida(evento) {
    const btnPlayPause = document.getElementById("btnPlayPauseSugerida");
    if (!btnPlayPause) return;
    habilitarPracticaYouTube(evento, btnPlayPause, ytPlayerSugerida);
    btnPlayPause.textContent = evento.data === YT.PlayerState.PLAYING ? "⏸ Pausar" : "▶️ Iniciar";
    alternarTapaPausaYoutube("reproductorSugeridaWrap", evento);
}

// --- AMPLIAR IMAGEN DE APOYO VISUAL (con zoom) ---
function abrirImagenAmpliada(url, palabra){
    const imgAmpliada = document.getElementById("imgAmpliadaContenido");
    const tituloAmpliada = document.getElementById("tituloImagenAmpliada");
    if(!imgAmpliada) return;
    imgAmpliada.src = url;
    imgAmpliada.alt = `Imagen de apoyo visual para ${palabra}`;
    if(tituloAmpliada) tituloAmpliada.textContent = palabra;
    inicializarZoomImagenAmpliada();
    resetearZoomImagen();
    const modalEl = document.getElementById("modalImagenAmpliada");
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    modal.show();
}

// --- ZOOM DE LA IMAGEN AMPLIADA ---
// Estado del zoom del modal. Vive fuera de las funciones para persistir
// entre aperturas, pero se resetea cada vez que se abre una imagen nueva
// (ver resetearZoomImagen(), llamada desde abrirImagenAmpliada()).
const estadoZoomImagen = {
    nivel: 1,
    minimo: 1,
    maximo: 4,
    paso: 0.6,
    desplazX: 0,
    desplazY: 0,
    arrastrando: false,
    inicioX: 0,
    inicioY: 0,
    inicioDesplazX: 0,
    inicioDesplazY: 0,
    pellizcando: false,
    distanciaInicialPellizco: 0,
    nivelInicialPellizco: 1,
    centroInicialPellizcoX: 0,
    centroInicialPellizcoY: 0,
    desplazInicialPellizcoX: 0,
    desplazInicialPellizcoY: 0,
    ignorarClickHasta: 0,
    listenersListos: false
};

function aplicarTransformZoomImagen(){
    const img = document.getElementById("imgAmpliadaContenido");
    if(!img) return;
    img.style.transform = `translate(${estadoZoomImagen.desplazX}px, ${estadoZoomImagen.desplazY}px) scale(${estadoZoomImagen.nivel})`;
    const etiqueta = document.getElementById("zoomImagenNivel");
    if(etiqueta) etiqueta.textContent = Math.round(estadoZoomImagen.nivel * 100) + "%";
    const contenedor = document.getElementById("zoomImagenContenedor");
    if(contenedor) contenedor.classList.toggle("zoom-activo", estadoZoomImagen.nivel > 1);
}

function resetearZoomImagen(){
    estadoZoomImagen.nivel = 1;
    estadoZoomImagen.desplazX = 0;
    estadoZoomImagen.desplazY = 0;
    aplicarTransformZoomImagen();
}

function cambiarZoomImagen(delta){
    const nuevoNivel = Math.min(estadoZoomImagen.maximo, Math.max(estadoZoomImagen.minimo, estadoZoomImagen.nivel + delta));
    if(nuevoNivel === estadoZoomImagen.nivel) return;
    estadoZoomImagen.nivel = nuevoNivel;
    if(nuevoNivel === estadoZoomImagen.minimo){
        // vuelve a 1x: se recentra, sin desplazamiento residual
        estadoZoomImagen.desplazX = 0;
        estadoZoomImagen.desplazY = 0;
    }
    aplicarTransformZoomImagen();
}

// Registra los listeners de zoom UNA sola vez (el modal es el mismo
// elemento del DOM siempre, solo cambia la imagen que muestra).
function inicializarZoomImagenAmpliada(){
    if(estadoZoomImagen.listenersListos) return;
    estadoZoomImagen.listenersListos = true;

    const contenedor = document.getElementById("zoomImagenContenedor");
    const btnMas = document.getElementById("btnZoomIn");
    const btnMenos = document.getElementById("btnZoomOut");
    const btnReset = document.getElementById("btnZoomReset");
    if(!contenedor) return;

    // Clic simple: alterna entre 1x y 2.5x (comportamiento típico de "lightbox").
    // Tras un pellizco o arrastre táctil se ignora el clic sintético que algunos
    // navegadores disparan al levantar los dedos, para que el zoom no se resetee.
    contenedor.addEventListener("click", () => {
        if(estadoZoomImagen.arrastrando || Date.now() < estadoZoomImagen.ignorarClickHasta) return;
        if(estadoZoomImagen.nivel > 1){
            resetearZoomImagen();
        } else {
            estadoZoomImagen.nivel = 2.5;
            aplicarTransformZoomImagen();
        }
    });

    // Rueda del mouse: zoom continuo, sin necesidad de mantener Ctrl.
    contenedor.addEventListener("wheel", (ev) => {
        ev.preventDefault();
        cambiarZoomImagen(ev.deltaY < 0 ? 0.4 : -0.4);
    }, { passive: false });

    // Arrastrar para desplazar la imagen cuando está ampliada (mouse y táctil).
    const empezarArrastre = (x, y) => {
        if(estadoZoomImagen.nivel <= 1) return;
        estadoZoomImagen.arrastrando = true;
        estadoZoomImagen.inicioX = x;
        estadoZoomImagen.inicioY = y;
        estadoZoomImagen.inicioDesplazX = estadoZoomImagen.desplazX;
        estadoZoomImagen.inicioDesplazY = estadoZoomImagen.desplazY;
        contenedor.classList.add("arrastrando");
    };
    const moverArrastre = (x, y) => {
        if(!estadoZoomImagen.arrastrando) return;
        estadoZoomImagen.desplazX = estadoZoomImagen.inicioDesplazX + (x - estadoZoomImagen.inicioX);
        estadoZoomImagen.desplazY = estadoZoomImagen.inicioDesplazY + (y - estadoZoomImagen.inicioY);
        aplicarTransformZoomImagen();
    };
    const terminarArrastre = () => {
        if(!estadoZoomImagen.arrastrando) return;
        estadoZoomImagen.arrastrando = false;
        contenedor.classList.remove("arrastrando");
    };

    contenedor.addEventListener("mousedown", (ev) => { ev.preventDefault(); empezarArrastre(ev.clientX, ev.clientY); });
    window.addEventListener("mousemove", (ev) => moverArrastre(ev.clientX, ev.clientY));
    window.addEventListener("mouseup", terminarArrastre);

    // Gestos táctiles: pellizcar con dos dedos para ampliar/reducir y,
    // cuando la imagen está ampliada, arrastrar con un dedo para recorrerla.
    // Se usa el mismo modal tanto en Diccionario como en Vocabulario.
    const distanciaToques = (a, b) => Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
    const centroToques = (a, b) => ({
        x: (a.clientX + b.clientX) / 2,
        y: (a.clientY + b.clientY) / 2
    });
    const terminarPellizco = () => {
        if(!estadoZoomImagen.pellizcando) return;
        estadoZoomImagen.pellizcando = false;
        contenedor.classList.remove("pellizcando");
        estadoZoomImagen.ignorarClickHasta = Date.now() + 450;
        if(estadoZoomImagen.nivel <= estadoZoomImagen.minimo + 0.02){
            resetearZoomImagen();
        }
    };

    contenedor.addEventListener("touchstart", (ev) => {
        if(ev.touches.length >= 2){
            ev.preventDefault();
            terminarArrastre();
            const toqueA = ev.touches[0];
            const toqueB = ev.touches[1];
            const centro = centroToques(toqueA, toqueB);
            estadoZoomImagen.pellizcando = true;
            estadoZoomImagen.distanciaInicialPellizco = Math.max(1, distanciaToques(toqueA, toqueB));
            estadoZoomImagen.nivelInicialPellizco = estadoZoomImagen.nivel;
            estadoZoomImagen.centroInicialPellizcoX = centro.x;
            estadoZoomImagen.centroInicialPellizcoY = centro.y;
            estadoZoomImagen.desplazInicialPellizcoX = estadoZoomImagen.desplazX;
            estadoZoomImagen.desplazInicialPellizcoY = estadoZoomImagen.desplazY;
            estadoZoomImagen.ignorarClickHasta = Date.now() + 450;
            contenedor.classList.add("pellizcando");
            return;
        }
        if(ev.touches.length === 1 && !estadoZoomImagen.pellizcando){
            empezarArrastre(ev.touches[0].clientX, ev.touches[0].clientY);
        }
    }, { passive: false });

    contenedor.addEventListener("touchmove", (ev) => {
        if(ev.touches.length >= 2){
            ev.preventDefault();
            if(!estadoZoomImagen.pellizcando) return;
            const toqueA = ev.touches[0];
            const toqueB = ev.touches[1];
            const distanciaActual = Math.max(1, distanciaToques(toqueA, toqueB));
            const centroActual = centroToques(toqueA, toqueB);
            const proporcion = distanciaActual / estadoZoomImagen.distanciaInicialPellizco;
            const nuevoNivel = Math.min(
                estadoZoomImagen.maximo,
                Math.max(estadoZoomImagen.minimo, estadoZoomImagen.nivelInicialPellizco * proporcion)
            );

            estadoZoomImagen.nivel = nuevoNivel;
            if(nuevoNivel <= estadoZoomImagen.minimo + 0.02){
                estadoZoomImagen.desplazX = 0;
                estadoZoomImagen.desplazY = 0;
            } else {
                estadoZoomImagen.desplazX = estadoZoomImagen.desplazInicialPellizcoX
                    + (centroActual.x - estadoZoomImagen.centroInicialPellizcoX);
                estadoZoomImagen.desplazY = estadoZoomImagen.desplazInicialPellizcoY
                    + (centroActual.y - estadoZoomImagen.centroInicialPellizcoY);
            }
            estadoZoomImagen.ignorarClickHasta = Date.now() + 450;
            aplicarTransformZoomImagen();
            return;
        }

        if(ev.touches.length === 1 && !estadoZoomImagen.pellizcando && estadoZoomImagen.arrastrando){
            ev.preventDefault();
            moverArrastre(ev.touches[0].clientX, ev.touches[0].clientY);
            estadoZoomImagen.ignorarClickHasta = Date.now() + 250;
        }
    }, { passive: false });

    contenedor.addEventListener("touchend", (ev) => {
        if(estadoZoomImagen.pellizcando && ev.touches.length < 2){
            terminarPellizco();
            if(ev.touches.length === 1 && estadoZoomImagen.nivel > 1){
                empezarArrastre(ev.touches[0].clientX, ev.touches[0].clientY);
            }
            return;
        }
        if(ev.touches.length === 0) terminarArrastre();
    });
    contenedor.addEventListener("touchcancel", () => {
        terminarPellizco();
        terminarArrastre();
    });

    if(btnMas) btnMas.addEventListener("click", (ev) => { ev.stopPropagation(); cambiarZoomImagen(estadoZoomImagen.paso); });
    if(btnMenos) btnMenos.addEventListener("click", (ev) => { ev.stopPropagation(); cambiarZoomImagen(-estadoZoomImagen.paso); });
    if(btnReset) btnReset.addEventListener("click", (ev) => { ev.stopPropagation(); resetearZoomImagen(); });

    // Al cerrar el modal, siempre se resetea el zoom para la próxima apertura.
    const modalEl = document.getElementById("modalImagenAmpliada");
    if(modalEl) modalEl.addEventListener("hidden.bs.modal", resetearZoomImagen);
}

// --- ESTADÍSTICAS ---
// Son generales, pero Diccionario y Vocabulario se cuentan como colecciones
// independientes. Si "Casa" existe en ambas, son dos entradas válidas y
// ambas cuentan; lo mismo ocurre con categorías del mismo nombre. El texto
// pequeño sigue mostrando cuánto aporta cada sección por separado.
function actualizarEstadisticas(){
    const bancoHoja2 = obtenerBancoHoja2();
    const normalizar = (s) => String(s || "").trim().toLowerCase();

    // --- Palabras ---
    const palabrasDiccionario = App.datos.map(p => normalizar(p.palabra));
    const palabrasVocabulario = bancoHoja2
        .filter(p => p && p.palabra && p.categoria)
        .map(p => normalizar(p.palabra));
    const totalEntradasPalabras = palabrasDiccionario.length + palabrasVocabulario.length;

    totalPalabras.textContent = totalEntradasPalabras;
    const detallePalabras = document.getElementById("detallePalabrasStats");
    if (detallePalabras) {
        const elPalDic = document.getElementById("detallePalabrasDic");
        const elPalVoc = document.getElementById("detallePalabrasVoc");
        if (elPalDic) elPalDic.textContent = palabrasDiccionario.length;
        if (elPalVoc) elPalVoc.textContent = palabrasVocabulario.length;
    }

    // --- Categorías ---
    const categoriasDiccionario = App.datos.map(p => normalizar(p.categoria));
    const categoriasVocabulario = bancoHoja2
        .filter(p => p && p.categoria && String(p.categoria).trim() !== "")
        .map(p => normalizar(p.categoria));
    const categoriasDiccionarioUnicas = new Set(categoriasDiccionario).size;
    const categoriasVocabularioUnicas = new Set(categoriasVocabulario).size;
    const totalCategoriasSeparadas = categoriasDiccionarioUnicas + categoriasVocabularioUnicas;

    totalCategorias.textContent = totalCategoriasSeparadas;
    const detalleCategorias = document.getElementById("detalleCategoriasStats");
    if (detalleCategorias) {
        const elCatDic = document.getElementById("detalleCategoriasDic");
        const elCatVoc = document.getElementById("detalleCategoriasVoc");
        if (elCatDic) elCatDic.textContent = categoriasDiccionarioUnicas;
        if (elCatVoc) elCatVoc.textContent = categoriasVocabularioUnicas;
    }

    // --- Videos ---
    // Acá NO se deduplica: cada archivo de video cuenta, aunque dos
    // palabras compartan el mismo texto entre secciones. Diccionario:
    // video principal (columna "video") + seña sugerida (columna
    // "senasugerida"). Vocabulario: un video por palabra.
    const videosHoja1 = App.datos.filter(p => p.video && String(p.video).trim() !== "").length;
    const senasSugeridas = App.datos.filter(p => p.senasugerida && String(p.senasugerida).trim() !== "").length;
    const videosDiccionario = videosHoja1 + senasSugeridas;
    const videosVocabulario = bancoHoja2.filter(p => p && p.video && String(p.video).trim() !== "").length;

    totalVideos.textContent = videosDiccionario + videosVocabulario;
    const detalleVideos = document.getElementById("detalleVideosStats");
    if (detalleVideos) {
        const elVidDic = document.getElementById("detalleVideosDic");
        const elVidVoc = document.getElementById("detalleVideosVoc");
        if (elVidDic) elVidDic.textContent = videosDiccionario;
        if (elVidVoc) elVidVoc.textContent = videosVocabulario;
    }
}

// --- FILTRO ABC ---
function filtrarPorLetra(letra, opciones = {}) {
    ocultarQuiz();
    ocultarAlfabetizacion();
    document.querySelectorAll("#indiceAlfabetico .btn-abc").forEach(boton => {
        boton.classList.toggle("active", boton.textContent.trim().toUpperCase() === letra.toUpperCase());
    });
    buscar.value = ""; 
    sugerencias.innerHTML = "";
    sugerencias.style.display = "none";
    resultado.innerHTML = "";
    panelCategorias.innerHTML = "";
    resultadoCategoriasDiccionario.innerHTML = "";
    categoriaActualMostrada = null;
    coleccionActualMostrada = null;
    ultimasPalabras.innerHTML = ""; 
    ocultarPanelesGuardados();
    // Igual que al elegir una tarjeta de Categoría: la sección
    // "Categorías" (#filaCategoriasDiccionario) ya no se oculta al
    // filtrar por letra, se deja siempre visible debajo del teclado
    // A-Z. Solo se sigue ocultando el panel de Estadísticas, para no
    // competir visualmente con el listado de resultados.
    const statsPanelLetra = document.querySelector(".stats-panel-destacado");
    if(statsPanelLetra) statsPanelLetra.style.display = "none";
    const statsHeaderLetra = document.querySelector(".stats-header");
    if(statsHeaderLetra) statsHeaderLetra.style.display = "none";
    if(!opciones.noActualizarHistorial){
        const urlLetra = window.location.pathname + "?letra=" + encodeURIComponent(letra);
        registrarUrlEnHistorial(urlLetra, { tipo: "letra", letra });
    }
    const filtradas = App.datos.filter(p => p.palabra.toUpperCase().startsWith(letra.toUpperCase()));
    if (filtradas.length === 0) {
        resultado.innerHTML = `<div class="alert alert-light border text-center text-muted small py-3" style="border-radius: 12px;">No hay resultados con <strong>${escaparHtml(letra)}</strong>.</div>`;
        return;
    }
    // Mismo estilo de tarjeta que usa filtrarPorCategoriaDiccionario():
    // miniatura del video + nombre + botón "Ver Seña", en una cuadrícula
    // (categoria-resultados-grid), en vez de la fila simple de antes.
    // Se arma todo el HTML en una sola variable y se asigna de una vez,
    // igual que allá, para evitar múltiples reflujos/reflows.
    let htmlResultado = `<h6 class="text-muted uppercase fw-bold mb-3 tracking-wider">Resultados con: ${letra}</h6>
    <div class="categoria-resultados-grid">`;
    filtradas.forEach((p, i) => {
        const nombreEscapado = obtenerIdPalabra(p).replace(/'/g, "\\'");
        htmlResultado += `
        <button type="button" class="categoria-resultado-item shadow-sm" style="animation-delay: ${Math.min(i, 20) * 0.04}s" onclick="mostrarPalabraPorNombre('${nombreEscapado}')">
            ${generarMiniaturaVocabulario(p)}
            <span class="categoria-resultado-titulo">${p.palabra}</span>
            <span class="btn btn-sm btn-primary fw-bold categoria-resultado-boton">${ICONO_OJO_SVG} Ver Seña</span>
        </button>`;
    });
    htmlResultado += `</div>`;
    resultado.innerHTML = htmlResultado;
}

// --- CATEGORÍAS ---
// Paleta de colores suaves/claros para diferenciar cada tarjeta de
// categoría a simple vista. Se repite en ciclo si hay más categorías
// que colores en la lista.
const COLORES_CATEGORIAS = [
    { fondo: "#e0f2fe", borde: "#bae6fd", texto: "#0369a1" }, // celeste
    { fondo: "#fce7f3", borde: "#fbcfe8", texto: "#be185d" }, // rosado
    { fondo: "#fef3c7", borde: "#fde68a", texto: "#b45309" }, // amarillo
    { fondo: "#dcfce7", borde: "#bbf7d0", texto: "#15803d" }, // verde
    { fondo: "#ede9fe", borde: "#ddd6fe", texto: "#6d28d9" }, // violeta
    { fondo: "#ffedd5", borde: "#fed7aa", texto: "#c2410c" }, // naranja
    { fondo: "#e0e7ff", borde: "#c7d2fe", texto: "#4338ca" }, // índigo
    { fondo: "#fee2e2", borde: "#fecaca", texto: "#b91c1c" }, // rojo suave
    { fondo: "#ccfbf1", borde: "#99f6e4", texto: "#0f766e" }, // turquesa
];

// --- IMAGEN DE RESPALDO POR CATEGORÍA (Vocabulario) ---
// Si una palabra de Vocabulario (Vocabulario) todavía no tiene su propia
// imagen, se usa la de su categoría aquí abajo (si existe) en vez de
// dejar el hueco "Imagen próximamente". Para activarla, agrega la URL de
// una imagen entre las comillas, con el nombre EXACTO de la categoría tal
// como aparece en la Vocabulario (columna "categoria"). Ejemplo:
// "Saludos": "https://misitio.com/imagenes/saludos.jpg",
const IMAGENES_CATEGORIA = {
    // "Saludos": "",
    // "Colores": "",
};

// Arma el bloque de "imagen de apoyo" (una sola imagen con clic para
// ampliar, o carrusel si hay varias) a partir de una lista de URLs ya
// separadas. La usan tanto mostrarPalabra() (Diccionario, Diccionario) como
// mostrarPalabraSimplificada() (Vocabulario, Vocabulario), para que ambas
// vistas se vean y se comporten igual.
function generarBloqueImagenApoyo(imagenesPalabra, nombrePalabra){
    const nombreSeguro = escaparAtributoHtml(nombrePalabra);
    const escaparComillasImg = escaparCadenaJsAtributo;
    if(imagenesPalabra.length === 0){
        return `<div class="d-flex flex-column align-items-center justify-content-center text-muted text-center p-3 w-100 h-100">
                <span class="fs-1 mb-2">🖼️</span>
                <span class="small fw-bold">Imagen próximamente</span>
           </div>`;
    }
    if(imagenesPalabra.length === 1){
        return `<div class="apoyo-visual-caja h-100 w-100" role="button" tabindex="0"
                onclick="abrirImagenAmpliada('${escaparComillasImg(imagenesPalabra[0])}', '${escaparComillasImg(nombrePalabra)}')"
                onkeypress="if(event.key==='Enter') abrirImagenAmpliada('${escaparComillasImg(imagenesPalabra[0])}', '${escaparComillasImg(nombrePalabra)}')">
                <img src="${escaparAtributoHtml(imagenesPalabra[0])}" class="apoyo-visual-img" alt="Imagen de apoyo visual para ${nombreSeguro}">
                <span class="apoyo-visual-lupa">🔍 Ampliar</span>
           </div>`;
    }
    const idCarrusel = "carruselImagenesPalabra";
    const slides = imagenesPalabra.map((url, i) => `
        <div class="carousel-item ${i === 0 ? "active" : ""}">
            <div class="apoyo-visual-caja h-100 w-100" role="button" tabindex="0"
                 onclick="abrirImagenAmpliada('${escaparComillasImg(url)}', '${escaparComillasImg(nombrePalabra)}')"
                 onkeypress="if(event.key==='Enter') abrirImagenAmpliada('${escaparComillasImg(url)}', '${escaparComillasImg(nombrePalabra)}')">
                <img src="${escaparAtributoHtml(url)}" class="apoyo-visual-img" alt="Imagen de apoyo visual ${i + 1} de ${imagenesPalabra.length} para ${nombreSeguro}">
                <span class="apoyo-visual-lupa">🔍 Ampliar</span>
            </div>
        </div>`).join("");
    const indicadores = imagenesPalabra.map((_, i) => `
        <button type="button" data-bs-target="#${idCarrusel}" data-bs-slide-to="${i}" class="${i === 0 ? "active" : ""}" ${i === 0 ? 'aria-current="true"' : ''} aria-label="Imagen ${i + 1}"></button>`).join("");
    return `
        <div id="${idCarrusel}" class="carousel slide carrusel-apoyo-visual h-100 w-100" data-bs-ride="false">
            <div class="carousel-inner h-100">${slides}</div>
            <button class="carousel-control-prev" type="button" data-bs-target="#${idCarrusel}" data-bs-slide="prev">
                <span class="carousel-control-prev-icon" aria-hidden="true"></span>
                <span class="visually-hidden">Imagen anterior</span>
            </button>
            <button class="carousel-control-next" type="button" data-bs-target="#${idCarrusel}" data-bs-slide="next">
                <span class="carousel-control-next-icon" aria-hidden="true"></span>
                <span class="visually-hidden">Imagen siguiente</span>
            </button>
            <div class="carousel-indicators carrusel-apoyo-visual-indicadores">${indicadores}</div>
        </div>`;
}

// Lee la(s) imagen(es) propia(s) de una palabra (columna "imagen",
// admite varias separadas por coma). Si no tiene ninguna, cae en la
// imagen de respaldo de su categoría (IMAGENES_CATEGORIA) cuando exista.
function obtenerImagenesDeApoyo(p){
    const propias = (p.imagen || "")
        .split(",")
        .map(normalizarUrlImagenSegura)
        .filter(Boolean);
    if(propias.length > 0) return propias;
    const deCategoria = p.categoria ? normalizarUrlImagenSegura(IMAGENES_CATEGORIA[p.categoria.trim()]) : "";
    return deCategoria ? [deCategoria] : [];
}

// --- TARJETAS DE CATEGORÍAS DEL DICCIONARIO (Diccionario, columna "categoria") ---
// Estas tarjetas se arman con las categorías REALES que existen en
// palabras.json (columna C de la Diccionario), igual que hace mostrarCategorias()
// con la Vocabulario, fijas debajo del Índice Alfabético, dentro de la vista
// "Diccionario". Cada una lleva su propio ícono, descripción corta y
// paleta de colores (fondo/borde/texto), tomados de
// CATEGORIAS_DICCIONARIO_INFO cuando la categoría ya está mapeada ahí;
// cualquier categoría nueva que todavía no tenga ícono propio cae en un
// color de la paleta genérica (COLORES_CATEGORIAS) con un ícono de
// carpeta por defecto, para que nunca se quede sin tarjeta.
const panelCategoriasDiccionario = document.getElementById("panelCategoriasDiccionario");
// Contenedor de resultados exclusivo para las tarjetas de Categoría del
// Diccionario, ubicado justo DEBAJO de #panelCategoriasDiccionario en el
// HTML (a diferencia de #resultado, que está arriba de las tarjetas). Ver
// filtrarPorCategoriaDiccionario() más abajo.
const resultadoCategoriasDiccionario = document.getElementById("resultadoCategoriasDiccionario");

const CATEGORIAS_DICCIONARIO_INFO = {
    "ciencia": {
        icono: "img/categorias/ciencia.webp",
        descripcion: "Explora estas palabras",
        fondo: "#e0f2fe", borde: "#bae6fd", texto: "#0369a1"
    },
    "comunicación": {
        icono: "img/categorias/comunicacion.webp",
        descripcion: "Explora estas palabras",
        fondo: "#fce7f3", borde: "#fbcfe8", texto: "#be185d"
    },
    "sociedad": {
        icono: "img/categorias/sociedad.webp",
        descripcion: "Explora estas palabras",
        fondo: "#e0e7ff", borde: "#c7d2fe", texto: "#4338ca"
    },
    "cortesía": {
        icono: "img/categorias/cortesia.webp",
        descripcion: "Palabras para usar a diario",
        fondo: "#dbeeff", borde: "#bfe0fc", texto: "#1d4ed8"
    },
    "educación": {
        icono: "img/categorias/educacion.webp",
        descripcion: "Aprende y enseña",
        fondo: "#fce4ef", borde: "#f8c7dd", texto: "#be185d"
    },
    "universidad": {
        icono: "img/categorias/universidad.webp",
        descripcion: "Vida y estudios universitarios",
        fondo: "#e0e7ff", borde: "#c7d2fe", texto: "#3730a3"
    },
    "reflexión": {
        icono: "img/categorias/reflexion.webp",
        descripcion: "Pensamientos y emociones",
        fondo: "#fff3d6", borde: "#fde7ad", texto: "#b45309"
    },
    "saludos": {
        icono: "img/categorias/saludos.webp",
        descripcion: "Formas de saludar",
        fondo: "#e1f7ea", borde: "#bdeed0", texto: "#15803d"
    },
    "alimentos": {
        icono: "img/categorias/alimentos.webp",
        descripcion: "Comidas y bebidas",
        fondo: "#efe6fb", borde: "#ddc9f5", texto: "#7a3fc4"
    },
    "tecnología": {
        icono: "img/categorias/tecnología.webp",
        descripcion: "Explora estas palabras",
        fondo: "#dbeafe", borde: "#bfdbfe", texto: "#1e40af"
    }
};

function slugIconoCategoria(nombre){
    return String(nombre || "")
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

function rutaIconoCategoriaDinamica(nombre){
    const slug = slugIconoCategoria(nombre);
    return slug ? `img/categorias/${slug}.webp` : "";
}

function infoCategoriaDiccionario(nombre, indiceFallback){
    const clave = nombre.trim().toLowerCase();
    if (CATEGORIAS_DICCIONARIO_INFO[clave]) return CATEGORIAS_DICCIONARIO_INFO[clave];
    const color = COLORES_CATEGORIAS[indiceFallback % COLORES_CATEGORIAS.length];
    return {
        icono: rutaIconoCategoriaDinamica(nombre),
        descripcion: "Explora estas palabras",
        fondo: color.fondo,
        borde: color.borde,
        texto: color.texto
    };
}

// Cuántas categorías se muestran de entrada (el resto queda oculto detrás
// de la tarjeta "Ver todas las categorías", que SIEMPRE se muestra al
// final del panel, aunque ya quepan todas de entrada).
// ============================================================
// ANIMACIÓN DE ENTRADA POR SCROLL (IntersectionObserver)
// ------------------------------------------------------------
// Antes, las tarjetas de categorías (Diccionario/Vocabulario)
// se animaban una sola vez, apenas se creaban en el DOM. Eso
// funcionaba bien en escritorio (donde se ven casi todas de
// entrada) pero en móvil la animación terminaba mientras la
// tarjeta seguía fuera de pantalla, así que el usuario nunca
// llegaba a verla.
//
// Ahora cada tarjeta arranca oculta (ver estilos.css) y
// observarEntradaAnimada() la observa; cuando entra en el
// viewport se le agrega la clase ".en-vista", que dispara la
// animación vía CSS. Se usa el mismo mecanismo para Diccionario,
// Vocabulario, Herramientas (menú móvil) y Sobre Nosotros.
// ============================================================
const observerEntradaAnimada = ("IntersectionObserver" in window)
    ? new IntersectionObserver((entradas) => {
        entradas.forEach((entrada) => {
            if (entrada.isIntersecting) {
                entrada.target.classList.add("en-vista");
                observerEntradaAnimada.unobserve(entrada.target);
            }
        });
    }, { threshold: 0.15, rootMargin: "0px 0px -8% 0px" })
    : null;

function observarEntradaAnimada(el){
    if (!el) return;
    if (observerEntradaAnimada) {
        observerEntradaAnimada.observe(el);
    } else {
        // Navegador sin soporte: mostrar directamente, sin animación.
        el.classList.add("en-vista");
    }
}

// Herramientas (menú móvil) y Sobre Nosotros ya están en el HTML desde
// el inicio (no se crean por JS), así que sus tarjetas se observan una
// sola vez apenas carga la página. Lo mismo aplica a las tarjetas de
// apoyo reutilizadas en Diccionario/Vocabulario (#seccionSugerencias):
// si no se observan acá, se quedan con opacity:0 para siempre (ver
// ".nosotros-apoyo-card" en estilos.css), aunque sigan funcionando al
// clic — quedan invisibles.
function observarTarjetasEstaticas(){
    document.querySelectorAll("#herramientasMenuMovilRow .herr-movil-btn")
        .forEach(observarEntradaAnimada);
    document.querySelectorAll("#nosotrosApoyoRow .nosotros-apoyo-card")
        .forEach(observarEntradaAnimada);
    document.querySelectorAll("#seccionSugerencias .nosotros-apoyo-card")
        .forEach(observarEntradaAnimada);
    // Tarjetas de estadísticas (Palabras / Categorías / Videos / Redes
    // Sociales): también están en el HTML desde el inicio, así que se
    // observan una sola vez apenas carga la página.
    document.querySelectorAll(".stats-panel-destacado .stat2-card")
        .forEach(observarEntradaAnimada);
}
document.addEventListener("DOMContentLoaded", observarTarjetasEstaticas);

// Recuerda si el panel está expandido (mostrando TODAS las categorías) o
// contraído (mostrando solo las 12 primeras: 4 filas x 3 columnas en
// celular). La función limiteCategoriasVisibles() se comparte con
// Vocabulario (ver pintarCategoriasVocabulario).
let categoriasDiccionarioExpandido = false;

function crearTarjetaCategoriaDiccionario(nombre, indice, cantidad){
    const info = infoCategoriaDiccionario(nombre, indice);
    const iconoHtml = info.icono
        ? `<img src="${escaparAtributoHtml(info.icono)}" class="categoria-dicc-icono-img" alt="${escaparAtributoHtml(nombre)}" loading="lazy" decoding="async">`
        : `<span class="categoria-dicc-icono" aria-hidden="true">📁</span>`;
    const cantidadTexto = cantidad === 1 ? "1 palabra" : `${cantidad} palabras`;
    const card = document.createElement("div");
    card.className = CLASE_COLUMNA_CATEGORIA;
    card.innerHTML = `
        <div class="card h-100 categoria-dicc-card" style="border-color: ${info.borde}; background-color: ${info.fondo};">
            ${iconoHtml}
            <div>
                <div class="categoria-dicc-nombre" style="color: ${info.texto};">${escaparHtml(nombre)}</div>
                <div class="categoria-dicc-desc">${escaparHtml(info.descripcion)}</div>
                <div class="categoria-dicc-cantidad" style="color: ${info.texto};">${cantidadTexto}</div>
            </div>
            <span class="categoria-dicc-flecha" style="color: ${info.texto};" aria-hidden="true">›</span>
        </div>`;
    const tarjeta = card.querySelector(".categoria-dicc-card");
    agregarBotonCompartirCategoria(tarjeta, nombre, "diccionario");
    tarjeta.onclick = () => filtrarPorCategoriaDiccionario(nombre);
    return card;
}

function renderCategoriasDiccionario(){
    if(!panelCategoriasDiccionario) return;
    panelCategoriasDiccionario.dataset.lspCategoriasNativas = "1";
    // Categorías reales, tomadas de la columna "categoria" de cada palabra
    // (Diccionario de Sheets), sin duplicados y ordenadas alfabéticamente.
    // Una sola pasada cuenta las palabras de cada categoría; antes se
    // recorría todo el Diccionario (más de 1.700 filas) por cada tarjeta.
    // String(p.categoria) en vez de p.categoria.trim() directo: así, si
    // algún dato llega desde el Sheet como número, booleano u otro tipo
    // que no sea texto, no se rompe con ".trim() is not a function" y
    // tumba a toda la función (lo que dejaba el panel pegado en
    // "Cargando categorías…" para siempre).
    const conteo = new Map();
    const nombreVisible = new Map();
    (App.datos || []).forEach((p) => {
        const nombre = p && p.categoria != null ? String(p.categoria).trim() : "";
        if(!nombre) return;
        const clave = nombre.toLowerCase();
        conteo.set(clave, (conteo.get(clave) || 0) + 1);
        if(!nombreVisible.has(clave)) nombreVisible.set(clave, nombre);
    });
    const nombresCategorias = [...nombreVisible.values()]
        .sort((a, b) => a.localeCompare(b, "es"));

    const hayCategoriasOcultas = nombresCategorias.length > limiteCategoriasVisibles();
    const mostrarTodas = categoriasDiccionarioExpandido && hayCategoriasOcultas;
    const visibles = (mostrarTodas || !hayCategoriasOcultas)
        ? nombresCategorias
        : nombresCategorias.slice(0, limiteCategoriasVisibles());

    // El índice de color se calcula sobre la lista COMPLETA (no sobre la
    // visible), así cada categoría conserva siempre el mismo color sin
    // importar si el panel está expandido o contraído.
    const fragmento = document.createDocumentFragment();
    visibles.forEach((nombre, indice) => {
        const tarjeta = crearTarjetaCategoriaDiccionario(nombre, indice, conteo.get(nombre.toLowerCase()) || 0);
        tarjeta.dataset.categoriaExtra = indice >= limiteCategoriasVisibles() ? "1" : "";
        fragmento.appendChild(tarjeta);
    });

    // Botón "Ver más" / "Ver menos": solo aparece si hay más de 12
    // categorías. Al expandir se agregan las que faltan sin volver a
    // dibujar las 12 primeras (no se repite su animación ni salta el scroll).
    let columnaBoton = null;
    if(hayCategoriasOcultas){
        columnaBoton = crearBotonVerMasCategorias(categoriasDiccionarioExpandido, () => {
            categoriasDiccionarioExpandido = !categoriasDiccionarioExpandido;
            if(categoriasDiccionarioExpandido){
                nombresCategorias.slice(limiteCategoriasVisibles()).forEach((nombre, i) => {
                    const indice = limiteCategoriasVisibles() + i;
                    const tarjeta = crearTarjetaCategoriaDiccionario(nombre, indice, conteo.get(nombre.toLowerCase()) || 0);
                    tarjeta.dataset.categoriaExtra = "1";
                    panelCategoriasDiccionario.insertBefore(tarjeta, columnaBoton);
                    observarEntradaAnimada(tarjeta.querySelector(".categoria-dicc-card"));
                });
            } else {
                panelCategoriasDiccionario.querySelectorAll('[data-categoria-extra="1"]').forEach((t) => t.remove());
            }
            return categoriasDiccionarioExpandido;
        });
        fragmento.appendChild(columnaBoton);
    }
    panelCategoriasDiccionario.replaceChildren(fragmento);
    panelCategoriasDiccionario.querySelectorAll(".categoria-dicc-card").forEach(observarEntradaAnimada);
}

// Hace scroll hasta el elemento indicado, esperando primero a que el
// navegador termine de acomodar (layout) el contenido recién insertado.
//
// OJO: antes esto usaba el.scrollIntoView({behavior:'smooth'}), pero en
// varios navegadores móviles (sobre todo Safari/iOS y algunos Chrome
// Android) ese scroll terminaba cancelado o "peleaba" contra el "scroll
// anchoring" del navegador: al insertar contenido en #resultado, que
// está MÁS ARRIBA que las tarjetas que el usuario está tocando, el
// navegador reajusta el scroll solo para "compensar" el cambio de
// altura fuera de la vista, y ese reajuste automático puede ganarle o
// anular al scrollIntoView() disparado por JS, dejando la pantalla
// completamente quieta.
//
// Por eso ahora se calcula la posición absoluta del elemento (respecto
// al documento) y se hace window.scrollTo() directamente, en vez de
// depender de scrollIntoView(). Esto evita el conflicto con el "scroll
// anchoring" y funciona igual sin importar en qué elemento viva el
// scroll real (body, html, o el "scrollingElement" del navegador).
function centrarResultadoCompartidoSuave(el){
    if(!el) return;

    const reducirMovimiento = window.matchMedia
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function calcularDestino(){
        const navbarEl = document.querySelector("nav.navbar");
        const altoNavbarFijo = (navbarEl && getComputedStyle(navbarEl).position === "fixed")
            ? navbarEl.getBoundingClientRect().height
            : 0;

        const rect = el.getBoundingClientRect();
        const scrollActual = window.pageYOffset || document.documentElement.scrollTop || 0;
        const yAbsoluto = rect.top + scrollActual;
        const altoViewport = window.visualViewport
            ? window.visualViewport.height
            : window.innerHeight;
        const espacioVisible = Math.max(220, altoViewport - altoNavbarFijo - 24);

        return Math.max(
            0,
            rect.height <= espacioVisible
                ? yAbsoluto - altoNavbarFijo - Math.max(16, (espacioVisible - rect.height) / 2)
                : yAbsoluto - altoNavbarFijo - 16
        );
    }

    // Dos frames: el grid ya existe y el navegador ya conoce su altura.
    requestAnimationFrame(() => requestAnimationFrame(() => {
        const destino = calcularDestino();
        window.scrollTo({
            top: destino,
            behavior: reducirMovimiento ? "auto" : "smooth"
        });

        // Imágenes/fuentes pueden modificar unos píxeles el layout después del
        // primer scroll. Al terminar la transición verificamos la posición y
        // solo corregimos si realmente quedó lejos del destino.
        setTimeout(() => {
            const finalEsperado = calcularDestino();
            const actual = window.pageYOffset || document.documentElement.scrollTop || 0;
            if(Math.abs(actual - finalEsperado) > 24){
                window.scrollTo({
                    top: finalEsperado,
                    behavior: reducirMovimiento ? "auto" : "smooth"
                });
            }
        }, 520);
    }));
}

// Cada apertura sustituye el desplazamiento anterior. Así la pantalla madre
// no vuelve al inicio mientras la ficha ya está abierta.
let secuenciaScrollAutomatico = 0;

// Un ajuste de carga nunca debe competir con la intención de la persona.
// Cancelamos tanto la espera inicial como la vigilancia de la ficha o del
// menú al usar rueda, gesto táctil, barra de desplazamiento o teclado.
function cancelarScrollAutomaticoPorInteraccion(evento){
    if(evento.type === "keydown" && !["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(evento.key)) return;
    secuenciaScrollAutomatico++;
}
["wheel", "touchstart", "pointerdown", "keydown"].forEach(tipo => {
    document.addEventListener(tipo, cancelarScrollAutomaticoPorInteraccion, { passive: true, capture: true });
});

// Salto de scroll realmente instantáneo. Bootstrap trae ":root{scroll-behavior:
// smooth}", y con eso scrollTo({behavior:"auto"}) deja de ser instantáneo:
// arranca una animación de desplazamiento. Como la vigilancia de
// scrollAlPrimerResultado() repite el salto en cada cuadro mientras la ficha
// todavía no llegó a su lugar, esa animación se reiniciaba una y otra vez (de
// 3 a 13 veces al abrir un video) y se veía como un rebote rápido y seguido.
// Con "auto" puesto en el propio <html> mientras dura la llamada, el salto es
// inmediato; después se devuelve el valor que <html> tenía.
function saltarSinAnimacion(top){
    const raiz = document.documentElement;
    const estilo = raiz && raiz.style;
    const previo = estilo ? estilo.scrollBehavior : "";
    if (estilo) estilo.scrollBehavior = "auto";
    try {
        window.scrollTo({ top: top, behavior: "auto" });
    } finally {
        if (estilo) estilo.scrollBehavior = previo;
    }
}

function scrollAlPrimerResultado(el){
    if(!el) return;
    const secuencia = ++secuenciaScrollAutomatico;

    // En móvil, 2 frames fijos (el requestAnimationFrame doble de antes) a
    // veces no alcanzaban a esperar que el layout terminara de acomodarse
    // (fuentes/iconos recién cargando la primera vez, etc.): el cálculo se
    // hacía con la página todavía "a medio pintar" y el scroll salía mal
    // calculado o, en la práctica, no se notaba ningún movimiento. Ahora se
    // espera a que el alto total del documento deje de cambiar entre dos
    // frames seguidos (con un tope de intentos) antes de calcular a dónde
    // hacer scroll.
    //
    // Además, si el teclado móvil sigue cerrándose (animación) en este
    // momento, el alto VISIBLE de la pantalla (window.visualViewport.height)
    // también sigue cambiando aunque el alto del documento ya se haya
    // estabilizado; se espera a que ambos se calmen antes de scrollear,
    // porque un cambio de altura del viewport después de nuestro scroll es
    // justo lo que hace que "el scroll se quede en la tarjeta".
    let altoAnterior = -1;
    let altoViewportAnterior = -1;
    let intentos = 0;

    function medirYEsperar(){
        if(secuencia !== secuenciaScrollAutomatico) return;
        const altoActual = document.documentElement.scrollHeight;
        const altoViewportActual = window.visualViewport ? window.visualViewport.height : -1;
        intentos++;
        const documentoEstable = altoActual === altoAnterior;
        const viewportEstable = altoViewportActual === altoViewportAnterior;
        if ((documentoEstable && viewportEstable) || intentos > 20) {
            hacerScroll();
            return;
        }
        altoAnterior = altoActual;
        altoViewportAnterior = altoViewportActual;
        requestAnimationFrame(medirYEsperar);
    }

    function calcularDestino(){
        const yDestino = el.getBoundingClientRect().top + (window.pageYOffset || document.documentElement.scrollTop || 0);
        // En móvil/tablet (ver estilos.css, media max-width: 1199.98px)
        // "nav.navbar" pasa a position:fixed y flota con z-index alto
        // sobre el contenido. Si no se descuenta su alto acá, el destino
        // calculado deja el heading "Categoría: X" y la primera tarjeta
        // asomando justo DETRÁS del navbar (tapados), aunque el scroll
        // haya llegado exactamente a donde se pidió: se ve como si el
        // resultado hubiera "aterrizado" más abajo (en la 2da o 3ra
        // tarjeta), que es justo el bug reportado.
        const navbarEl = document.querySelector("nav.navbar");
        let altoNavbarFijo = 0;
        if (navbarEl && getComputedStyle(navbarEl).position === "fixed") {
            altoNavbarFijo = navbarEl.getBoundingClientRect().height;
        }
        // Pequeño margen arriba (16px) para que la tarjeta no quede
        // pegada al borde superior de la pantalla (o al borde inferior
        // del navbar fijo, si lo hay).
        return Math.max(yDestino - altoNavbarFijo - 16, 0);
    }

    function hacerScroll(){
        if(secuencia !== secuenciaScrollAutomatico) return;
        // El salto inicial va con behavior:"auto" (instantáneo), no
        // "smooth". #resultado está antes que las tarjetas de categorías
        // en el HTML: al tocar una tarjeta, #resultado cambia de alto
        // estando arriba/fuera de pantalla, y eso dispara el "scroll
        // anchoring" del navegador (el navegador reajusta el scroll solo
        // para compensar ese cambio de alto). Un scroll "smooth" pedido en
        // ese instante queda peleando cuadro a cuadro contra ese reajuste
        // automático y termina cancelado o sin notarse. Uno instantáneo no
        // deja ventana para esa pelea: la posición queda fijada de una vez
        // (además, en estilos.css se desactivó overflow-anchor en <html>
        // para eliminar el reajuste automático de raíz).
        //
        // Ojo: "auto" no basta para que sea instantáneo, porque Bootstrap
        // declara scroll-behavior:smooth en <html> (ver saltarSinAnimacion).
        saltarSinAnimacion(calcularDestino());

        // En vez de revisar solo en 3 momentos puntuales (150/500/900ms),
        // se vigila el scroll frame a frame durante ~1.2s después del
        // salto inicial. El problema real es que el "arrastre" hacia
        // abajo (fuentes/íconos terminando de cargar, el teclado móvil
        // cerrándose, reflows tardíos) puede ocurrir en cualquier
        // instante intermedio, no solo en los 3 momentos que se
        // chequeaban antes; con revisiones puntuales el desvío se cuela
        // en las ventanas sin vigilar y el scroll termina asentado sobre
        // las tarjetas de categorías, que es justo el bug reportado. Con
        // vigilancia continua, apenas el resultado se sale de la franja
        // válida (top entre -5 y 120px) se corrige de inmediato, sin
        // esperar al próximo chequeo fijo.
        const inicioVigilancia = performance.now();
        const DURACION_VIGILANCIA_MS = 1200;

        function vigilarYCorregir(){
            if(secuencia !== secuenciaScrollAutomatico) return;
            const transcurrido = performance.now() - inicioVigilancia;
            const bounds = el.getBoundingClientRect();
            // El límite superior de la franja válida ya no es un número
            // fijo (120px): con el navbar fijo de móvil descontado en
            // calcularDestino(), "el.top" en reposo puede quedar bastante
            // más abajo que 120px (justo debajo del navbar). Se calcula
            // ese margen dinámicamente (con 40px extra de tolerancia)
            // para no disparar correcciones de más en móvil.
            const navbarEl = document.querySelector("nav.navbar");
            const altoNavbarFijo = (navbarEl && getComputedStyle(navbarEl).position === "fixed")
                ? navbarEl.getBoundingClientRect().height
                : 0;
            if (bounds.top < -5 || bounds.top > 120 + altoNavbarFijo) {
                saltarSinAnimacion(calcularDestino());
            }
            if (transcurrido < DURACION_VIGILANCIA_MS) {
                requestAnimationFrame(vigilarYCorregir);
            }
        }
        requestAnimationFrame(vigilarYCorregir);
    }

    requestAnimationFrame(medirYEsperar);
}

// Misma estrategia que scrollAlPrimerResultado() de arriba (esperar a que
// el alto del documento y del viewport se estabilicen, saltar sin
// animación, y vigilar/corregir unos instantes más) pero apuntando siempre
// al techo de la página. Se usa al restaurar "?vista=vocabulario" desde una
// carga directa, donde un solo window.scrollTo({top:0}) disparado de
// inmediato quedaba peleando contra el "scroll anchoring" mientras el
// avatar y las tarjetas de categoría todavía se acomodaban (animación de
// entrada por IntersectionObserver), dejando la pantalla a mitad de camino
// (el "cortado" reportado).
function scrollArribaEstable(){
    const secuencia = ++secuenciaScrollAutomatico;
    let altoAnterior = -1;
    let altoViewportAnterior = -1;
    let intentos = 0;

    function medirYEsperar(){
        if(secuencia !== secuenciaScrollAutomatico) return;
        const altoActual = document.documentElement.scrollHeight;
        const altoViewportActual = window.visualViewport ? window.visualViewport.height : -1;
        intentos++;
        const documentoEstable = altoActual === altoAnterior;
        const viewportEstable = altoViewportActual === altoViewportAnterior;
        if ((documentoEstable && viewportEstable) || intentos > 20) {
            hacerScroll();
            return;
        }
        altoAnterior = altoActual;
        altoViewportAnterior = altoViewportActual;
        requestAnimationFrame(medirYEsperar);
    }

    function hacerScroll(){
        if(secuencia !== secuenciaScrollAutomatico) return;
        window.scrollTo({ top: 0, behavior: "auto" });

        const inicioVigilancia = performance.now();
        const DURACION_VIGILANCIA_MS = 1200;

        function vigilarYCorregir(){
            if(secuencia !== secuenciaScrollAutomatico) return;
            const transcurrido = performance.now() - inicioVigilancia;
            if ((window.pageYOffset || document.documentElement.scrollTop || 0) > 5) {
                window.scrollTo({ top: 0, behavior: "auto" });
            }
            if (transcurrido < DURACION_VIGILANCIA_MS) {
                requestAnimationFrame(vigilarYCorregir);
            }
        }
        requestAnimationFrame(vigilarYCorregir);
    }

    requestAnimationFrame(medirYEsperar);
}

// Filtra las palabras del diccionario (Diccionario, App.datos) por el nombre
// de la categoría tocada y las pinta en #resultadoCategoriasDiccionario,
// que está DEBAJO de las tarjetas de categoría (a diferencia de
// filtrarPorLetra(), que sigue usando #resultado, arriba del índice A-Z).
//
// Antes esto pintaba en #resultado (arriba de las tarjetas): al tocar una
// tarjeta más abajo, el resultado aparecía fuera de pantalla por ENCIMA
// del punto donde estaba el usuario, y había que forzar un scroll hacia
// arriba (ver el historial de scrollAlPrimerResultado más abajo) que
// competía con el "scroll anchoring" del navegador. Resultado: a veces la
// pantalla se quedaba quieta sobre las tarjetas y el bloque de resultados
// no se notaba como una unidad. Pintando acá abajo, el resultado aparece
// justo donde el usuario ya está mirando y el scroll es siempre hacia
// abajo, sin pelear contra nada.
function filtrarPorCategoriaDiccionario(nombre, opciones = {}){
    // Si el teclado móvil está abierto (el usuario venía de buscar), se
    // cierra ANTES de medir/scrollear, para que su animación de cierre no
    // desacomode el cálculo del scroll.
    if (document.activeElement && typeof document.activeElement.blur === "function") {
        document.activeElement.blur();
    }
    ocultarQuiz();
    ocultarAlfabetizacion();
    buscar.value = "";
    sugerencias.innerHTML = "";
    sugerencias.style.display = "none";
    resultado.innerHTML = "";
    panelCategorias.innerHTML = "";
    resultadoCategorias.innerHTML = "";
    resultadoCategoriasDiccionario.innerHTML = "";
    categoriaActualMostrada = null;
    coleccionActualMostrada = null;
    ultimasPalabras.innerHTML = "";
    ocultarPanelesGuardados();
    // Antes acá se ocultaba también #filaCategoriasDiccionario (las
    // tarjetas de Categorías), pensado para "no repetir la grilla de
    // categorías arriba y abajo del resultado" de cuando el resultado
    // vivía DENTRO de esa misma fila. Ahora que #resultadoCategoriasDiccionario
    // es una fila propia, independiente (ver index.html), ya no hay
    // ninguna grilla que se repita: ocultar las tarjetas solo hacía que
    // la sección "Categorías" desapareciera sin necesidad al elegir una,
    // así que se dejan siempre visibles. El panel de Estadísticas sí se
    // sigue ocultando (igual que al mostrar una palabra), para no competir
    // visualmente con el listado de la categoría.
    const statsPanelCat = document.querySelector(".stats-panel-destacado");
    if(statsPanelCat) statsPanelCat.style.display = "none";
    const statsHeaderCat = document.querySelector(".stats-header");
    if(statsHeaderCat) statsHeaderCat.style.display = "none";
    if(!opciones.noActualizarHistorial){
        const urlCategoria = window.location.pathname + "?categoriaDiccionario=" + encodeURIComponent(nombre);
        registrarUrlEnHistorial(urlCategoria, { tipo: "categoriaDiccionario", categoria: nombre });
    }
    const filtradas = App.datos.filter(p => String(p.categoria || "").trim().toLowerCase() === nombre.trim().toLowerCase());
    if (filtradas.length === 0) {
        resultadoCategoriasDiccionario.innerHTML = `<div class="alert alert-light border text-center text-muted small py-3" style="border-radius: 12px;">No hay palabras en la categoría <strong>${escaparHtml(nombre)}</strong> todavía.</div>`;
        if (!opciones.sinScroll) scrollAlPrimerResultado(resultadoCategoriasDiccionario);
        return;
    }
    // Se arma todo el HTML en una sola variable y se asigna de una vez
    // (en vez de "...innerHTML += ..." dentro del forEach) para evitar
    // múltiples reflujos/reflows mientras se insertan las tarjetas.
    // A diferencia de Vocabulario (mostrarCategoria), acá se usa una
    // cuadrícula de tarjetas una al lado de otra; cada tarjeta entera
    // es un <button> (clic o toque en cualquier parte abre la seña), y
    // el "Ver Seña" de adentro (con ícono de ojo) es solo visual. El
    // animation-delay escalonado (ver .categoria-resultado-item en
    // estilos.css) hace que las tarjetas vayan apareciendo en cascada,
    // como si "salieran" de la tarjeta de categoría que se tocó.
    let htmlResultado = `<h6 class="text-muted uppercase fw-bold mb-3 tracking-wider">Categoría: ${nombre}</h6>
    <div class="categoria-resultados-grid">`;
    filtradas.forEach((p, i) => {
        const nombreEscapado = obtenerIdPalabra(p).replace(/'/g, "\\'");
        htmlResultado += `
        <button type="button" class="categoria-resultado-item shadow-sm" style="animation-delay: ${Math.min(i, 20) * 0.04}s" onclick="mostrarPalabraPorNombre('${nombreEscapado}')">
            ${generarMiniaturaVocabulario(p)}
            <span class="categoria-resultado-titulo">${p.palabra}</span>
            <span class="btn btn-sm btn-primary fw-bold categoria-resultado-boton">${ICONO_OJO_SVG} Ver Seña</span>
        </button>`;
    });
    htmlResultado += `</div>`;
    resultadoCategoriasDiccionario.innerHTML = htmlResultado;
    if (!opciones.sinScroll) scrollAlPrimerResultado(resultadoCategoriasDiccionario);
}
window.filtrarPorCategoriaDiccionario = filtrarPorCategoriaDiccionario;

// --- ICONOS DE CATEGORÍAS DE VOCABULARIO ---
// Igual que CATEGORIAS_DICCIONARIO_INFO, pero solo para el ícono: las
// categorías de Vocabulario (Vocabulario) ya usan la paleta de colores
// genérica (COLORES_CATEGORIAS) según su posición, así que aquí solo se
// mapea el nombre -> ruta de imagen. Cualquier categoría nueva que
// todavía no tenga ícono cae en un emoji de libro por defecto.
const ICONOS_CATEGORIA_VOCABULARIO = {
    "adjetivos": "img/categorias/adjetivos.webp",
    "emociones": "img/categorias/emociones.webp",
    "verbos": "img/categorias/verbos.webp",
    "tiempo": "img/categorias/tiempo.webp"
};

// Emoji de respaldo por categoría, para cuando todavía no hay una imagen
// en ICONOS_CATEGORIA_VOCABULARIO. Si la categoría no está aquí tampoco,
// se usa el 📖 por defecto.
const EMOJIS_CATEGORIA_VOCABULARIO = {
    "tiempo": "⏰"
};

function mostrarCategorias(){
    resultado.innerHTML=""; panelCategorias.innerHTML=""; resultadoCategoriasDiccionario.innerHTML=""; ultimasPalabras.innerHTML = "";
    // Mismo bug que en irAlBuscador(): faltaba limpiar #ultimasPalabrasCategorias
    // al entrar a Vocabulario, así que la sugerencia de la última palabra vista
    // (en esta misma vista, en una visita anterior) se quedaba pegada.
    if(ultimasPalabrasCategorias) ultimasPalabrasCategorias.innerHTML = "";
    ocultarPanelesGuardados();
    if (window.QuizV2 && typeof QuizV2.asegurarBancoCargado === "function") {
        QuizV2.asegurarBancoCargado();
    }
    // Una sola pasada para contar palabras por categoría (antes se recorría
    // todo el vocabulario una vez por cada tarjeta) y sin categorías vacías.
    const datosVocabulario = obtenerDatosVocabulario();
    const conteoPorCategoria = new Map();
    datosVocabulario.forEach((p) => {
        const nombre = String(p && p.categoria != null ? p.categoria : "").trim();
        if(!nombre) return;
        conteoPorCategoria.set(nombre, (conteoPorCategoria.get(nombre) || 0) + 1);
    });
    const categories = [...conteoPorCategoria.keys()].sort((a, b) => a.localeCompare(b, "es"));
    categoriasVocabularioExpandido = false;
    pintarCategoriasVocabulario(categories, conteoPorCategoria);
    categoriaActualMostrada = null;
    coleccionActualMostrada = null;
}

// ------------------------------------------------------------------
// Cuadrícula de categorías (Vocabulario y Diccionario)
// ------------------------------------------------------------------
// Se muestran 12 tarjetas: 4 filas x 3 columnas en celular y 3 filas x 4
// columnas en pantallas más anchas. Si hay más, aparece el botón "Ver más"
// (y "Ver menos" al expandir). Las tarjetas extra no existen en el DOM
// hasta que se pide verlas, así que la vista inicial es más liviana.
// Ambos paneles llevan data-lsp-categorias-nativas="1" para que la capa
// antigua de js/web-premium-extras.js no vuelva a ocultar tarjetas encima.
// En escritorio (≥ 992 px) las tarjetas son más pequeñas y caben 6 por fila, así que se
// muestran 18 (3 filas). En celular y tablet real siguen siendo 12.
function limiteCategoriasVisibles(){
    const escritorio = window.innerWidth >= 992 && !document.documentElement.classList.contains("modo-movil-real");
    return escritorio ? 18 : 12;
}
const CLASE_COLUMNA_CATEGORIA = "col-4 col-md-3 animate-fade-in";
let categoriasVocabularioExpandido = false;

function crearEncabezadoCategorias(){
    const columna = document.createElement("div");
    columna.className = "col-12 categorias-seccion-columna";
    columna.innerHTML = '<div class="categorias-seccion-header"><span class="categorias-seccion-icono" aria-hidden="true">📁</span><h2 class="categorias-seccion-titulo">Categorías</h2></div>';
    return columna;
}

function crearBotonVerMasCategorias(expandido, alAlternar){
    const columna = document.createElement("div");
    columna.className = "col-12 categorias-ver-mas-columna";
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "categorias-ver-mas";
    const texto = document.createElement("span");
    texto.className = "categorias-ver-mas-texto";
    const flecha = document.createElement("span");
    flecha.className = "categorias-ver-mas-flecha";
    flecha.setAttribute("aria-hidden", "true");
    flecha.textContent = "⌄";
    boton.append(texto, flecha);
    const aplicar = (abierto) => {
        texto.textContent = abierto ? "Ver menos" : "Ver más";
        boton.setAttribute("aria-expanded", abierto ? "true" : "false");
        boton.classList.toggle("categorias-ver-mas-abierto", abierto);
    };
    aplicar(expandido);
    boton.addEventListener("click", () => aplicar(alAlternar()));
    columna.appendChild(boton);
    return columna;
}

function crearTarjetaCategoriaVocabulario(nombre, indice, cantidad){
    const color = COLORES_CATEGORIAS[indice % COLORES_CATEGORIAS.length];
    const nombreClave = nombre.trim().toLowerCase();
    const icono = ICONOS_CATEGORIA_VOCABULARIO[nombreClave] || rutaIconoCategoriaDinamica(nombre);
    const emoji = EMOJIS_CATEGORIA_VOCABULARIO[nombreClave] || "📖";
    const iconoHtml = icono
        ? `<img src="${escaparAtributoHtml(icono)}" alt="${escaparAtributoHtml(nombre)}" loading="lazy" decoding="async" style="width: 100%; height: 100%; max-width: 100%; max-height: 100%; object-fit: contain; display: block;">`
        : `<span style="font-size: 2rem; line-height: 1;">${emoji}</span>`;
    const card = document.createElement("div");
    card.className = CLASE_COLUMNA_CATEGORIA;
    card.innerHTML = `<div class="card h-100 shadow-sm categoria-card" style="border-radius: 16px; border: 2px solid ${color.borde}; background-color: ${color.fondo};"><div class="card-body text-center py-4"><div class="categoria-card-icono" style="width:48px;height:48px;margin:0 auto 8px;display:flex;align-items:center;justify-content:center;overflow:hidden;flex:0 0 48px;">${iconoHtml}</div><h5 class="categoria-card-titulo mb-2 fw-bold" title="${escaparAtributoHtml(nombre)}" style="color: ${color.texto}; font-size: clamp(.78rem, 1.15vw, 1.05rem); line-height:1.2; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escaparHtml(nombre)}</h5><p class="mb-0 fw-semibold" style="color: ${color.texto}; opacity: 0.85; font-size: .9rem;">${cantidad === 1 ? "1 palabra" : cantidad + " palabras"}</p></div></div>`;
    agregarBotonCompartirCategoria(card.querySelector(".categoria-card"), nombre, "vocabulario");
    card.onclick = () => mostrarCategoria(nombre);
    return card;
}

let ultimasCategoriasVocabulario = null;
function pintarCategoriasVocabulario(categorias, conteo){
    const panel = panelCategorias;
    if(!panel) return;
    ultimasCategoriasVocabulario = { categorias, conteo };
    panel.dataset.lspCategoriasNativas = "1";
    const hayOcultas = categorias.length > limiteCategoriasVisibles();
    const inicial = hayOcultas ? categorias.slice(0, limiteCategoriasVisibles()) : categorias;
    const fragmento = document.createDocumentFragment();
    if(categorias.length) fragmento.appendChild(crearEncabezadoCategorias());

    const construir = (lista, desde) => lista.map((nombre, i) => {
        const tarjeta = crearTarjetaCategoriaVocabulario(nombre, desde + i, conteo.get(nombre) || 0);
        tarjeta.dataset.categoriaExtra = desde >= limiteCategoriasVisibles() ? "1" : "";
        return tarjeta;
    });
    construir(inicial, 0).forEach((t) => fragmento.appendChild(t));

    let columnaBoton = null;
    if(hayOcultas){
        columnaBoton = crearBotonVerMasCategorias(false, () => {
            categoriasVocabularioExpandido = !categoriasVocabularioExpandido;
            if(categoriasVocabularioExpandido){
                const extras = construir(categorias.slice(limiteCategoriasVisibles()), limiteCategoriasVisibles());
                extras.forEach((t) => {
                    panel.insertBefore(t, columnaBoton);
                    observarEntradaAnimada(t.querySelector(".categoria-card"));
                });
            } else {
                panel.querySelectorAll('[data-categoria-extra="1"]').forEach((t) => t.remove());
            }
            return categoriasVocabularioExpandido;
        });
        fragmento.appendChild(columnaBoton);
    }
    panel.replaceChildren(fragmento);
    panel.querySelectorAll(".categoria-card").forEach(observarEntradaAnimada);
}

// Si la ventana cruza el límite entre celular y escritorio (o se gira una tablet), cambia la
// cantidad de tarjetas visibles (12 ↔ 18): se vuelven a dibujar las dos cuadrículas.
let limiteCategoriasDibujado = limiteCategoriasVisibles();
let temporizadorLimiteCategorias = null;
window.addEventListener("resize", () => {
    clearTimeout(temporizadorLimiteCategorias);
    temporizadorLimiteCategorias = setTimeout(() => {
        const limiteActual = limiteCategoriasVisibles();
        if(limiteActual === limiteCategoriasDibujado) return;
        limiteCategoriasDibujado = limiteActual;
        categoriasVocabularioExpandido = false;
        categoriasDiccionarioExpandido = false;
        if(ultimasCategoriasVocabulario) pintarCategoriasVocabulario(ultimasCategoriasVocabulario.categorias, ultimasCategoriasVocabulario.conteo);
        renderCategoriasDiccionario();
    }, 180);
});

// --- BUSCADOR EXCLUSIVO DE "VOCABULARIO" (antes "Temas orden") ---
// Reemplaza al buscador general (#buscar) mientras esta vista está
// activa, en escritorio y en móvil por igual. Busca dentro del CONTENIDO
// de las categorías (palabras reales: Cortesía, Educación, Saludos,
// Verbos y las que se agreguen a futuro), no solo el nombre de la
// categoría. Los resultados (o la categoría elegida al tocar una
// tarjeta) se pintan en #resultadoCategorias, que queda debajo del
// buscador Y debajo de las tarjetas de categoría, con un botón "Atrás"
// para volver a la vista limpia de tarjetas.
function mostrarBuscadorDeCategorias(){
    colapsarIndiceVocabulario();
    if(bloqueBuscador) bloqueBuscador.classList.add("d-none");
    if(bloqueBuscadorCategorias) bloqueBuscadorCategorias.classList.remove("d-none");
    limpiarResultadoCategorias({ noActualizarHistorial: true });
}

if(buscarCategorias){
    buscarCategorias.addEventListener("input", buscarEnCategorias);
    buscarCategorias.addEventListener("keypress", (e) => { if (e.key === "Enter") { e.preventDefault(); ejecutarBusquedaDirectaCategorias(); } });
}
const btnBuscarCategorias = document.getElementById("btnBuscarCategorias");
if(btnBuscarCategorias) btnBuscarCategorias.addEventListener("click", ejecutarBusquedaDirectaCategorias);

// Igual que ejecutarBusquedaDirecta() del buscador principal: al presionar
// Enter en el input o tocar la lupa, en vez de solo dejar la lista de
// sugerencias abierta, navega directo al resultado (coincidencia exacta
// primero -por nombre o por variante-, y si no hay, la primera coincidencia
// parcial). Si no hay ninguna coincidencia, deja el input como estaba.
function ejecutarBusquedaDirectaCategorias() {
    if(!buscarCategorias) return;
    const consultaOriginal = buscarCategorias.value.trim();
    const texto = norm(consultaOriginal);
    if(texto === "") return;
    registrarBusquedaGA4(consultaOriginal, "vocabulario");

    const datos = obtenerDatosVocabulario();

    // Si el usuario escribió exactamente una etiqueta, abrimos la colección
    // completa en lugar de abrir una sola palabra.
    const etiquetaExacta = obtenerEtiquetaExactaVocabulario(datos, texto);
    if(etiquetaExacta){
        buscarCategorias.value = "";
        if(sugerenciasCategorias){
            sugerenciasCategorias.innerHTML = "";
            sugerenciasCategorias.style.display = "none";
        }
        mostrarEtiquetaVocabulario(etiquetaExacta.nombre);
        return;
    }

    const coincidencias = [];
    datos.forEach(p => {
        const rango = clasificarCoincidencia(p, texto);
        if(rango >= 0) coincidencias.push({ p, rango });
    });

    if(coincidencias.length > 0) {
        const mejorRango = Math.min(...coincidencias.map(c => c.rango));
        if(mejorRango <= 5) {
            const ordenadas = ordenarYLimitarCoincidencias(coincidencias, 15);
            const encontrado = ordenadas[0];
            if(encontrado){
                buscarCategorias.value = "";
                if(sugerenciasCategorias){
                    sugerenciasCategorias.innerHTML = "";
                    sugerenciasCategorias.style.display = "none";
                }
                mostrarPalabraVocabularioPorReferencia(obtenerIdPalabra(encontrado));
                return;
            }
        }

        buscarEnCategorias();
        return;
    }

    const cercanos = buscarCercanos(texto, datos);
    if(cercanos.length > 0) {
        buscarEnCategorias();
    }
}

function botonAtrasCategorias(){
    return `<button type="button" class="btn btn-sm btn-outline-primary fw-bold mb-3" onclick="limpiarResultadoCategorias()">⬅ Atrás</button>`;
}

// Limpia la búsqueda/categoría seleccionada y deja solo las tarjetas de
// categoría visibles (usado por el botón "Atrás" y al entrar de nuevo a
// "Temas orden").
function limpiarResultadoCategorias(opciones = {}){
    if(resultadoCategorias) resultadoCategorias.innerHTML = "";
    document.querySelectorAll("#indiceAlfabeticoVocabulario .btn-abc-vocabulario").forEach(boton => boton.classList.remove("active"));
    if(buscarCategorias) buscarCategorias.value = "";
    if(sugerenciasCategorias){ sugerenciasCategorias.innerHTML = ""; sugerenciasCategorias.style.display = "none"; }
    // Mismo bug: al volver de una palabra a las tarjetas de categoría con
    // "⬅ Atrás", las sugerencias "Puede que también te interese" de esa
    // palabra se quedaban pegadas debajo de las tarjetas.
    if(ultimasPalabrasCategorias) ultimasPalabrasCategorias.innerHTML = "";
    categoriaActualMostrada = null;
    coleccionActualMostrada = null;
    if(!opciones.noActualizarHistorial){
        actualizarVistaUrl("vocabulario");
    }
}
window.limpiarResultadoCategorias = limpiarResultadoCategorias;

function obtenerEtiquetasVocabulario(p){
    const valor = p && (p.etiquetas ?? p.tags);
    if(Array.isArray(valor)){
        return valor.map(t => String(t || "").trim()).filter(Boolean);
    }
    return String(valor || "")
        .split(/[,;|]/)
        .map(t => t.trim())
        .filter(Boolean);
}

function obtenerEtiquetasDisponiblesVocabulario(datos){
    const mapa = new Map();
    datos.forEach(p => {
        obtenerEtiquetasVocabulario(p).forEach(etiqueta => {
            const clave = norm(etiqueta);
            if(!clave) return;
            if(!mapa.has(clave)) mapa.set(clave, { nombre: etiqueta, total: 0 });
            mapa.get(clave).total += 1;
        });
    });
    return Array.from(mapa.values()).sort((a,b) =>
        a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" })
    );
}

function obtenerEtiquetaExactaVocabulario(datos, texto){
    const clave = norm(texto);
    if(!clave) return null;
    return obtenerEtiquetasDisponiblesVocabulario(datos)
        .find(item => norm(item.nombre) === clave) || null;
}

function compartirColeccionVocabulario(nombre){
    const coleccion = String(nombre || "").trim();
    if(!coleccion) return;
    const refColeccion = coleccion.normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    const url = window.location.origin
        + "/coleccion/vocabulario/" + encodeURIComponent(refColeccion)
        + "/compartir-v10/";
    const titulo = coleccion + " | LSPedia";
    const texto = `Explora la colección "${coleccion}" del Vocabulario de LSPedia.`;
    if (navigator.share) {
        navigator.share({ title: titulo, text: texto, url })
            .catch(error => {
                if(error && error.name === "AbortError") return;
                copiarEnlaceCategoriaLSPedia(url);
            });
        return;
    }
    copiarEnlaceCategoriaLSPedia(url);
}

function mostrarEtiquetaVocabulario(nombre, opciones = {}){
    coleccionActualMostrada = String(nombre || "").trim() || null;
    categoriaActualMostrada = null;
    const datos = obtenerDatosVocabulario();
    const clave = norm(nombre);
    const filtradas = datos
        .filter(p => obtenerEtiquetasVocabulario(p).some(t => norm(t) === clave))
        .sort((a,b) => String(a.palabra || "").localeCompare(String(b.palabra || ""), "es", { sensitivity: "base" }));

    if(buscarCategorias) buscarCategorias.value = "";
    if(sugerenciasCategorias){
        sugerenciasCategorias.innerHTML = "";
        sugerenciasCategorias.style.display = "none";
    }

    if(!opciones.noActualizarHistorial){
        const urlColeccion = window.location.pathname
            + "?vista=vocabulario&coleccion=" + encodeURIComponent(nombre);
        registrarUrlEnHistorial(urlColeccion, { tipo: "coleccionVocabulario", coleccion: nombre });
    }

    let html = botonAtrasCategorias()
        + '<div class="mb-3">'
        + '<div class="d-flex align-items-center justify-content-between gap-2 flex-wrap">'
        + '<h6 class="text-muted uppercase fw-bold mb-1 tracking-wider mb-0">🏷️ '
        + escaparHtml(nombre)
        + '</h6>'
        + '<button type="button" class="btn btn-sm btn-outline-primary fw-bold btn-compartir-coleccion" '
        + 'aria-label="Compartir colección ' + escaparAtributoHtml(nombre) + '" title="Compartir colección" '
        + 'onclick="event.preventDefault(); event.stopPropagation(); compartirColeccionVocabulario(\'' + escaparCadenaJsAtributo(nombre) + '\')">'
        + '🔗 Compartir</button>'
        + '</div>'
        + '<div class="small text-secondary">'
        + filtradas.length + ' '
        + (filtradas.length === 1 ? "palabra" : "palabras")
        + ' relacionadas</div></div>'
        + '<div class="categoria-resultados-grid">';

    filtradas.forEach((p, i) => {
        const referencia = escaparCadenaJsAtributo(obtenerIdPalabra(p));
        html += '<button type="button" class="categoria-resultado-item shadow-sm" style="animation-delay: '
            + (Math.min(i, 20) * 0.04)
            + 's" onclick="mostrarPalabraVocabularioPorReferencia(\''
            + referencia
            + '\')">'
            + generarMiniaturaVocabulario(p)
            + '<span class="categoria-resultado-titulo">'
            + escaparHtml(p.palabra)
            + '</span>'
            + '<span class="btn btn-sm btn-primary fw-bold categoria-resultado-boton">'
            + ICONO_OJO_SVG
            + ' Ver Seña</span></button>';
    });

    html += '</div>';
    resultadoCategorias.innerHTML = html;
    resultadoCategorias.dataset.lspColeccion = clave;
    delete resultadoCategorias.dataset.lspCategoria;

    if(opciones.animarEntrada){
        resultadoCategorias.classList.remove('lsp-destino-suave');
        void resultadoCategorias.offsetWidth;
        resultadoCategorias.classList.add('lsp-destino-suave');
    }
    if(opciones.centrarAlAbrir){
        centrarResultadoCompartidoSuave(resultadoCategorias);
    } else if(!opciones.sinScroll) {
        scrollAlPrimerResultado(resultadoCategorias);
    }

    const apiVocabulario = window.LSPediaVocabularioPublico;
    const datosResueltos = !apiVocabulario
        || typeof apiVocabulario.listo !== 'function'
        || apiVocabulario.listo();
    if(datosResueltos){
        document.dispatchEvent(new CustomEvent('lspedia:destinoInicialListo', {
            detail: { tipo: 'coleccion-vocabulario', nombre, total: filtradas.length }
        }));
    }
}
window.mostrarEtiquetaVocabulario = mostrarEtiquetaVocabulario;

// Igual que buscarPalabras() (buscador principal del Diccionario): al
// escribir se muestra un panel flotante oscuro con las coincidencias
// (miniatura + nombre + categoría), en vez de tarjetas completas debajo
// del buscador. Al elegir una, se limpia el buscador y se abre la ficha
// completa de la palabra en #resultadoCategorias (mismo comportamiento
// que antes, vía mostrarPalabraPorNombreUnificado).
function buscarEnCategorias(){
    if(!sugerenciasCategorias || !buscarCategorias) return;
    const textoOriginal = buscarCategorias.value.trim();
    const texto = norm(textoOriginal);
    sugerenciasCategorias.innerHTML = "";

    if(!texto){
        sugerenciasCategorias.style.display = "none";
        return;
    }

    const datosVocabulario = obtenerDatosVocabulario();
    const etiquetasCoincidentes = obtenerEtiquetasDisponiblesVocabulario(datosVocabulario)
        .filter(item => norm(item.nombre).includes(texto))
        .slice(0, 6);

    // Las etiquetas funcionan como colecciones: mientras el usuario escribe
    // "meses del año", primero se ofrece abrir todas las palabras relacionadas.
    if(etiquetasCoincidentes.length){
        sugerenciasCategorias.style.display = "block";
        const bloqueEtiquetas = document.createElement("div");
        bloqueEtiquetas.className = "list-group-item";
        bloqueEtiquetas.style.cssText = "background-color:#f8fbff;border:none;padding:10px 12px;";
        bloqueEtiquetas.innerHTML = '<strong style="font-size:12px;color:#2563eb;">🏷️ Colecciones</strong>';
        sugerenciasCategorias.appendChild(bloqueEtiquetas);

        etiquetasCoincidentes.forEach(item => {
            const botonEtiqueta = document.createElement("button");
            botonEtiqueta.className = "list-group-item list-group-item-action text-start";
            botonEtiqueta.innerHTML =
                '<div class="d-flex justify-content-between align-items-center gap-2">'
                + '<span><strong>🏷️ ' + escaparHtml(item.nombre) + '</strong></span>'
                + '<span class="badge bg-primary" style="font-size:10px;">'
                + item.total + ' ' + (item.total === 1 ? "palabra" : "palabras")
                + '</span></div>';
            botonEtiqueta.onclick = () => {
                mostrarEtiquetaVocabulario(item.nombre);
            };
            sugerenciasCategorias.appendChild(botonEtiqueta);
        });
    }

    // Después de las etiquetas se mantienen las coincidencias normales de palabras.
    // Misma prioridad que buscarPalabras(): de lo más exacto a lo más aproximado.
    const coincidenciasClasificadas = [];
    obtenerDatosVocabulario().forEach(p => {
        const rango = clasificarCoincidencia(p, texto);
        if (rango >= 0) coincidenciasClasificadas.push({ p, rango });
    });

    const coincidencias = ordenarYLimitarCoincidencias(coincidenciasClasificadas, 15);

    sugerenciasCategorias.style.display = "block";

    if(coincidencias.length === 0){
        if(etiquetasCoincidentes.length) return;
        const cercanos = buscarCercanos(texto, obtenerDatosVocabulario());
        if(cercanos.length > 0){
            sugerenciasCategorias.innerHTML = `
                <div class="list-group-item text-center py-2" style="background-color: #343a40; border: none;">
                    <span class="text-white d-block small">¿Quisiste decir...?</span>
                </div>`;
            cercanos.forEach(p => {
                const boton = document.createElement("button");
                boton.className = "list-group-item list-group-item-action text-start";
                boton.innerHTML = `<strong>${escaparHtml(p.palabra)}</strong> <span class="badge" style="font-size: 10px;">${escaparHtml(p.categoria.trim())}</span>`;
                boton.onclick = () => {
                    buscarCategorias.value = "";
                    sugerenciasCategorias.innerHTML = "";
                    sugerenciasCategorias.style.display = "none";
                    mostrarPalabraVocabularioPorReferencia(obtenerIdPalabra(p));
                };
                sugerenciasCategorias.appendChild(boton);
            });
            return;
        }
        sugerenciasCategorias.innerHTML = `
            <div class="list-group-item text-center py-3" style="background-color: #343a40; border: none;">
                <span class="text-white d-block small">No hay resultados para "${escaparHtml(textoOriginal)}"</span>
            </div>`;
        return;
    }

    coincidencias.forEach(p => {
        const boton = document.createElement("button");
        boton.className = "list-group-item list-group-item-action text-start";
        boton.dataset.lspRef = obtenerIdPalabra(p);
        let textoMatch = `<strong>${escaparHtml(p.palabra)}</strong>`;
        const varianteCoincidenteCat = obtenerVarianteQueCoincide(p.variantes, texto);
        if(varianteCoincidenteCat && !norm(p.palabra).includes(texto)){
            textoMatch += ` <small class="text-primary ms-2 fw-bold" style="font-size: 11px;">(Variante: ${escaparHtml(varianteCoincidenteCat)})</small>`;
        }
        boton.innerHTML = `
            <div class="sugerencia-fila">
                ${generarMiniaturaVocabulario(p)}
                <div class="sugerencia-texto">
                    ${textoMatch}
                    <span class="badge" style="font-size: 10px;">${escaparHtml(p.categoria.trim())}</span>
                </div>
            </div>`;
        boton.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            buscarCategorias.value = "";
            sugerenciasCategorias.innerHTML = "";
            sugerenciasCategorias.style.display = "none";
            mostrarPalabraVocabularioPorReferencia(obtenerIdPalabra(p));
        };
        sugerenciasCategorias.appendChild(boton);
    });
}

document.addEventListener("click", (e) => {
    if (sugerenciasCategorias && buscarCategorias && !buscarCategorias.contains(e.target) && !sugerenciasCategorias.contains(e.target)) {
        sugerenciasCategorias.style.display = "none";
    }
});

// --- DATOS DE VOCABULARIO (solo Vocabulario) ---
// La sección "Vocabulario" (antes "Temas orden") ahora toma sus categorías
// y palabras EXCLUSIVAMENTE del banco de la Vocabulario (el mismo que usa el
// Quiz), sin mezclarlas con el diccionario de la Diccionario. Solo se incluyen
// las que ya tienen categoría, para que el agrupamiento tenga sentido.
function obtenerDatosVocabulario(){
    return obtenerBancoHoja2()
        .filter(p => p.palabra && p.categoria && p.categoria.trim() !== "")
        .map(marcarFuenteVocabulario);
}

// Genera el mismo bloque de miniatura (imagen de YouTube + ícono de
// "play", o el emoji de respaldo si la palabra no tiene video) que ya
// usa el buscador del Diccionario (#sugerencias, ver más arriba), para
// que las tarjetas de Vocabulario se vean y se sientan igual.
// Ícono de "ojo con pestaña" (estilo Feather/outline) para el botón
// visual "Ver Seña" de las tarjetas de categoría del Diccionario (ver
// filtrarPorCategoriaDiccionario). Es un SVG simple en vez de una
// librería de íconos completa, ya que el sitio no carga ninguna.
const ICONO_OJO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>`;

function generarMiniaturaVocabulario(p){
    const idVideo = extraerIdYouTube(p.video);
    return idVideo
        ? `<div class="sugerencia-thumb-wrap">
               <img src="https://i.ytimg.com/vi/${idVideo}/mqdefault.jpg" alt="Seña de ${escaparAtributoHtml(p.palabra)}" loading="lazy">
               <span class="sugerencia-thumb-play">▶</span>
           </div>`
        : `<div class="sugerencia-thumb-wrap sin-video">🤟</div>`;
}

function filtrarVocabularioPorLetra(letra){
    const letraBuscada = String(letra || "").trim().toUpperCase();
    if(!letraBuscada || !resultadoCategorias) return;

    categoriaActualMostrada = null;
    coleccionActualMostrada = null;
    if(buscarCategorias) buscarCategorias.value = "";
    if(sugerenciasCategorias){
        sugerenciasCategorias.innerHTML = "";
        sugerenciasCategorias.style.display = "none";
    }

    document.querySelectorAll("#indiceAlfabeticoVocabulario .btn-abc-vocabulario").forEach(boton => {
        boton.classList.toggle("active", boton.textContent.trim().toUpperCase() === letraBuscada);
    });

    const letraInicial = (valor) => {
        const primera = String(valor || "").trim().charAt(0).toUpperCase();
        if(primera === "Ñ") return "Ñ";
        return primera.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    };

    const filtradas = obtenerDatosVocabulario()
        .filter(p => letraInicial(p && p.palabra) === letraBuscada)
        .sort((a, b) => String(a.palabra || "").localeCompare(String(b.palabra || ""), "es", { sensitivity: "base" }));

    let html = botonAtrasCategorias();
    if(filtradas.length === 0){
        html += `<div class="alert alert-light border text-center text-muted small py-3" style="border-radius: 12px;">No hay palabras de Vocabulario con <strong>${escaparHtml(letraBuscada)}</strong>.</div>`;
        resultadoCategorias.innerHTML = html;
        scrollAlPrimerResultado(resultadoCategorias);
        return;
    }

    html += `<h6 class="text-muted uppercase fw-bold mb-3 tracking-wider">Vocabulario con: ${escaparHtml(letraBuscada)}</h6><div class="categoria-resultados-grid">`;
    filtradas.forEach((p, i) => {
        const referencia = escaparCadenaJsAtributo(obtenerIdPalabra(p));
        html += `<button type="button" class="categoria-resultado-item shadow-sm" style="animation-delay: ${Math.min(i, 20) * 0.04}s" onclick="mostrarPalabraVocabularioPorReferencia('${referencia}')">
            ${generarMiniaturaVocabulario(p)}
            <span class="categoria-resultado-titulo">${escaparHtml(p.palabra)}</span>
            <span class="btn btn-sm btn-primary fw-bold categoria-resultado-boton">${ICONO_OJO_SVG} Ver Seña</span>
        </button>`;
    });
    html += `</div>`;
    resultadoCategorias.innerHTML = html;
    scrollAlPrimerResultado(resultadoCategorias);
}
window.filtrarVocabularioPorLetra = filtrarVocabularioPorLetra;

function mostrarCategoria(nombre, opciones = {}){
    categoriaActualMostrada = nombre;
    coleccionActualMostrada = null;
    const filtradasCategoria = obtenerDatosVocabulario()
        .filter(p => String(p.categoria).trim() === nombre);
    if(!opciones.noActualizarHistorial){
        const urlCategoria = window.location.pathname
            + "?vista=vocabulario&categoria=" + encodeURIComponent(nombre);
        registrarUrlEnHistorial(urlCategoria, { tipo: "categoriaVocabulario", categoria: nombre });
    }
    if(buscarCategorias) buscarCategorias.value = "";
    if(sugerenciasCategorias){ sugerenciasCategorias.innerHTML = ""; sugerenciasCategorias.style.display = "none"; }
    let html = botonAtrasCategorias() + `<h6 class="text-muted uppercase fw-bold mb-3 tracking-wider">Categoría: ${nombre}</h6>
    <div class="categoria-resultados-grid">`;
    filtradasCategoria.forEach((p, i) => {
        const nombreEscapado = obtenerIdPalabra(p).replace(/'/g, "\\'");
        html += `<button type="button" class="categoria-resultado-item shadow-sm" style="animation-delay: ${Math.min(i, 20) * 0.04}s" onclick="mostrarPalabraVocabularioPorReferencia('${nombreEscapado}')">
            ${generarMiniaturaVocabulario(p)}
            <span class="categoria-resultado-titulo">${p.palabra}</span>
            <span class="btn btn-sm btn-primary fw-bold categoria-resultado-boton">${ICONO_OJO_SVG} Ver Seña</span>
        </button>`;
    });
    html += `</div>`;
    resultadoCategorias.innerHTML = html;
    resultadoCategorias.dataset.lspCategoria = norm(nombre);
    delete resultadoCategorias.dataset.lspColeccion;

    if(opciones.animarEntrada){
        resultadoCategorias.classList.remove('lsp-destino-suave');
        void resultadoCategorias.offsetWidth;
        resultadoCategorias.classList.add('lsp-destino-suave');
    }
    if(opciones.centrarAlAbrir){
        centrarResultadoCompartidoSuave(resultadoCategorias);
    } else if(!opciones.sinScroll) {
        scrollAlPrimerResultado(resultadoCategorias);
    }

    const apiVocabulario = window.LSPediaVocabularioPublico;
    const datosResueltos = !apiVocabulario
        || typeof apiVocabulario.listo !== 'function'
        || apiVocabulario.listo();
    if(datosResueltos){
        document.dispatchEvent(new CustomEvent('lspedia:destinoInicialListo', {
            detail: { tipo: 'categoria-vocabulario', nombre, total: filtradasCategoria.length }
        }));
    }
}

// Abre una palabra exclusivamente desde Vocabulario. Aunque exista otra
// entrada con el mismo texto en el Diccionario, aquí jamás se consulta
// App.datos: las dos fuentes son independientes.
function mostrarPalabraVocabularioPorReferencia(referencia){
    const enVocabulario = buscarPalabraPorReferencia(referencia, obtenerDatosVocabulario());
    if(enVocabulario){
        // «Lo nuevo» también llama esta función desde Diccionario. Activar
        // primero Vocabulario evita pintar dentro de un contenedor oculto.
        if(!document.body.classList.contains('vista-temas-movil')){
            const restaurandoAntes = restaurandoHistorialNavegador;
            restaurandoHistorialNavegador = true;
            saltarScrollAlAbrirVocabulario = true;
            omitirAvisoVocabularioUnaVez = true;
            try {
                document.getElementById('btnCategorias').click();
            } finally {
                restaurandoHistorialNavegador = restaurandoAntes;
            }
        }
        mostrarPalabraSimplificada(enVocabulario, { enCategorias: true });
        return true;
    }
    return false;
}
window.mostrarPalabraVocabularioPorReferencia = mostrarPalabraVocabularioPorReferencia;

function mostrarPalabraPorNombre(referencia){
    const palabra = buscarPalabraPorReferencia(referencia, App.datos);
    if(palabra){ window.scrollTo({ top: 0, behavior: 'smooth' }); mostrarPalabra(palabra); }
}

function normalizarUrlLegadaPalabra(p, referencia, fuenteSolicitada){
    const fuente = fuenteSolicitada || obtenerFuentePalabra(p);
    const id = obtenerIdPalabra(p);
    const ref = String(referencia || "").trim();
    if(!id || !ref) return;

    const params = new URLSearchParams(window.location.search);
    if(params.get("p") !== ref) return;
    params.set("p", id);

    if(fuente === "vocabulario"){
        params.set("vista", "vocabulario");
        params.set("fuente", "vocabulario");
    } else {
        // Diccionario es la fuente histórica/predeterminada; no necesita
        // parámetro extra y conserva las URLs cortas que ya están indexadas.
        params.delete("fuente");
        if(params.get("vista") === "vocabulario") params.delete("vista");
    }

    const query = params.toString();
    const nuevaUrl = window.location.pathname + (query ? "?" + query : "");
    if(nuevaUrl === urlRelativaActual()) return;

    const estadoActual = window.history.state || {};
    window.history.replaceState({ ...estadoActual, palabra: id, fuente }, "", nuevaUrl);
}

// --- RESTAURAR RESULTADO AL CARGAR/REFRESCAR LA PÁGINA (?p=...) ---
// Los enlaces nuevos de Vocabulario llevan `fuente=vocabulario`; por eso
// una palabra homónima nunca salta al Diccionario. Los enlaces históricos
// sin `fuente` conservan el comportamiento anterior: Diccionario tiene
// prioridad y, solo si allí no existe, se intenta Vocabulario.
function restaurarPalabraDesdeUrl(referencia, opciones = {}){
    const paramsActuales = new URLSearchParams(window.location.search);
    const fuenteParam = String(opciones.fuente || paramsActuales.get("fuente") || "").toLowerCase();
    const vocabularioExplicito = fuenteParam === "vocabulario";
    const diccionarioExplicito = fuenteParam === "diccionario";

    if(!vocabularioExplicito){
        const enDiccionario = buscarPalabraPorReferencia(referencia, App.datos);
        if(enDiccionario){
            normalizarUrlLegadaPalabra(enDiccionario, referencia, "diccionario");
            mostrarPalabra(enDiccionario, { ...opciones, enCategorias: false });
            return;
        }
        if(diccionarioExplicito) return;
    }

    // Los enlaces directos/compartidos de Vocabulario deben depender de la
    // MISMA fuente pública que pinta la sección (data/vocabulario.json), no
    // de QuizV2. En producción Diccionario y Vocabulario pueden terminar de
    // cargar en distinto orden: si Diccionario llegaba después, volvía a
    // abrir la pantalla madre y borraba una ficha que ya se había pintado.
    // Esta restauración es idempotente y vuelve a abrir la ficha exacta
    // cuando la fuente pública esté lista, sin importar el orden de carga.
    const restaurarDesdeFuentePublica = () => {
        const paramsAhora = new URLSearchParams(window.location.search);
        if(paramsAhora.get("p") !== referencia) return false;
        const fuenteAhora = String(paramsAhora.get("fuente") || "").toLowerCase();
        if(vocabularioExplicito && fuenteAhora !== "vocabulario") return false;
        if(!vocabularioExplicito && fuenteAhora === "diccionario") return false;

        const enVocabulario = buscarPalabraPorReferencia(referencia, obtenerDatosVocabulario());
        if(!enVocabulario) return false;

        normalizarUrlLegadaPalabra(enVocabulario, referencia, "vocabulario");
        mostrarPalabraSimplificada(enVocabulario, {
            ...opciones,
            noActualizarHistorial: true,
            fuente: "vocabulario",
            enCategorias: true
        });
        return true;
    };

    const apiPublica = window.LSPediaVocabularioPublico;
    if(apiPublica){
        if(typeof apiPublica.listo === "function" && apiPublica.listo()){
            if(restaurarDesdeFuentePublica()) return;
        }
        if(typeof apiPublica.cargar === "function"){
            Promise.resolve(apiPublica.cargar())
                .then(() => restaurarDesdeFuentePublica())
                .catch(error => console.warn("No se pudo restaurar la ficha desde Vocabulario público:", error));
        }
    }

    // Compatibilidad de respaldo: QuizV2 ya no es la fuente primaria para
    // URLs compartidas, pero puede rescatar enlaces históricos si la fuente
    // pública no estuviera disponible por un fallo temporal.
    if(window.QuizV2 && typeof QuizV2.onBancoListo === "function"){
        if(typeof QuizV2.asegurarBancoCargado === "function") QuizV2.asegurarBancoCargado();
        QuizV2.onBancoListo((banco) => {
            const paramsAhora = new URLSearchParams(window.location.search);
            if(paramsAhora.get("p") !== referencia) return;
            const fuenteAhora = String(paramsAhora.get("fuente") || "").toLowerCase();
            if(vocabularioExplicito && fuenteAhora !== "vocabulario") return;
            if(!vocabularioExplicito && fuenteAhora === "diccionario") return;

            // Si la fuente pública ya puede resolverlo, ella tiene prioridad.
            if(restaurarDesdeFuentePublica()) return;

            const datosVocabulario = (banco || [])
                .filter(p => p && p.palabra && p.categoria)
                .map(marcarFuenteVocabulario);
            const enVocabulario = buscarPalabraPorReferencia(referencia, datosVocabulario);
            if(enVocabulario){
                normalizarUrlLegadaPalabra(enVocabulario, referencia, "vocabulario");
                mostrarPalabraSimplificada(enVocabulario, {
                    ...opciones,
                    noActualizarHistorial: true,
                    fuente: "vocabulario",
                    enCategorias: true
                });
            }
        });
    }
}

// Reconstruye la interfaz cuando el usuario usa Atrás o Adelante. La URL
// es la fuente de verdad y event.state aporta contexto extra (por ejemplo,
// si una palabra estaba abierta dentro de Vocabulario).
function restaurarInterfazDesdeHistorial(estado = {}){
    const params = new URLSearchParams(window.location.search);
    const palabra = params.get("p");
    const vista = params.get("vista");
    const fuentePalabra = String(params.get("fuente") || estado.fuente || "").toLowerCase();
    const letra = params.get("letra");
    const categoriaDiccionario = params.get("categoriaDiccionario");
    const categoriaVocabulario = params.get("categoria");

    // Atrás/Adelante no llama registrarUrlEnHistorial(), por lo que el SEO
    // general se restaura aquí cuando el destino ya no es una palabra.
    if(!palabra) restaurarSeoBase();

    restaurandoHistorialNavegador = true;

    try {
        // Si quedó abierto el aviso de Vocabulario, lo cerramos para que no
        // tape la pantalla que el historial acaba de restaurar.
        const modalAviso = document.getElementById("modalAvisoVocabulario");
        if(modalAviso && typeof bootstrap !== "undefined" && bootstrap.Modal){
            const instancia = bootstrap.Modal.getInstance(modalAviso);
            if(instancia) instancia.hide();
        }
        const contenidoPrincipal = document.getElementById("contenidoPrincipalApp");
        if(contenidoPrincipal) contenidoPrincipal.classList.remove("contenido-desenfocado");

        if(palabra){
            // La fuente decide qué pantalla madre reconstruir. Ya no usamos
            // el nombre de la palabra para decidirlo, porque puede existir
            // simultáneamente en Diccionario y Vocabulario.
            const esVocabulario = fuentePalabra === "vocabulario" || estado.enCategorias === true;
            if(esVocabulario){
                const boton = document.getElementById("btnCategorias");
                saltarScrollAlAbrirVocabulario = true;
                omitirAvisoVocabularioUnaVez = true;
                if(boton) boton.click();
            } else {
                irAlBuscador({ sinEnfoque: true, irArriba: true });
            }

            // noActualizarHistorial evita que al reconstruir se agregue la
            // misma palabra otra vez al historial.
            restaurarPalabraDesdeUrl(palabra, {
                noActualizarHistorial: true,
                fuente: esVocabulario ? "vocabulario" : "diccionario",
                enCategorias: esVocabulario
            });
            return;
        }

        if(vista === "vocabulario" || vista === "temas") {
            const boton = document.getElementById("btnCategorias");
            saltarScrollAlAbrirVocabulario = true;
            omitirAvisoVocabularioUnaVez = true;
            if(boton) boton.click();
            const coleccionVocabulario = params.get("coleccion");
            if(coleccionVocabulario && typeof mostrarEtiquetaVocabulario === "function") {
                coleccionActualMostrada = coleccionVocabulario;
                categoriaActualMostrada = null;
                const apiVocabulario = window.LSPediaVocabularioPublico;
                if(apiVocabulario && typeof apiVocabulario.cargar === "function"){
                    apiVocabulario.cargar();
                }
                if(apiVocabulario && typeof apiVocabulario.listo === "function" && apiVocabulario.listo()){
                    mostrarEtiquetaVocabulario(coleccionVocabulario, {
                        noActualizarHistorial: true,
                        sinScroll: true,
                        animarEntrada: true
                    });
                }
            } else if(categoriaVocabulario && typeof mostrarCategoria === "function") {
                mostrarCategoria(categoriaVocabulario, { noActualizarHistorial: true });
            }
            return;
        }

        if(vista === "nosotros") {
            const boton = document.getElementById("btnSobreNosotros");
            if(boton) boton.click();
            return;
        }

        if(vista && vista.indexOf("herramientas") === 0) {
            activarBotonMenu("btnHerramientas");
            mostrarSeccionHerramientas();
            if(vista === "herramientas-subtitulos" && btnHerrMovilSubtitulos) {
                btnHerrMovilSubtitulos.click();
            } else if(vista === "herramientas-jugar" && btnHerrMovilJugar) {
                btnHerrMovilJugar.click();
            } else if(vista === "herramientas-alfabetizacion" && btnHerrMovilAlfabetizacion) {
                btnHerrMovilAlfabetizacion.click();
            }
            return;
        }

        // Letras y categorías del Diccionario parten de la pantalla principal.
        if(letra){
            irAlBuscador({ sinEnfoque: true, irArriba: true });
            filtrarPorLetra(letra, { noActualizarHistorial: true });
            return;
        }

        if(categoriaDiccionario){
            irAlBuscador({ sinEnfoque: true, irArriba: true });
            filtrarPorCategoriaDiccionario(categoriaDiccionario, { noActualizarHistorial: true });
            return;
        }

        // Diccionario tiene su propia URL (?vista=diccionario).
        if(vista === "diccionario") {
            irAlBuscador({ sinEnfoque: true, irArriba: true });
            return;
        }

        // Sin parámetros = página de inicio (Vocabulario).
        const botonInicio = document.getElementById("btnCategorias");
        saltarScrollAlAbrirVocabulario = true;
        omitirAvisoVocabularioUnaVez = true;
        if(botonInicio) botonInicio.click();
    } finally {
        restaurandoHistorialNavegador = false;
    }
}

window.addEventListener("popstate", (evento) => {
    restaurarInterfazDesdeHistorial(evento.state || {});
});

// Miniatura de 70x70 para las tarjetas de "Puede que también te interese"
// (Diccionario y Vocabulario). Antes usaba via.placeholder.com como
// respaldo cuando la palabra no tiene columna "imagen", pero ese servicio
// dejó de responder y se veía como ícono roto. Se reemplaza por el mismo
// mini-bloque "🖼️" ya usado en otras partes del sitio para "sin imagen
// todavía", en vez de depender de un servicio externo.
function generarMiniaturaSugerencia(p){
    const primeraImagen = normalizarUrlImagenSegura((p.imagen || "").split(",")[0]);
    if(primeraImagen){
        return `<img src="${escaparAtributoHtml(primeraImagen)}" class="img-fluid rounded" style="height: 70px; width: 70px; object-fit: cover;" alt="Imagen de apoyo visual para ${escaparAtributoHtml(p.palabra)}">`;
    }
    return `<div class="rounded d-flex align-items-center justify-content-center bg-light text-muted" style="height: 70px; width: 70px; font-size: 1.3rem;">🖼️</div>`;
}

function mostrarSugerenciasRelacionadas(palabraActual, contenedor, opciones = {}){
    if(obtenerFuentePalabra(palabraActual) === "vocabulario"){
        mostrarSugerenciasRelacionadasVocabulario(
            marcarFuenteVocabulario(palabraActual),
            contenedor,
            opciones
        );
        return;
    }
    if(!contenedor) return;
    contenedor.innerHTML = "";
    const relacionadas = App.datos.filter(p => p.categoria.trim() === palabraActual.categoria.trim() && p.palabra !== palabraActual.palabra);
    if (relacionadas.length === 0) return;
    // Todo el bloque (título + tarjetas) va dentro de un único "col-12"
    // con fondo amarillo claro (.sugerencias-panel-destacado), así el
    // panel de color solo aparece cuando realmente hay sugerencias que
    // mostrar (si no hay, el contenedor queda vacío y no se ve ninguna
    // caja de color de más). El id interno de las filas se busca dentro
    // de "contenedor" (querySelector), no con getElementById global, para
    // que esta misma función sirva tanto para #ultimasPalabras (búsqueda
    // normal) como para #ultimasPalabrasCategorias (vista Categorías).
    contenedor.innerHTML = `<div class="col-12"><div class="sugerencias-panel-destacado"><h5 class="fw-bold mb-3">Puede que también te interese</h5><div class="row g-2 sugerenciasPanelFilas"></div></div></div>`;
    const filas = contenedor.querySelector(".sugerenciasPanelFilas");
    relacionadas.slice(-4).reverse().forEach(p => {
        const col = document.createElement("div"); col.className = "col-12 col-md-6 mb-2";
        col.innerHTML = `<div class="card h-100 border-0 shadow-sm" style="border-radius: 12px; background-color: #ffffff;"><div class="row g-0 align-items-center"><div class="col-3 p-2">${generarMiniaturaSugerencia(p)}</div><div class="col-9"><div class="card-body py-2 px-2"><h6 class="mb-0 fw-bold text-primary">${escaparHtml(p.palabra)}</h6></div></div></div></div>`;
        col.onclick = () => { window.scrollTo({ top: 0, behavior: 'smooth' }); mostrarPalabra(p, { enCategorias: !!opciones.clickAbreEnCategorias }); };
        filas.appendChild(col);
    });
}

// Igual que mostrarSugerenciasRelacionadas(), pero para palabras de
// Vocabulario (Vocabulario, banco del Quiz): usa obtenerBancoHoja2() en vez
// de App.datos, y al hacer clic en una sugerencia abre con
// mostrarPalabraSimplificada() en vez de mostrarPalabra(). La Vocabulario no
// trae columna "imagen", así que las tarjetas siempre caen en el
// placeholder (igual que el resto de tarjetas de Vocabulario).
function mostrarSugerenciasRelacionadasVocabulario(palabraActual, contenedor, opciones = {}){
    if(!contenedor) return;
    contenedor.innerHTML = "";
    const relacionadas = obtenerBancoHoja2().filter(p => p.categoria && palabraActual.categoria && p.categoria.trim() === palabraActual.categoria.trim() && p.palabra !== palabraActual.palabra);
    if (relacionadas.length === 0) return;
    contenedor.innerHTML = `<div class="col-12"><div class="sugerencias-panel-destacado"><h5 class="fw-bold mb-3">Puede que también te interese</h5><div class="row g-2 sugerenciasPanelFilas"></div></div></div>`;
    const filas = contenedor.querySelector(".sugerenciasPanelFilas");
    relacionadas.slice(-4).reverse().forEach(p => {
        const col = document.createElement("div"); col.className = "col-12 col-md-6 mb-2";
        col.innerHTML = `<div class="card h-100 border-0 shadow-sm" style="border-radius: 12px; background-color: #ffffff;"><div class="row g-0 align-items-center"><div class="col-3 p-2">${generarMiniaturaSugerencia(p)}</div><div class="col-9"><div class="card-body py-2 px-2"><h6 class="mb-0 fw-bold text-primary">${escaparHtml(p.palabra)}</h6></div></div></div></div>`;
        col.onclick = () => {
            window.scrollTo({ top: 0, behavior: 'smooth' });
            const referencia = obtenerIdPalabra(p);
            const enVocabulario = buscarPalabraPorReferencia(referencia, obtenerDatosVocabulario());
            if(enVocabulario){
                mostrarPalabraSimplificada(marcarFuenteVocabulario(enVocabulario), {
                    fuente: "vocabulario",
                    enCategorias: !!opciones.clickAbreEnCategorias
                });
            }
        };
        filas.appendChild(col);
    });
}


// --- FAVORITOS Y HISTORIAL ---
function obtenerFavoritos(){ return JSON.parse(localStorage.getItem(CLAVE_FAVORITOS) || "[]"); }
function esFavorito(n){ return obtenerFavoritos().includes(n); }
function alternarFavorito(n){ let f = obtenerFavoritos(); f.includes(n) ? f = f.filter(i=>i!==n) : f.push(n); localStorage.setItem(CLAVE_FAVORITOS, JSON.stringify(f)); return f.includes(n); }
function mostrarFavoritos(){
    if(!listaFavoritos) return;
    listaFavoritos.innerHTML = obtenerFavoritos().length === 0 ? '<p class="text-muted small">Aún no tienes favoritos.</p>' : "";
    obtenerFavoritos().forEach(nombre => {
        const p = buscarPalabraPorReferencia(nombre, App.datos);
        if(p){ const col = document.createElement("div"); col.className="col-6 col-md-3"; col.innerHTML=`<div class="card h-100 shadow-sm border-0" style="border-radius: 12px;"><div class="card-body text-center py-2"><h6 class="mb-0 fw-bold small text-primary">${escaparHtml(p.palabra)}</h6></div></div>`; col.onclick=()=>mostrarPalabra(p); listaFavoritos.appendChild(col); }
    });
}
function agregarAHistorial(n){ let h = JSON.parse(localStorage.getItem(CLAVE_HISTORIAL) || "[]"); h = h.filter(i=>i!==n); h.unshift(n); if(h.length>12) h.pop(); localStorage.setItem(CLAVE_HISTORIAL, JSON.stringify(h)); }

// Vacía por completo el historial guardado (localStorage) y repinta el
// panel al instante para que quede vacío sin necesidad de recargar.
function borrarHistorial(){
    localStorage.setItem(CLAVE_HISTORIAL, JSON.stringify([]));
    renderizarListaHistorial();
}

function renderizarListaHistorial(){
    if(!listaHistorial) return;
    const historial = JSON.parse(localStorage.getItem(CLAVE_HISTORIAL) || "[]");
    listaHistorial.innerHTML = historial.length === 0 ? '<p class="text-muted small mb-0">Aún no tienes búsquedas recientes.</p>' : "";
    historial.forEach(nombre => {
        const p = buscarPalabraPorReferencia(nombre, App.datos);
        if(p){ const col = document.createElement("div"); col.className="col-6 col-md-3"; col.innerHTML=`<div class="card h-100 shadow-sm border-0" style="border-radius: 12px;"><div class="card-body text-center py-2"><h6 class="mb-0 fw-bold small text-primary">${escaparHtml(p.palabra)}</h6></div></div>`; col.onclick=()=>mostrarPalabra(p); listaHistorial.appendChild(col); }
    });
}

const btnBorrarHistorial = document.getElementById("btnBorrarHistorial");
if(btnBorrarHistorial){
    btnBorrarHistorial.addEventListener("click", (e) => {
        e.stopPropagation();
        borrarHistorial();
    });
}

function mostrarPantallaHistorialYFavoritos(){
    // Primero Favoritos, luego Historial — mismo orden en que aparecen
    // los bloques en el HTML. Cada uno sigue siendo un bloque
    // independiente (su propio <section>), solo comparten el botón
    // de menú que los abre.
    if(seccionFavoritos) seccionFavoritos.classList.remove("d-none");
    mostrarFavoritos();
    seccionHistorial.classList.remove("d-none");
    renderizarListaHistorial();
}
document.addEventListener("click",(e)=>{ if(!buscar.contains(e.target) && !sugerencias.contains(e.target) && !(btnBuscar && btnBuscar.contains(e.target))) sugerencias.style.display="none"; });
let offsetSenalDelDia = 0;

function mostrarSenalDelDia(offset = offsetSenalDelDia){

    if(App.datos.length===0) return;

    offsetSenalDelDia = offset;

    const hoy = new Date();

    // Perú está en UTC-5 todo el año (sin horario de verano).
    // Restamos ese desfase antes de calcular el día, para que el cambio
    // ocurra a la medianoche de Perú y no a la medianoche UTC.
    const desfasePeruMs = 5 * 60 * 60 * 1000;

    const numeroDia =
        Math.floor((hoy.getTime() - desfasePeruMs) / 86400000) - offset;

    const indice =
        ((numeroDia % App.datos.length) + App.datos.length) % App.datos.length;

    const palabra = App.datos[indice];

    document.getElementById("tituloDelDia").textContent =
        `"${palabra.palabra}"`;

    const definicionPlanaDelDia = limpiarDefinicionTextoPlano(palabra.definicion);
    document.getElementById("descripcionDelDia").textContent =
        definicionPlanaDelDia.length > 160
            ? definicionPlanaDelDia.substring(0,160)+"..."
            : definicionPlanaDelDia;

    document.getElementById("categoriaDelDia").textContent =
        palabra.categoria;

    // --- Miniatura del video (reutiliza extraerIdYouTube, definida más arriba) ---
    const miniaturaWrap = document.getElementById("miniaturaDelDiaWrap");
    const miniaturaImg = document.getElementById("miniaturaDelDiaImg");
    if (miniaturaWrap && miniaturaImg) {
        const idVideoDelDia = extraerIdYouTube(palabra.video);
        if (idVideoDelDia) {
            // Se usa i.ytimg.com directo (y no img.youtube.com) porque ya
            // hay un <link rel="preconnect"> a ese dominio en index.html.
            // img.youtube.com termina redirigiendo internamente a
            // i.ytimg.com, así que pedirle la miniatura a img.youtube.com
            // obligaba al navegador a una conexión extra (DNS + TLS) antes
            // de llegar al dominio ya precalentado, retrasando de forma
            // visible la aparición de esta miniatura.
            miniaturaImg.src = `https://i.ytimg.com/vi/${idVideoDelDia}/mqdefault.jpg`;
            miniaturaImg.alt = `Miniatura de la palabra "${palabra.palabra}"`;
            miniaturaWrap.classList.remove("d-none");
            const abrirDesdeMiniatura = () => {
                window.scrollTo({ top: 0, behavior: "smooth" });
                document.getElementById("senalDelDia").style.display = "none";
                mostrarPalabra(palabra);
            };
            miniaturaWrap.onclick = abrirDesdeMiniatura;
            miniaturaWrap.onkeypress = (e) => { if (e.key === "Enter") abrirDesdeMiniatura(); };
        } else {
            miniaturaWrap.classList.add("d-none");
        }
    }

    const labelSenalDelDia = document.getElementById("labelSenalDelDia");
    if(labelSenalDelDia){
        if(offset === 0) labelSenalDelDia.textContent = "✨ Descubre";
        else if(offset === 1) labelSenalDelDia.textContent = "✨ Descubre";
        else labelSenalDelDia.textContent = "✨ Descubre";
    }

    const btnSenalSiguiente = document.getElementById("btnSenalSiguiente");
    if(btnSenalSiguiente){
        btnSenalSiguiente.classList.toggle("d-none", offset === 0);
        btnSenalSiguiente.onclick = () => mostrarSenalDelDia(Math.max(0, offsetSenalDelDia - 1));
    }

    const btnSenalAnterior = document.getElementById("btnSenalAnterior");
    if(btnSenalAnterior){
        btnSenalAnterior.classList.toggle("d-none", offset >= 1);
        btnSenalAnterior.onclick = () => mostrarSenalDelDia(Math.min(1, offsetSenalDelDia + 1));
    }

    const btnVerDelDia = document.getElementById("btnVerDelDia");
    if(btnVerDelDia){
        btnVerDelDia.textContent = "Ver";
        btnVerDelDia.setAttribute("aria-label", "Ver palabra");
        btnVerDelDia.setAttribute("title", "Ver palabra");
        btnVerDelDia.onclick=()=>{
            window.scrollTo({ top:0, behavior:"smooth" });
            const tarjetaDelDiaActual = document.getElementById("senalDelDia");
            if(tarjetaDelDiaActual) tarjetaDelDiaActual.style.display = "none";
            mostrarPalabra(palabra);
        };
    }

    const btnCerrarDelDia = document.getElementById("btnCerrarDelDia");
    if(btnCerrarDelDia){
        const tarjetaDelDia = document.getElementById("senalDelDia");
        const CLAVE_PALABRA_DIA_COLAPSADA = "lspedia_palabra_dia_colapsada";

        const aplicarEstadoPalabraDia = (colapsada) => {
            if(!tarjetaDelDia) return;
            tarjetaDelDia.classList.toggle("dia-colapsada", colapsada);
            btnCerrarDelDia.setAttribute("aria-expanded", colapsada ? "false" : "true");
            btnCerrarDelDia.setAttribute("aria-label", colapsada ? "Expandir la palabra del día" : "Contraer la palabra del día");
            document.body.classList.remove("senal-cerrada");
        };

        let colapsadaInicial = false;
        try { colapsadaInicial = sessionStorage.getItem(CLAVE_PALABRA_DIA_COLAPSADA) === "1"; } catch(_error) {}
        aplicarEstadoPalabraDia(colapsadaInicial);

        btnCerrarDelDia.onclick = () => {
            const colapsada = !tarjetaDelDia.classList.contains("dia-colapsada");
            aplicarEstadoPalabraDia(colapsada);
            try { sessionStorage.setItem(CLAVE_PALABRA_DIA_COLAPSADA, colapsada ? "1" : "0"); } catch(_error) {}
        };
    }

}

// El motor del Quiz (niveles, modos, temporizador, sonidos, etc.)
// vive ahora en js/quiz.js como el módulo independiente QuizV2,
// que lee sus preguntas desde la Vocabulario de Google Sheets.

