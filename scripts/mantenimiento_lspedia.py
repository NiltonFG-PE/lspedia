"""Diagnóstico y respaldo de archivos públicos del repositorio. Solo lectura."""
import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import urlsplit, unquote, parse_qs
from zipfile import ZipFile, ZIP_DEFLATED

PUBLICOS = (
    "data/palabras.json", "data/vocabulario.json", "data/alfabetizacion.json",
    "data/nuevas-palabras.json", "data/web-config.json",
    "data/traducciones-en.json", "data/categorias.json",
)
VALIDADORES = (
    "validar_imagenes", "auditar_contenido_pendiente", "auditar_duplicados",
    "auditar_alfabetizacion", "validar_sitemap_publico", "validar_seo_estatico",
    "validar_admin_analytics",
)
MEDIA = {"imagen", "imagenes", "imagen2", "video", "imagenboca", "trazovideo",
         "grafiamayuscula", "grafiaminuscula", "grafiaimagen", "imagencirculo"}
EXT = re.compile(r"\.(webp|png|jpe?g|gif|svg|avif|webm|mp4|mov|m4v|ogg)$", re.I)
YT = re.compile(r"[A-Za-z0-9_-]{11}")

def digest(data):
    return hashlib.sha256(data).hexdigest()

def safe_file(root, name):
    p = root / name
    if not p.resolve().is_relative_to(root.resolve()) or p.is_symlink():
        raise ValueError("Ruta fuera del repositorio o enlace simbólico")
    return p

def snapshot(root, out, revision):
    manifest = {"revision": revision, "fecha_utc": datetime.now(timezone.utc).isoformat(),
                "archivos": {}}
    payloads = {}
    for name in PUBLICOS:
        raw = safe_file(root, name).read_bytes()
        json.loads(raw)
        payloads[name] = raw
        manifest["archivos"][name] = {"bytes": len(raw), "sha256": digest(raw)}
    temp = out / "respaldo-publico.zip.tmp"
    dest = out / "respaldo-publico.zip"
    try:
        with ZipFile(temp, "w", ZIP_DEFLATED) as z:
            for name, raw in payloads.items():
                z.writestr(name, raw)
            z.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
        with ZipFile(temp) as z:
            if z.testzip() is not None or any(
                digest(z.read(name)) != info["sha256"]
                for name, info in manifest["archivos"].items()
            ):
                raise ValueError("El respaldo no superó la verificación")
        temp.replace(dest)
    finally:
        temp.unlink(missing_ok=True)
    return manifest

def entries(node, location=""):
    if isinstance(node, dict):
        for key, value in node.items():
            pos = f"{location}/{key}"
            if key.lower() in MEDIA:
                vals = value if isinstance(value, list) else [value]
                for v in vals:
                    if isinstance(v, str):
                        parts = [v.strip()]
                        # Las galerías locales se guardan en una celda separada por comas.
                        # Una URL externa puede contener comas en su ruta o consulta.
                        if key.lower() in {"imagen", "imagenes", "imagen2"} and re.match(r"^/?img/", parts[0]):
                            parts = re.split(r",\s*(?=/?img/)", parts[0])
                        for part in parts:
                            yield pos, key.lower(), part.strip()
            else:
                yield from entries(value, pos)
    elif isinstance(node, list):
        for i, value in enumerate(node):
            yield from entries(value, f"{location}/{i}")

