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
INLINE_STYLE_BLOCK = re.compile(r"<style\b", re.I)
INLINE_STYLE_ATTR = re.compile(r"""\sstyle\s*=""", re.I)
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

    def test_templates_have_no_inline_styles(self):
        for path in TEMPLATES:
            text = path.read_text()
            self.assertIsNone(INLINE_STYLE_BLOCK.search(text), f"<style> element in {path.name}")
            self.assertIsNone(INLINE_STYLE_ATTR.search(text), f"style attribute in {path.name}")

    def test_scripts_do_not_write_inline_styles(self):
        # el.style.x = ... is allowed by the CSP, but a markup string with style="" or <style> is not.
        for path in SCRIPTS:
            text = path.read_text()
            self.assertIsNone(INLINE_STYLE_ATTR.search(text), f"style attribute in {path.name}")
            self.assertIsNone(INLINE_STYLE_BLOCK.search(text), f"<style> in {path.name}")

    def test_no_javascript_urls(self):
        for path in TEMPLATES + SCRIPTS:
            self.assertIsNone(JS_URL.search(path.read_text()), f"javascript: URL in {path.name}")

    def test_csp_does_not_allow_inline_or_eval_scripts(self):
        script_src = next(d for d in CONTENT_SECURITY_POLICY.split("; ") if d.startswith("script-src"))
        self.assertNotIn("'unsafe-inline'", script_src)
        self.assertNotIn("'unsafe-eval'", script_src)

    def test_csp_does_not_allow_inline_styles(self):
        style_src = next(d for d in CONTENT_SECURITY_POLICY.split("; ") if d.startswith("style-src"))
        self.assertNotIn("'unsafe-inline'", style_src)


if __name__ == "__main__":
    unittest.main()
