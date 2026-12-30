#!/usr/bin/env python3
"""Valida las señales SEO que deben existir antes de ejecutar JavaScript dinámico."""
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    errores: list[str] = []
    index = (ROOT / "index.html").read_text(encoding="utf-8")
    seo = (ROOT / "js" / "seo-institucional.js").read_text(encoding="utf-8")
    navegacion = (ROOT / "js" / "script.js").read_text(encoding="utf-8")
    robots = (ROOT / "robots.txt").read_text(encoding="utf-8")
    sw = (ROOT / "sw.js").read_text(encoding="utf-8")

    # El título visible se acordó por separado del título descriptivo para Google.
    h1 = '<span class="titulo-acento">Diccionario</span> de Lengua de Señas Peruana (LSP) y Español'
    requeridos_index = [
        '<title>LSPedia - Diccionario visual de español con apoyo en Lengua de Señas Peruana</title>',
        'rel="canonical" href="https://lspedia.site/"',
        h1,
        'const esVocabulario = fuente === "vocabulario" || vista === "vocabulario";',
        '"https://lspedia.site/vocabulario/" + encodeURIComponent(referenciaSeo) + "/"',
        '"https://lspedia.site/diccionario/" + encodeURIComponent(referenciaSeo) + "/"',
        '"@type": "WebSite"',
        '"@type": "SearchAction"',
    ]
    for patron in requeridos_index:
        if patron not in index:
            errores.append(f"index.html: falta {patron!r}")

    if h1 not in navegacion:
        errores.append("script.js: el título visible del Diccionario no coincide con index.html")

    h1_vocabulario = '<span class="titulo-acento">Vocabulario</span> de Lengua de Señas Peruana (LSP)'
    if h1_vocabulario not in index or h1_vocabulario not in navegacion:
        errores.append("El H1 de Vocabulario no coincide entre prerender y navegación")

    if "tituloPrincipal" in seo or "definirH1" in seo:
        errores.append("seo-institucional.js no debe sobrescribir el H1 de la vista activa")

    for patron in ("'@type':'WebApplication'", "isAccessibleForFree:true", "meta[name=\"creator\"]"):
        if patron not in seo:
            errores.append(f"seo-institucional.js: falta {patron!r}")

    if "Sitemap: https://lspedia.site/sitemap.xml" not in robots:
        errores.append("robots.txt: no declara el sitemap oficial")

    version = re.search(r'const\s+VERSION_APP\s*=\s*"v(\d+)"', sw)
    if not version:
        errores.append("sw.js: no se pudo leer VERSION_APP")
    elif int(version.group(1)) < 128:
        errores.append("sw.js: la PWA debe ser v128 o superior tras corregir index.html")

    if errores:
        for error in errores:
            print("ERROR SEO estático:", error, file=sys.stderr)
        return 1

    print(
        "SEO estático validado: H1, canonical con rutas por fuente, metadatos, robots "
        f"y PWA v{version.group(1) if version else '?'} coherentes."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