def media_status(root, key, value):
    if not value:
        return "pendiente"
    if key == "video" and YT.fullmatch(value):
        return "youtube_formato_valido"
    try:
        u = urlsplit(value)
        host = u.hostname or ""
    except ValueError:
        return "enlace_invalido"
    if u.scheme or u.netloc:
        if u.scheme != "https" or not host or u.username or u.password:
            return "enlace_invalido"
        if host in {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "www.youtube-nocookie.com"}:
            parts = u.path.strip("/").split("/")
            ident = (parts[0] if host == "youtu.be" else
                     parse_qs(u.query).get("v", [""])[0] if u.path == "/watch" else
                     parts[1] if len(parts) == 2 and parts[0] in {"embed", "shorts", "live"} else "")
            return "youtube_formato_valido" if YT.fullmatch(ident) else "enlace_invalido"
        if host not in {"lspedia.site", "www.lspedia.site"}:
            return "externo_sin_verificar"
    path = unquote(u.path).lstrip("/")
    if not EXT.search(path):
        return "editorial_o_pendiente"
    if ".." in Path(path).parts:
        return "enlace_invalido"
    try:
        p = safe_file(root, path)
        return "local_valido" if p.is_file() and p.stat().st_size else "local_faltante_o_vacio"
    except (ValueError, OSError):
        return "enlace_invalido"

def media_audit(root):
    counts = Counter()
    findings = []
    for name in PUBLICOS:
        obj = json.loads(safe_file(root, name).read_bytes())
        for pos, key, val in entries(obj):
            state = media_status(root, key, val)
            counts[state] += 1
            if state in {"enlace_invalido", "local_faltante_o_vacio", "externo_sin_verificar"}:
                # No publicar valores de URL externos (podrían contener identificadores).
                findings.append({"archivo": name, "campo": pos, "estado": state,
                                 **({"ruta": val} if state == "local_faltante_o_vacio" and "://" not in val else {})})
    return {"conteos": dict(counts), "hallazgos": findings}

def run_validators(root, out):
    results = []
    for name in VALIDADORES:
        try:
            with (out / f"{name}.txt").open("w", encoding="utf-8") as log:
                p = subprocess.run([sys.executable, str(root / "scripts" / (name + ".py"))],
                                   cwd=root, stdout=log, stderr=subprocess.STDOUT,
                                   timeout=60, check=False)
            status = "correcto" if p.returncode == 0 else "revisar"
        except subprocess.TimeoutExpired:
            status = "tiempo_agotado"
        results.append({"control": name, "estado": status, "registro": f"{name}.txt"})
    return results

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--revision", required=True)
    args = parser.parse_args()
    root, out = args.root.resolve(), args.out.resolve()
    if out.is_relative_to(root):
        parser.error("La salida debe estar fuera del repositorio")
    out.mkdir(parents=True, exist_ok=True)
    report = {"revision": args.revision}
    try:
        report["respaldo"] = snapshot(root, out, args.revision)
        report["medios"] = media_audit(root)
    except (ValueError, OSError, KeyError) as exc:
        report["error"] = str(exc)
    report["controles"] = run_validators(root, out)
    (out / "informe.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    lines = ["# Mantenimiento LSPedia", f"Revisión: `{args.revision}`", "",
             "### Respaldo público", "Verificado (SHA-256)." if "respaldo" in report else "No completado; revisar informe.json.",
             "", "### Controles existentes"]
    lines.extend(f"- {v['control']}: **{v['estado']}**" for v in report["controles"])
    lines += ["", "### Referencias de medios (verificación local y de formato)"]
    lines.extend(f"- {k}: {n}" for k, n in sorted(report.get("medios", {}).get("conteos", {}).items()))
    counts = report.get("medios", {}).get("conteos", {})
    advisories = counts.get("local_faltante_o_vacio", 0) + counts.get("enlace_invalido", 0)
    if advisories:
        lines += ["", f"**Atención: {advisories} referencias requieren revisión editorial.**",
                  "Consultar los campos y rutas en informe.json; no se modificó el contenido."]
    lines += ["", "No confirma reproducción en YouTube ni disponibilidad externa. No toca archivos, usuarios ni Supabase."]
    (out / "resumen.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))
    if advisories:
        print(f"::warning::{advisories} referencias multimedia requieren revisión; consultar el informe.")
    return int("error" in report or any(v["estado"] != "correcto" for v in report["controles"]))

if __name__ == "__main__":
    sys.exit(main())

