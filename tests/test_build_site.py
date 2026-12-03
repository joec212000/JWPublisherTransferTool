import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import build_site  # noqa: E402


class BuildSite(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dist = build_site.build()

    def test_compiled_css_is_linked_and_hashed(self):
        for name in ("index.html", "import.html", "help.html"):
            html = (self.dist / name).read_text()
            self.assertRegex(html, r'href="/static/tailwind\.css\?v=[0-9a-f]{10}"', name)
            self.assertNotIn("tailwind.js", html, name)

    def test_pages_and_assets_exist(self):
        for name in ("index.html", "import.html", "help.html"):
            self.assertTrue((self.dist / name).exists(), name)
        self.assertTrue((self.dist / "static" / "vendor" / "pdf.min.mjs").exists())

    def test_every_static_url_is_stamped_and_resolves(self):
        pattern = re.compile(r"/static/[\w./-]+\.(?:js|mjs|css)(\?v=[0-9a-f]{10})?")
        files = list(self.dist.glob("*.html")) + [self.dist / "static" / "pdfjs-loader.js"]
        for path in files:
            for match in pattern.finditer(path.read_text()):
                self.assertIsNotNone(match.group(1), f"{path.name}: {match.group(0)} has no ?v= hash")
                target = self.dist / match.group(0).split("?")[0].lstrip("/")
                self.assertTrue(target.exists(), f"{path.name} points at missing {target.name}")

    def test_stamp_changes_when_a_file_changes(self):
        a = build_site.short_hash(b"one")
        b = build_site.short_hash(b"two")
        self.assertNotEqual(a, b)


if __name__ == "__main__":
    unittest.main()
