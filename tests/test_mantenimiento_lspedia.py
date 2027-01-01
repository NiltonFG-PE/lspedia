import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from zipfile import ZipFile

spec = importlib.util.spec_from_file_location("maintenance", Path(__file__).resolve().parents[1] / "scripts/mantenimiento_lspedia.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class MaintenanceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "repo"
        self.out = Path(self.temp.name) / "out"
        self.out.mkdir()
        (self.root / "data").mkdir(parents=True)
        for name in m.PUBLICOS:
            (self.root / name).write_text("[]", encoding="utf-8")

    def test_backup_exact_and_allowlisted(self):
        (self.root / "data/private.json").write_text('{"secret":1}')
        manifest = m.snapshot(self.root, self.out, "test")
        with ZipFile(self.out / "respaldo-publico.zip") as z:
            self.assertEqual(set(z.namelist()), set(m.PUBLICOS) | {"manifest.json"})
            for name, info in manifest["archivos"].items():
                self.assertEqual(m.digest(z.read(name)), info["sha256"])

    def test_invalid_json_prevents_snapshot(self):
        (self.root / m.PUBLICOS[0]).write_text("{")
        with self.assertRaises(ValueError):
            m.snapshot(self.root, self.out, "test")
        self.assertFalse((self.out / "respaldo-publico.zip").exists())

    def test_media(self):
        (self.root / "img").mkdir()
        (self.root / "img/a.webp").write_bytes(b"test")
        (self.root / "img/empty.webp").touch()
        self.assertEqual(m.media_status(self.root, "imagen", "img/a.webp"), "local_valido")
        self.assertEqual(m.media_status(self.root, "imagen", "img/empty.webp"), "local_faltante_o_vacio")
        self.assertEqual(m.media_status(self.root, "video", "https://youtu.be/p20mQeIR4kg"), "youtube_formato_valido")
        self.assertEqual(m.media_status(self.root, "video", "https://www.youtube.com/watch?v=no"), "enlace_invalido")
        self.assertEqual(m.media_status(self.root, "imagen", "../secret.webp"), "enlace_invalido")
        self.assertEqual(m.media_status(self.root, "imagen", "ilustración de persona cansada"), "editorial_o_pendiente")
        self.assertEqual(m.media_status(self.root, "imagen", "https://example.org/a.png"), "externo_sin_verificar")

    def test_gallery_checks_each_local_file(self):
        (self.root / "img").mkdir()
        (self.root / "img/uno.webp").write_bytes(b"ok")
        external = "https://example.org/path,img/test.webp"
        row = {"imagen": "img/uno.webp, img/dos.webp", "imagen2": external}
        (self.root / m.PUBLICOS[0]).write_text(json.dumps([row]))
        result = m.media_audit(self.root)
        self.assertEqual(result["conteos"], {"local_valido": 1, "local_faltante_o_vacio": 1,
                                             "externo_sin_verificar": 1})
        self.assertEqual(result["hallazgos"][0]["ruta"], "img/dos.webp")

    def test_nested_fields(self):
        (self.root / m.PUBLICOS[0]).write_text(json.dumps([{"palabra":"a", "imagen":"img/missing.webp", "video":""}]))
        result = m.media_audit(self.root)
        self.assertEqual(result["conteos"], {"local_faltante_o_vacio":1, "pendiente":1})
        self.assertEqual(result["hallazgos"][0]["campo"], "/0/imagen")

if __name__ == "__main__":
    unittest.main()

