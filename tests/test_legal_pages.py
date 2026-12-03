"""Keeps the legal pages, the terms gate and the privacy promises in step.

The Privacy Notice says the pages use no cookies, no local storage and make no
network requests, and that the only thing kept is one session-storage flag.
These tests fail if the code stops matching those words.
"""
import re
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import build_site  # noqa: E402

TEMPLATES = ROOT / "app" / "templates"
STATIC = ROOT / "static"


def page(name):
    return (TEMPLATES / name).read_text()


class TermsGate(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node is not installed")
    def test_gate_rules(self):
        result = subprocess.run(
            ["node", str(ROOT / "tests" / "terms_gate.test.js")], capture_output=True, text=True
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_tool_pages_require_acceptance_before_anything_else_loads(self):
        for name in ("export.html", "import.html"):
            html = page(name)
            self.assertIn('data-terms-gate="required"', html, name)
            gate = html.find('<script src="/static/terms-gate.js')
            self.assertGreater(gate, -1, f"{name}: terms-gate.js is not loaded")
            self.assertLess(gate, html.index("</head>"), f"{name}: gate script must be in <head>")
            scripts = [m.start() for m in re.finditer(r"<script[^>]+src=", html)]
            self.assertEqual(min(scripts), gate, f"{name}: the gate must be the first script")

    def test_public_pages_are_not_gated(self):
        for name in ("index.html", "help.html", "terms.html"):
            self.assertNotIn('data-terms-gate="required"', page(name), name)

    def test_landing_page_asks_for_acceptance_and_starts_disabled(self):
        html = page("index.html")
        self.assertIn('id="terms-agree"', html)
        for target in ("/export", "/import"):
            self.assertRegex(html, rf'data-href="{target}"[^>]*\bdisabled\b', target)
        self.assertIn('href="/terms"', html)
        self.assertIn('href="/terms#privacy"', html)
        self.assertIn("not made by, affiliated with, or endorsed by", html)

    def test_every_page_links_to_the_terms(self):
        for name in ("index.html", "export.html", "import.html", "help.html"):
            self.assertIn('href="/terms', page(name), name)

    def test_terms_page_has_the_three_parts_and_the_key_clauses(self):
        html = page("terms.html")
        for anchor in ("terms", "privacy", "notices"):
            self.assertIn(f'id="{anchor}"', html)
        for phrase in ("as is", "limited to US$100", "not made, sponsored, approved or endorsed", "session storage",
                       "MIT License", "LICENSE.jspdf", "LICENSE.pdfjs", "LICENSE.tailwind"):
            self.assertIn(phrase.lower(), html.lower(), phrase)

    def test_license_files_the_notices_page_links_to_exist(self):
        for name in ("LICENSE.jspdf", "LICENSE.pdfjs", "LICENSE.tailwind"):
            self.assertTrue((STATIC / "vendor" / name).is_file(), name)
        self.assertIn("MIT License", (ROOT / "LICENSE").read_text())


class PrivacyPromises(unittest.TestCase):
    """The notice promises no cookies, no local storage and no network requests."""

    SCRIPTS = sorted(STATIC.glob("*.js"))  # excludes static/vendor
    FORBIDDEN = [
        r"\bdocument\.cookie\b", r"\blocalStorage\b", r"\bindexedDB\b", r"\bcaches\b\.",
        r"\bfetch\s*\(", r"\bXMLHttpRequest\b", r"\bsendBeacon\b", r"\bWebSocket\b", r"\bEventSource\b",
        r"\bnew\s+Image\s*\(", r"\bimportScripts\b",
    ]

    def test_scripts_use_no_cookies_local_storage_or_network(self):
        for path in self.SCRIPTS:
            text = path.read_text()
            for pattern in self.FORBIDDEN:
                self.assertIsNone(re.search(pattern, text), f"{path.name} matches {pattern}")

    def test_session_storage_is_used_only_by_the_terms_gate(self):
        users = sorted(p.name for p in self.SCRIPTS if "sessionStorage" in p.read_text())
        self.assertEqual(users, ["landing.js", "terms-gate.js"])

    def test_pages_load_nothing_from_other_hosts(self):
        for path in sorted(TEMPLATES.glob("*.html")):
            for match in re.finditer(r'<(?:script|link|img|iframe)[^>]+(?:src|href)="(https?:)?//[^"]+"', path.read_text()):
                tag = match.group(0)
                self.assertNotIn("stylesheet", tag, f"{path.name}: {tag}")
                self.assertNotRegex(tag, r"^<(script|img|iframe)", f"{path.name}: {tag}")


class Placeholders(unittest.TestCase):
    def test_detector_finds_unfilled_placeholders(self):
        found = build_site.PLACEHOLDER.findall("a [[CONTACT EMAIL]] b [[DATE]] c [x] d [[not caps]]")
        self.assertEqual(found, ["[[CONTACT EMAIL]]", "[[DATE]]"])

    def test_every_placeholder_is_highlighted_so_it_cannot_be_missed(self):
        html = page("terms.html")
        for token in set(build_site.PLACEHOLDER.findall(html)):
            self.assertRegex(html, rf"<mark>{re.escape(token)}</mark>", token)

    def test_publishing_is_refused_while_placeholders_remain(self):
        if not build_site.PLACEHOLDER.search(page("terms.html")):
            self.skipTest("all placeholders have been filled in")
        with self.assertRaises(SystemExit) as raised:
            build_site.build(strict=True)
        self.assertIn("placeholders", str(raised.exception))


if __name__ == "__main__":
    unittest.main()
