import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))

import export_security_headers  # noqa: E402


class SecurityHeadersSync(unittest.TestCase):
    def test_infra_headers_match_app(self):
        current = export_security_headers.OUT.read_text(encoding="utf-8")
        self.assertEqual(
            current,
            export_security_headers.render(),
            "infra/security-headers.json is stale. "
            "Run: python scripts/export_security_headers.py",
        )

    def test_no_unsafe_eval(self):
        self.assertNotIn("unsafe-eval", export_security_headers.render())


if __name__ == "__main__":
    unittest.main()
