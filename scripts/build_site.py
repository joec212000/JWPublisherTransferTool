"""Build the static site into dist/.

The templates contain no Jinja variables, so the static site is the three
HTML pages plus the static/ folder. CloudFront serves /import and /help by
rewriting them to import.html and help.html.

Every /static/... URL in the pages (and inside the pdf.js loader) gets a
?v=<content hash>, so a visitor never runs an old script against a new
library after a deploy.

Usage: python scripts/build_site.py
"""
from __future__ import annotations

import hashlib
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEMPLATES = ROOT / "app" / "templates"
STATIC = ROOT / "static"
DIST = ROOT / "dist"

ASSET_URL = re.compile(r"""(/static/[\w./-]+\.(?:js|mjs|css))(?=["'\s)])""")


def short_hash(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:10]


def stamp(text: str, dist: Path) -> str:
    """Add ?v=<hash> to every /static asset URL in `text`."""

    def add(match: re.Match) -> str:
        url = match.group(1)
        return f"{url}?v={short_hash((dist / url.lstrip('/')).read_bytes())}"

    return ASSET_URL.sub(add, text)


def build() -> Path:
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir()
    shutil.copytree(STATIC, DIST / "static")

    # The pdf.js loader names the vendored library files, so stamp it first.
    loader = DIST / "static" / "pdfjs-loader.js"
    loader.write_text(stamp(loader.read_text(encoding="utf-8"), DIST), encoding="utf-8")

    for name in ("index.html", "import.html", "help.html"):
        text = (TEMPLATES / name).read_text(encoding="utf-8")
        if "{{" in text or "{%" in text:
            raise SystemExit(f"{name} uses Jinja syntax; it cannot be served statically.")
        (DIST / name).write_text(stamp(text, DIST), encoding="utf-8")

    return DIST


if __name__ == "__main__":
    out = build()
    print(f"Built static site in {out}")
