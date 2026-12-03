"""Compile Tailwind CSS into static/tailwind.css.

The pages used to load Tailwind's runtime (a 450 KB script that builds styles in
the browser and injects a <style> element). A compiled file lets the Content
Security Policy drop 'unsafe-inline' for styles.

    cd vendor && npm ci --ignore-scripts && cd ..
    python scripts/build_css.py

Commit static/tailwind.css. CI rebuilds it and fails if the committed copy is stale.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BIN = ROOT / "vendor" / "node_modules" / ".bin" / "tailwindcss"


def main() -> int:
    if not BIN.exists():
        print("Run `npm ci --ignore-scripts` in vendor/ first.", file=sys.stderr)
        return 1
    result = subprocess.run(
        [
            str(BIN),
            "--config", "styles/tailwind.config.js",
            "--input", "styles/input.css",
            "--output", "static/tailwind.css",
            "--minify",
        ],
        cwd=ROOT,
    )
    return result.returncode


if __name__ == "__main__":
    raise SystemExit(main())
