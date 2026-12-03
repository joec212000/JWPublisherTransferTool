"""The CSP does not allow inline scripts, so pages must not contain any.

If one slips in, the page silently stops working in browsers. This test
catches it in CI first, and keeps file-derived values out of event handlers.
"""
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.main import CONTENT_SECURITY_POLICY  # noqa: E402

TEMPLATES = sorted((ROOT / "app" / "templates").glob("*.html"))
SCRIPTS = sorted((ROOT / "static").glob("*.js"))  # excludes static/vendor

INLINE_SCRIPT = re.compile(r"<script(?![^>]*\bsrc=)[^>]*>", re.I)
INLINE_HANDLER = re.compile(r"\son(click|input|change|submit|load|error|focus|blur|key\w*|mouse\w*|drag\w*|drop)\s*=", re.I)
JS_URL = re.compile(r"""(?:href|src|action)\s*=\s*["']?\s*javascript:""", re.I)


class NoInlineCode(unittest.TestCase):
    def test_templates_have_no_inline_script_blocks(self):
        for path in TEMPLATES:
            self.assertIsNone(INLINE_SCRIPT.search(path.read_text()), f"inline <script> in {path.name}")

    def test_templates_have_no_inline_event_handlers(self):
        for path in TEMPLATES:
            self.assertIsNone(INLINE_HANDLER.search(path.read_text()), f"inline handler in {path.name}")

    def test_scripts_do_not_build_inline_event_handlers(self):
        for path in SCRIPTS:
            self.assertIsNone(INLINE_HANDLER.search(path.read_text()), f"inline handler in {path.name}")

    def test_no_javascript_urls(self):
        for path in TEMPLATES + SCRIPTS:
            self.assertIsNone(JS_URL.search(path.read_text()), f"javascript: URL in {path.name}")

    def test_csp_does_not_allow_inline_or_eval_scripts(self):
        script_src = next(d for d in CONTENT_SECURITY_POLICY.split("; ") if d.startswith("script-src"))
        self.assertNotIn("'unsafe-inline'", script_src)
        self.assertNotIn("'unsafe-eval'", script_src)


if __name__ == "__main__":
    unittest.main()
