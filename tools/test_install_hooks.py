import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

import install_hooks as ih

EXISTING = {
    "model": "opus",
    "hooks": {
        "PreToolUse": [{"matcher": "Bash", "hooks": [{"type": "command", "command": "guard.sh"}]}],
        "UserPromptSubmit": [{"hooks": [{"type": "command", "command": "log.sh"}]}],
    },
}


class InstallTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = Path(self._tmp.name)
        self.settings = self.dir / "settings.json"
        self.backups = self.dir / "backups"

    def run_cli(self, *extra):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = ih.main(["--settings", str(self.settings), "--backup-dir", str(self.backups), *extra])
        self.assertEqual(code, 0)
        return out.getvalue()

    def load(self):
        return json.loads(self.settings.read_text(encoding="utf-8"))

    def write(self, data):
        self.settings.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")

    def test_missing_file(self):
        self.run_cli()
        hooks = self.load()["hooks"]
        self.assertEqual(list(hooks), ih.EVENTS)
        self.assertEqual(hooks["Stop"], [ih.entry("http://MAIN-PC:8790", "Stop")])
        raw = self.settings.read_bytes()
        self.assertFalse(raw.startswith(b"\xef\xbb\xbf"))
        self.assertTrue(raw.endswith(b"\n"))

    def test_merge_keeps_existing(self):
        self.write(EXISTING)
        self.run_cli()
        data = self.load()
        self.assertEqual(data["model"], "opus")
        self.assertEqual(data["hooks"]["PreToolUse"][0], EXISTING["hooks"]["PreToolUse"][0])
        self.assertEqual(len(data["hooks"]["PreToolUse"]), 2)
        self.assertEqual(data["hooks"]["UserPromptSubmit"][0], EXISTING["hooks"]["UserPromptSubmit"][0])
        self.assertEqual(len(data["hooks"]["UserPromptSubmit"]), 2)

    def test_idempotent(self):
        self.write(EXISTING)
        self.run_cli()
        first = self.settings.read_bytes()
        self.assertIn("no changes", self.run_cli())
        self.assertEqual(self.settings.read_bytes(), first)

    def test_remove_restores_original(self):
        self.write(EXISTING)
        self.run_cli()
        self.run_cli("--remove")
        self.assertEqual(self.load(), EXISTING)

    def test_remove_from_fresh_drops_hooks(self):
        self.run_cli()
        self.run_cli("--remove")
        self.assertEqual(self.load(), {})

    def test_backup_has_original(self):
        self.write(EXISTING)
        original = self.settings.read_text(encoding="utf-8")
        out = self.run_cli()
        files = list(self.backups.glob("agent-watch-*/settings.json"))
        self.assertEqual(len(files), 1)
        self.assertEqual(files[0].read_text(encoding="utf-8"), original)
        self.assertIn(str(files[0]), out)

    def test_url_option(self):
        self.run_cli("--url", "http://example:9999")
        for event, items in self.load()["hooks"].items():
            self.assertEqual(items[0]["hooks"][0]["url"], f"http://example:9999/hooks/{event}")


if __name__ == "__main__":
    unittest.main()
