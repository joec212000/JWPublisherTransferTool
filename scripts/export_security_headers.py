"""Write app.main.SECURITY_HEADERS to infra/security-headers.json.

The CDK stack reads that file so CloudFront sends exactly the headers the
local app does. tests/test_security_headers_sync.py fails if the file is stale.

Usage: python scripts/export_security_headers.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.main import SECURITY_HEADERS  # noqa: E402

OUT = ROOT / "infra" / "security-headers.json"


def render() -> str:
    return json.dumps(SECURITY_HEADERS, indent=2, sort_keys=True) + "\n"


if __name__ == "__main__":
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(render(), encoding="utf-8")
    print(f"Wrote {OUT}")
