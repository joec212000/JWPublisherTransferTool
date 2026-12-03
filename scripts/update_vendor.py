"""Copy third-party browser libraries from vendor/node_modules into static/vendor.

Versions are pinned in vendor/package.json (Dependabot watches that file).

    cd vendor && npm ci --ignore-scripts && cd ..
    python scripts/update_vendor.py

Also writes static/vendor/SHA256SUMS. tests/test_vendor_integrity.py fails if a
vendored file is edited or replaced without regenerating it.
"""
from __future__ import annotations

import hashlib
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODULES = ROOT / "vendor" / "node_modules"
DEST = ROOT / "static" / "vendor"

# (source inside node_modules, file name in static/vendor)
COPIES = [
    ("jspdf/dist/jspdf.umd.min.js", "jspdf.umd.min.js"),
    ("jspdf/LICENSE", "LICENSE.jspdf"),
    # The legacy build runs on older browsers (Safari, older Chrome and Edge).
    ("pdfjs-dist/legacy/build/pdf.min.mjs", "pdf.min.mjs"),
    ("pdfjs-dist/legacy/build/pdf.worker.min.mjs", "pdf.worker.min.mjs"),
    ("pdfjs-dist/LICENSE", "LICENSE.pdfjs"),
    # Tailwind is a build tool: only the compiled CSS ships, but its license is shown on /terms.
    ("tailwindcss/LICENSE", "LICENSE.tailwind"),
]

# Nothing is vendored by hand any more. Add names here only if that changes.
UNMANAGED: list[str] = []


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> int:
    if not MODULES.exists():
        print("Run `npm ci --ignore-scripts` in vendor/ first.", file=sys.stderr)
        return 1

    for source, name in COPIES:
        src = MODULES / source
        if not src.exists():
            print(f"Missing {src}", file=sys.stderr)
            return 1
        shutil.copyfile(src, DEST / name)

    names = sorted([name for _, name in COPIES] + UNMANAGED)
    lines = [f"{sha256(DEST / name)}  {name}" for name in names]
    (DEST / "SHA256SUMS").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
