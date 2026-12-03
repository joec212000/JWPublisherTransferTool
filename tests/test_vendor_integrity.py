"""Vendored libraries must match the recorded checksums and the pinned versions."""
import hashlib
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VENDOR = ROOT / "static" / "vendor"


class VendorIntegrity(unittest.TestCase):
    def test_checksums_match(self):
        lines = (VENDOR / "SHA256SUMS").read_text().strip().splitlines()
        self.assertTrue(lines)
        listed = set()
        for line in lines:
            digest, name = line.split("  ", 1)
            listed.add(name)
            actual = hashlib.sha256((VENDOR / name).read_bytes()).hexdigest()
            self.assertEqual(actual, digest, f"{name} changed. Run scripts/update_vendor.py")
        on_disk = {p.name for p in VENDOR.iterdir() if p.name != "SHA256SUMS"}
        self.assertEqual(on_disk, listed, "static/vendor has files that are not in SHA256SUMS")

    def test_pinned_versions_are_exact(self):
        deps = json.loads((ROOT / "vendor" / "package.json").read_text())["dependencies"]
        for name, version in deps.items():
            self.assertRegex(version, r"^\d+\.\d+\.\d+$", f"{name} must be pinned to an exact version")

    def test_vendored_versions_match_pins(self):
        deps = json.loads((ROOT / "vendor" / "package.json").read_text())["dependencies"]
        jspdf = (VENDOR / "jspdf.umd.min.js").read_text(errors="ignore")[:400]
        self.assertIn(f"Version {deps['jspdf']}", jspdf)
        pdfjs = (VENDOR / "pdf.min.mjs").read_text(errors="ignore")
        self.assertIn(deps["pdfjs-dist"], pdfjs)

    def test_pages_load_no_script_or_style_from_another_host(self):
        pattern = re.compile(r"<(?:script|link)\b[^>]*\b(?:src|href)\s*=\s*[\"']?(?:https?:)?//", re.I)
        for path in (ROOT / "app" / "templates").glob("*.html"):
            self.assertIsNone(pattern.search(path.read_text()), f"{path.name} loads something from another host")


if __name__ == "__main__":
    unittest.main()
