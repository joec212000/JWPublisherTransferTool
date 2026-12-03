"""Build the static site into dist/.

The templates contain no Jinja variables, so the static site is the HTML
pages plus the static/ folder. CloudFront serves /export, /import, /help and
/terms by rewriting them to export.html, import.html, help.html and terms.html.

The legal pages hold [[PLACEHOLDERS]] (operator name, contact email, governing
law, date). Running this script directly refuses to build while any remain, so
the deploy cannot publish them by accident.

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

PAGES = ("index.html", "export.html", "import.html", "help.html", "terms.html")
PLACEHOLDER = re.compile(r"\[\[[A-Z][A-Z ]+\]\]")

ASSET_URL = re.compile(r"""(/static/[\w./-]+\.(?:js|mjs|css))(?=["'\s)])""")


def short_hash(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:10]


def stamp(text: str, dist: Path) -> str:
    """Add ?v=<hash> to every /static asset URL in `text`."""

    def add(match: re.Match) -> str:
        url = match.group(1)
        return f"{url}?v={short_hash((dist / url.lstrip('/')).read_bytes())}"

    return ASSET_URL.sub(add, text)


def build(strict: bool = False) -> Path:
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir()
    shutil.copytree(STATIC, DIST / "static")

    # The pdf.js loader names the vendored library files, so stamp it first.
    loader = DIST / "static" / "pdfjs-loader.js"
    loader.write_text(stamp(loader.read_text(encoding="utf-8"), DIST), encoding="utf-8")

    unfilled: dict[str, set[str]] = {}
    for name in PAGES:
        text = (TEMPLATES / name).read_text(encoding="utf-8")
        if "{{" in text or "{%" in text:
            raise SystemExit(f"{name} uses Jinja syntax; it cannot be served statically.")
        found = set(PLACEHOLDER.findall(text))
        if found:
            unfilled[name] = found
        (DIST / name).write_text(stamp(text, DIST), encoding="utf-8")

    if strict and unfilled:
        lines = [f"  {name}: {', '.join(sorted(found))}" for name, found in sorted(unfilled.items())]
        raise SystemExit(
            "Fill in these placeholders before publishing (see README, 'Before you publish'):\n" + "\n".join(lines)
        )

    return DIST


if __name__ == "__main__":
    out = build(strict=True)
    print(f"Built static site in {out}")
