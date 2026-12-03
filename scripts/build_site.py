"""Build the static site into dist/.

The templates contain no Jinja variables, so the static site is the three
HTML pages plus the static/ folder. CloudFront serves /import and /help by
rewriting them to import.html and help.html.

Usage: python scripts/build_site.py
"""
from __future__ import annotations

import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEMPLATES = ROOT / "app" / "templates"
STATIC = ROOT / "static"
DIST = ROOT / "dist"


def build() -> Path:
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir()

    for name in ("index.html", "import.html", "help.html"):
        text = (TEMPLATES / name).read_text(encoding="utf-8")
        if "{{" in text or "{%" in text:
            raise SystemExit(f"{name} uses Jinja syntax; it cannot be served statically.")
        (DIST / name).write_text(text, encoding="utf-8")

    shutil.copytree(STATIC, DIST / "static")
    return DIST


if __name__ == "__main__":
    out = build()
    print(f"Built static site in {out}")
