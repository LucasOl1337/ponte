"""Regression guard: no Python file in the repository may contain a silent `except: pass`."""
import ast
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parent.parent.parent
SCAN_DIRS = ('backend', 'desktop', 'android', 'tools')


class NoSilentExceptTest(unittest.TestCase):
    def test_zero_silent_except_pass(self):
        offenders = []
        for folder in SCAN_DIRS:
            base = ROOT / folder
            if not base.is_dir():
                continue
            for path in sorted(base.rglob('*.py')):
                if '__pycache__' in path.parts or '.work' in path.parts:
                    continue
                source = path.read_text(encoding='utf-8')
                tree = ast.parse(source, filename=str(path))
                for node in ast.walk(tree):
                    if isinstance(node, ast.ExceptHandler):
                        if len(node.body) == 1 and isinstance(node.body[0], ast.Pass):
                            offenders.append(f'{path.relative_to(ROOT)}:{node.lineno}')
        self.assertEqual(offenders, [], f'Silent except:pass found: {offenders}')


if __name__ == '__main__':
    unittest.main()
