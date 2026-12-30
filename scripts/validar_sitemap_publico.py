#!/usr/bin/env python3
"""Comprueba que sitemap.xml refleje exactamente el contenido público de LSPedia."""
from pathlib import Path
import sys
from xml.etree import ElementTree as ET
from urllib.parse import urlsplit, unquote

from generar_sitemap import (
    cargar_lista,
    referencias_diccionario,
    referencias_vocabulario,
    referencias_categorias,
    construir_sitemap,
    imagenes_por_ficha,
)

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    diccionario = cargar_lista(ROOT / "data" / "palabras.json", "data/palabras.json")
    vocabulario = cargar_lista(ROOT / "data" / "vocabulario.json", "data/vocabulario.json")
    refs_dic = referencias_diccionario(diccionario)
    refs_voc = referencias_vocabulario(vocabulario)
    cats_dic = referencias_categorias(diccionario, "diccionario")
    cats_voc = referencias_categorias(vocabulario, "vocabulario")
    esperado = construir_sitemap(refs_dic, refs_voc, cats_dic, cats_voc, imagenes_por_ficha(diccionario, vocabulario))

    ruta = ROOT / "sitemap.xml"
    if not ruta.is_file():
        print("ERROR sitemap público: falta sitemap.xml", file=sys.stderr)
        return 1
    actual = ruta.read_text(encoding="utf-8")
    if actual != esperado:
        print(
            "ERROR sitemap público: sitemap.xml no coincide con la regla pública. "
            "Ejecuta python scripts/generar_sitemap.py.",
            file=sys.stderr,
        )
        return 1

    # Un sitemap correcto no basta: cada URL debe tener su página real.
    for carpeta, refs in (("diccionario", refs_dic), ("vocabulario", refs_voc)):
        for ref in refs:
            pagina = ROOT / carpeta / ref / "index.html"
            canonical = f'https://lspedia.site/{carpeta}/{ref}/'
            if not pagina.is_file() or f'rel="canonical" href="{canonical}"' not in pagina.read_text(encoding="utf-8"):
                print(f"ERROR sitemap público: falta página o canonical coherente: {carpeta}/{ref}/", file=sys.stderr)
                return 1

    for fuente, refs in (("diccionario", cats_dic), ("vocabulario", cats_voc)):
        for ref in refs:
            pagina = ROOT / "categoria" / fuente / ref / "index.html"
            canonical = f'https://lspedia.site/categoria/{fuente}/{ref}/'
            if not pagina.is_file() or f'rel="canonical" href="{canonical}"' not in pagina.read_text(encoding="utf-8"):
                print(f"ERROR sitemap público: falta categoría o canonical coherente: categoria/{fuente}/{ref}/", file=sys.stderr)
                return 1

    # Comprueba todas las URL de contenido generado, incluidos los índices.
    urls = [n.text for n in ET.fromstring(actual).findall("{*}url/{*}loc")]
    if len(urls) != len(set(urls)):
        print("ERROR sitemap público: URL duplicada.", file=sys.stderr)
        return 1
    for url in urls:
        ruta_url = unquote(urlsplit(url).path)
        if not ruta_url.startswith(("/diccionario/", "/vocabulario/", "/categoria/")):
            continue
        pagina = ROOT / ruta_url.lstrip("/") / "index.html"
        if not pagina.is_file():
            print(f"ERROR sitemap público: no existe {url}", file=sys.stderr)
            return 1
        html = pagina.read_text(encoding="utf-8")
        if f'rel="canonical" href="{url}"' not in html or "noindex" in html.lower() or "window.location.replace" in html:
            print(f"ERROR sitemap público: URL no indexable o redirigida: {url}", file=sys.stderr)
            return 1

    total = 4 + len(refs_dic) + len(refs_voc) + len(cats_dic) + len(cats_voc)
    print(
        "Sitemap público validado: "
        f"Diccionario={len(refs_dic)} · Vocabulario={len(refs_voc)} · Categorías={len(cats_dic) + len(cats_voc)} · total URLs={total}."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
