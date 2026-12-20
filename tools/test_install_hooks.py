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
        self.assertTrue(any(ih.is_forest_context(k) for item in hooks["SessionStart"] for k in item["hooks"]))
        raw = self.settings.read_bytes()
        self.assertFalse(raw.startswith(b"\xef\xbb\xbf"))
        self.assertTrue(raw.endswith(b"\n"))

    def test_notification_event_registered(self):
        self.assertEqual(len(ih.EVENTS), 10)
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
        files = list(self.backups.glob("canopy-*/settings.json"))
        self.assertEqual(len(files), 1)
        self.assertEqual(files[0].read_text(encoding="utf-8"), original)
        self.assertIn(str(files[0]), out)

    def test_url_option(self):
        self.run_cli("--url", "http://example:9999")
        for event, items in self.load()["hooks"].items():
            self.assertTrue(items[0]["hooks"][0]["command"].endswith(f"http://example:9999/hooks/{event}"))
        sess = self.load()["hooks"]["SessionStart"]
        tc = next(k for item in sess for k in item["hooks"] if ih.is_forest_context(k))
        self.assertIn('http://example:9999"', tc["command"])

    def test_command_form(self):
        c = ih.child("http://localhost:8790", "Stop", platform="win32", env={"LOCALAPPDATA": "C:\L"}, exists=lambda p: p.endswith("AgentWatch"))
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
            if e == "SessionStart":
                self.assertEqual(items[0], ih.entry("http://localhost:8790", e))
                self.assertEqual(items[1], {"hooks": [ih.forest_context_child("http://localhost:8790")]})
            else:
                self.assertEqual(items, [ih.entry("http://localhost:8790", e)])

    def test_old_header_path_entry_replaced(self):
        # Old installs: entries pointing at the AgentWatch header file are replaced by URL.
        old_cmd = ('curl.exe -s -m 2 -o /dev/null -X POST -H "Content-Type: application/json" '
                   '-H "X-Agent-Host: $COMPUTERNAME" -H @"$LOCALAPPDATA/AgentWatch/hook-header" --data-binary @- http://localhost:8790/hooks/Stop')
        old = {"hooks": {"Stop": [{"hooks": [{"type": "command", "async": True, "timeout": 5, "command": old_cmd}]}]}}
        self.write(old)
        self.run_cli()
        self.assertEqual(self.load()["hooks"]["Stop"], [ih.entry("http://localhost:8790", "Stop")])

    def test_new_url_replaces_hooks_for_the_old_server_and_remove_finds_any(self):
        self.write(EXISTING)
        self.run_cli()
        self.run_cli("--url", "http://other-pc:9000")
        for event, items in self.load()["hooks"].items():
            ours = [k for item in items for k in item["hooks"] if "/hooks/" in k["command"]]
            self.assertEqual(len(ours), 1, event)
            self.assertTrue(ours[0]["command"].endswith(f"http://other-pc:9000/hooks/{event}"))
        self.run_cli("--remove")
        self.assertEqual(self.load(), EXISTING)

    def test_server_path_prefix_is_ours(self):
        self.write(EXISTING)
        self.run_cli("--url", "https://host/canopy")
        self.run_cli("--url", "https://host/canopy")
        for event, items in self.load()["hooks"].items():
            ours = [k for item in items for k in item["hooks"] if "/hooks/" in k["command"]]
            self.assertEqual(len(ours), 1, event)
        self.run_cli("--remove")
        self.assertEqual(self.load(), EXISTING)

    def test_backup_unique_same_second(self):
        self.write(EXISTING)
        self.run_cli()
        self.run_cli("--remove")
        self.run_cli()
        files = list(self.backups.glob("canopy-*/settings.json"))
        self.assertEqual(len(files), 3)


