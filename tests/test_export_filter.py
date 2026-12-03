import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class ExportFilter(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node is not installed")
    def test_export_filter_rules(self):
        result = subprocess.run(
            ["node", str(ROOT / "tests" / "export_filter.test.js")],
            capture_output=True,
            text=True,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
