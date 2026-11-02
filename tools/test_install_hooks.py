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
        self.assertEqual(hooks["Stop"], [ih.entry("http://localhost:8790", "Stop")])
        raw = self.settings.read_bytes()
        self.assertFalse(raw.startswith(b"\xef\xbb\xbf"))
        self.assertTrue(raw.endswith(b"\n"))

    def test_notification_event_registered(self):
        self.assertEqual(len(ih.EVENTS), 9)
        self.run_cli()
        hooks = self.load()["hooks"]
        self.assertIn("Notification", hooks)
        self.assertTrue(hooks["Notification"][0]["hooks"][0]["command"].endswith("/hooks/Notification"))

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
            self.assertTrue(items[0]["hooks"][0]["command"].endswith(f"http://example:9999/hooks/{event}"))

    def test_command_form(self):
        c = ih.child("http://localhost:8790", "Stop")
        self.assertEqual(c, {"type": "command", "async": True, "timeout": 5, "command":
            'curl.exe -s -m 2 -o /dev/null -X POST -H "Content-Type: application/json" '
            '-H "X-Agent-Host: $COMPUTERNAME" -H @"$LOCALAPPDATA/AgentWatch/hook-header" --data-binary @- http://localhost:8790/hooks/Stop'})

    SIBLING = {"hooks": {"PreToolUse": [{"matcher": "Bash", "hooks": [
        {"type": "command", "command": "guard.sh"},
        {"type": "http", "url": "http://localhost:8790/hooks/PreToolUse"}]}]}}

    def test_sibling_kept_on_install(self):
        self.write(self.SIBLING)
        self.run_cli()
        group = self.load()["hooks"]["PreToolUse"]
        self.assertEqual(len(group), 1)
        self.assertEqual(group[0]["matcher"], "Bash")
        self.assertEqual(group[0]["hooks"], [{"type": "command", "command": "guard.sh"},
                                             ih.child("http://localhost:8790", "PreToolUse")])

    def test_sibling_kept_on_remove(self):
        self.write(self.SIBLING)
        self.run_cli("--remove")
        self.assertEqual(self.load()["hooks"]["PreToolUse"],
                         [{"matcher": "Bash", "hooks": [{"type": "command", "command": "guard.sh"}]}])
        self.run_cli()
        self.run_cli("--remove")
        self.assertEqual(self.load()["hooks"]["PreToolUse"][0]["hooks"], [{"type": "command", "command": "guard.sh"}])

    def test_old_http_replaced(self):
        old = {"hooks": {e: [{"hooks": [{"type": "http", "url": f"http://localhost:8790/hooks/{e}", "timeout": 2}]}]
                         for e in ih.EVENTS}}
        self.write(old)
        self.run_cli()
        for e, items in self.load()["hooks"].items():
            self.assertEqual(items, [ih.entry("http://localhost:8790", e)])

    def test_backup_unique_same_second(self):
        self.write(EXISTING)
        self.run_cli()
        self.run_cli("--remove")
        self.run_cli()
        files = list(self.backups.glob("agent-watch-*/settings.json"))
        self.assertEqual(len(files), 3)


if __name__ == "__main__":
    unittest.main()