class PlatformTest(unittest.TestCase):
    URL = "http://localhost:8790"
    WIN = dict(platform="win32", env={"LOCALAPPDATA": "C:\\Users\\j\\AppData\\Local", "COMPUTERNAME": "main-pc"},
               home="C:\\Users\\j", hostname="x")

    def test_windows_legacy_command_unchanged(self):
        c = ih.child(self.URL, "Stop", exists=lambda p: p.endswith("AgentWatch"), **self.WIN)["command"]
        self.assertEqual(c, 'curl.exe -s -m 2 -o /dev/null -X POST -H "Content-Type: application/json" '
                            '-H "X-Agent-Host: $COMPUTERNAME" -H @"$LOCALAPPDATA/AgentWatch/hook-header" '
                            '--data-binary @- http://localhost:8790/hooks/Stop')

    def test_windows_new_install_uses_canopy(self):
        c = ih.child(self.URL, "Stop", exists=lambda p: False, **self.WIN)["command"]
        self.assertIn('@"$LOCALAPPDATA/CanopyData/hook-header"', c)

    def test_mac_command(self):
        c = ih.child(self.URL, "Stop", platform="darwin", env={}, home="/Users/j", hostname="Joshs-MBP.local",
                     exists=lambda p: False)["command"]
        self.assertEqual(c, 'curl -s -m 2 -o /dev/null -X POST -H "Content-Type: application/json" '
                            '-H "X-Agent-Host: JOSHS-MBP" -H @"/Users/j/Library/Application Support/CanopyData/hook-header" '
                            '--data-binary @- http://localhost:8790/hooks/Stop')

    def test_mac_legacy_dir(self):
        c = ih.child(self.URL, "Stop", platform="darwin", env={}, home="/Users/j", hostname="m",
                     exists=lambda p: p.endswith("/AgentWatch"))["command"]
        self.assertIn("Application Support/AgentWatch/hook-header", c)

    def test_existing_canopydata_wins_over_legacy_agentwatch(self):
        c = ih.child(self.URL, "Stop", platform="win32", env={"LOCALAPPDATA": "C:\\L"}, home="C:\\h",
                     hostname="m", exists=lambda p: p.endswith(("CanopyData", "AgentWatch")))["command"]
        self.assertIn('@"$LOCALAPPDATA/CanopyData/hook-header"', c)

    def test_linux_xdg_and_default(self):
        kw = dict(platform="linux", hostname="box", exists=lambda p: False)
        a = ih.child(self.URL, "Stop", env={"XDG_DATA_HOME": "/x/data"}, home="/home/j", **kw)["command"]
        self.assertIn('@"/x/data/CanopyData/hook-header"', a)
        self.assertIn("X-Agent-Host: BOX", a)
        b = ih.child(self.URL, "Stop", env={}, home="/home/j", **kw)["command"]
        self.assertIn('@"/home/j/.local/share/CanopyData/hook-header"', b)

    def test_secrets_dir_holds_the_header(self):
        c = ih.child(self.URL, "Stop", platform="linux", env={"CANOPY_SECRETS_DIR": "/s"}, home="/h", hostname="b")["command"]
        self.assertIn('@"/s/hook-header"', c)
        w = dict(self.WIN, env={**self.WIN["env"], "CANOPY_SECRETS_DIR": "D:\keys"})
        self.assertIn('@"D:/keys/hook-header"', ih.child(self.URL, "Stop", exists=lambda p: False, **w)["command"])

    def test_data_root_override(self):
        c = ih.child(self.URL, "Stop", platform="linux", env={"CANOPY_DATA_ROOT": "/r/d"}, home="/h", hostname="b")["command"]
        self.assertIn('@"/r/d/hook-header"', c)
        w = dict(self.WIN, env={**self.WIN["env"], "CANOPY_DATA_ROOT": "D:\\data"})
        self.assertIn('@"D:/data/hook-header"', ih.child(self.URL, "Stop", **w)["command"])


class CheckRepairTest(unittest.TestCase):
    CTX = dict(platform="linux", env={}, home="/h", hostname="box", exists=lambda p: False)

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = Path(self._tmp.name)
        self.settings = self.dir / "settings.json"

    def run_cli(self, *extra):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = ih.main(["--settings", str(self.settings), "--backup-dir", str(self.dir / "bk"), *extra], **self.CTX)
        return code, out.getvalue()

    def test_check_missing_writes_nothing(self):
        code, out = self.run_cli("--check")
        self.assertEqual(code, 1)
        self.assertEqual(json.loads(out), {"ok": False, "missing": ih.EVENTS, "stale": []})
        self.assertFalse(self.settings.exists())

    def test_repair_then_check_ok(self):
        self.settings.write_text(json.dumps(EXISTING), encoding="utf-8")
        code, out = self.run_cli("--repair")
        self.assertEqual(code, 0)
        self.assertEqual(len(json.loads(out)["changed"]), 11)
        self.assertTrue(list((self.dir / "bk").glob("*/settings.json")))
        self.assertEqual(self.run_cli("--check")[0], 0)
        self.assertEqual(json.loads(self.run_cli("--repair")[1]), {"ok": True, "changed": []})
        self.assertIn("guard.sh", self.settings.read_text(encoding="utf-8"))

    def test_settings_default_follows_claude_config_dir(self):
        ctx = dict(self.CTX, env={"CLAUDE_CONFIG_DIR": str(self.dir / "claude")})
        with contextlib.redirect_stdout(io.StringIO()):
            ih.main(["--repair", "--backup-dir", str(self.dir / "bk")], **ctx)
        self.assertIn("SessionStart", json.loads((self.dir / "claude" / "settings.json").read_text(encoding="utf-8"))["hooks"])

    def test_stale_detected_and_repaired(self):
        self.run_cli("--repair")
        data = json.loads(self.settings.read_text(encoding="utf-8"))
        data["hooks"]["Stop"][0]["hooks"][0]["command"] = "curl.exe old http://localhost:8790/hooks/Stop"
        self.settings.write_text(json.dumps(data), encoding="utf-8")
        code, out = self.run_cli("--check")
        self.assertEqual((code, json.loads(out)["stale"]), (1, ["Stop"]))
        self.assertEqual(json.loads(self.run_cli("--repair")[1])["changed"], ["updated Stop"])
        self.assertEqual(self.run_cli("--check")[0], 0)


class TeamContextTest(unittest.TestCase):
    def test_forest_context_child_idempotent(self):
        data = {"hooks": {}}
        self.assertTrue(ih.apply(data, "http://localhost:8790", False))
        first = json.loads(json.dumps(data))
        self.assertEqual(ih.apply(data, "http://localhost:8790", False), [])
        self.assertEqual(data, first)

    def test_forest_context_uses_python3_off_windows(self):
        self.assertTrue(ih.forest_context_child(platform="darwin")["command"].startswith("python3 -I "))
        self.assertTrue(ih.forest_context_child(platform="linux")["command"].startswith("python3 -I "))
        self.assertTrue(ih.forest_context_child(platform="win32")["command"].startswith("python.exe -I "))

    def test_remove_strips_forest_context(self):
        data = {"hooks": {}}
        ih.apply(data, "http://localhost:8790", False)
        ih.apply(data, "http://localhost:8790", True)
        self.assertEqual(data, {})


class RobustnessTest(unittest.TestCase):
    URL = "http://localhost:8790"

    def test_non_dict_session_start_item_does_not_abort_forest_install(self):
        data = {"hooks": {"SessionStart": ["x"]}}
        ih.apply(data, self.URL, False)
        items = data["hooks"]["SessionStart"]
        self.assertIn("x", items)
        self.assertTrue(any(isinstance(i, dict) and any(ih.is_forest_context(k) for k in i.get("hooks", []))
                            for i in items))

    def test_null_event_value_apply_and_check(self):
        data = {"hooks": {"Stop": None}}
        ih.apply(data, self.URL, False)
        self.assertEqual(len(data["hooks"]["Stop"]), 1)
        data = {"hooks": {"Stop": None}}
        ih.apply(data, self.URL, True)
        self.assertEqual(data, {"hooks": {"Stop": None}})
        missing, _ = ih.check({"hooks": {"Stop": None}}, self.URL)
        self.assertIn("Stop", missing)

    def test_malformed_event_value_is_left_unchanged(self):
        data = {"hooks": {"Stop": "x", "SessionStart": {"a": 1}}}
        ih.apply(data, self.URL, False)
        self.assertEqual(data["hooks"]["Stop"], "x")
        self.assertEqual(data["hooks"]["SessionStart"], {"a": 1})
        self.assertIs(ih.ensure_forest_context(data["hooks"], False, self.URL), False)
        self.assertEqual(data["hooks"]["SessionStart"], {"a": 1})

    def test_bad_settings_file_returns_2_and_stays_unchanged(self):
        with tempfile.TemporaryDirectory() as d:
            for name, text in (("root", "[]\n"), ("bad", "{not json")):
                path = Path(d) / f"{name}.json"
                path.write_text(text, encoding="utf-8")
                backups = Path(d) / "backups"
                for extra in ([], ["--check"]):
                    err = io.StringIO()
                    with contextlib.redirect_stderr(err), contextlib.redirect_stdout(io.StringIO()):
                        code = ih.main(["--settings", str(path), "--backup-dir", str(backups), *extra])
                    self.assertEqual(code, 2)
                    self.assertEqual(len(err.getvalue().strip().splitlines()), 1)
                    self.assertEqual(path.read_text(encoding="utf-8"), text)
                self.assertFalse(backups.exists())


if __name__ == "__main__":
    unittest.main()
