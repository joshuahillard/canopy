import json
import os
import shutil
import sys
import tempfile
import threading
import unittest
import uuid
from http.server import BaseHTTPRequestHandler, HTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tailer


hook_headers = []


def make_server():
    posts = []

    class H(BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers["Content-Length"]))
            posts.append((self.path, json.loads(body), self.headers.get("X-Agent-Host")))
            hook_headers.append(self.headers.get("X-Canopy-Hook-Token"))
            self.send_response(200)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def log_message(self, *a):
            pass

    srv = HTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, posts


def line(blocks, **extra):
    d = {"type": "assistant", "sessionId": "s1", "cwd": "C:/x", "timestamp": "2026-11-01T00:00:00Z",
         "message": {"content": blocks}}
    d.update(extra)
    return json.dumps(d) + "\n"


def text(t):
    return {"type": "text", "text": t}


class TailerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = os.path.join(tempfile.gettempdir(), "canopy-area2-scratch", "tailer-" + uuid.uuid4().hex)
        self.root = os.path.join(self.tmp, "projects")
        os.makedirs(os.path.join(self.root, "proj"))
        self.state = os.path.join(self.tmp, "state.json")
        self.srv, self.posts = make_server()
        self.url = f"http://127.0.0.1:{self.srv.server_port}"

    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def run_once(self, url=None):
        tailer.main(["--once", "--root", self.root, "--state", self.state, "--url", url or self.url])

    def append(self, rel, content):
        p = os.path.join(self.root, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "a", encoding="utf-8") as f:
            f.write(content)
        return p

    def test_first_run_skips_history_then_posts_new(self):
        self.append("proj/s1.jsonl", line([text("old")]))
        self.run_once()
        self.assertEqual(self.posts, [])
        self.append("proj/s1.jsonl", line([text("new")], agentId="a9"))
        self.run_once()
        self.assertEqual(len(self.posts), 1)
        path, ev, _ = self.posts[0]
        self.assertEqual(path, "/hooks/AssistantText")
        self.assertEqual(ev["text"], "new")
        self.assertEqual(ev["session_id"], "s1")
        self.assertEqual(ev["agent_id"], "a9")
        self.assertEqual(ev["cwd"], "C:/x")
        self.assertEqual(ev["ts_source"], "2026-11-01T00:00:00Z")
        self.assertEqual(ev["hook_event_name"], "AssistantText")

    def test_hook_header_file_is_sent_and_missing_file_is_not(self):
        self.run_once()
        hdr = os.path.join(self.tmp, "hook-header")
        with open(hdr, "w", encoding="utf-8") as f:
            f.write("X-Canopy-Hook-Token: abc123\n")
        hook_headers.clear()
        self.append("proj/s1.jsonl", line([text("a")]))
        tailer.main(["--once", "--root", self.root, "--state", self.state, "--url", self.url, "--hook-header", hdr])
        self.assertEqual(hook_headers, ["abc123"])
        hook_headers.clear()
        self.append("proj/s1.jsonl", line([text("b")]))
        tailer.main(["--once", "--root", self.root, "--state", self.state, "--url", self.url, "--hook-header", os.path.join(self.tmp, "none")])
        self.assertEqual(hook_headers, [None])

    def test_new_file_after_first_run_posted_from_start(self):
        self.run_once()
        self.append("proj/s2.jsonl", line([text("hello")], sessionId="s2"))
        self.run_once()
        self.assertEqual([p[1]["text"] for p in self.posts], ["hello"])

    def test_offsets_persist_across_runs(self):
        self.run_once()
        self.append("proj/s1.jsonl", line([text("a")]))
        self.run_once()
        self.run_once()
        self.assertEqual(len(self.posts), 1)
        self.append("proj/s1.jsonl", line([text("b")]))
        self.run_once()
        self.assertEqual([p[1]["text"] for p in self.posts], ["a", "b"])

    def test_subagent_folder_mapping(self):
        self.append("proj/parent1.jsonl", line([text("p")], sessionId="parent1"))
        self.run_once()
        self.append("proj/parent1/subagents/agent-abc.jsonl", line([text("sub")], sessionId="other"))
        self.run_once()
        ev = self.posts[0][1]
        self.assertEqual(ev["session_id"], "parent1")
        self.assertEqual(ev["agent_id"], "abc")

    def test_ignores_non_assistant_thinking_and_bad_lines(self):
        self.run_once()
        self.append("proj/s1.jsonl",
                    json.dumps({"type": "user", "message": {"content": "hi"}}) + "\n"
                    + "not json\n"
                    + line([{"type": "thinking", "thinking": "hm"}])
                    + line([{"type": "tool_use", "name": "Bash"}, text("x" * 3000)]))
        self.run_once()
        self.assertEqual(len(self.posts), 2)
        self.assertEqual(self.posts[0][1]["text"], "")
        self.assertEqual(len(self.posts[1][1]["text"]), 2000)

    def test_usage_is_posted_once_for_multiple_text_blocks(self):
        self.run_once()
        usage = {"input_tokens": 123, "output_tokens": 45,
                 "cache_read_input_tokens": 600, "cache_creation_input_tokens": 70}
        self.append("proj/s1.jsonl", line([], gitBranch="canopy-v1", message={
            "content": [text("one"), text("two")], "model": "claude-opus-5-5", "usage": usage}))
        self.run_once()
        self.assertEqual(len(self.posts), 1)
        ev = self.posts[0][1]
        self.assertEqual(ev["text"], "one\ntwo")
        self.assertEqual(ev["usage"], usage)
        self.assertEqual(ev["model"], "claude-opus-5-5")
        self.assertEqual(ev["git_branch"], "canopy-v1")

    def test_tool_only_subagent_line_preserves_usage(self):
        self.append("proj/parent1.jsonl", line([text("old")]))
        self.run_once()
        self.append("proj/parent1/subagents/agent-kid.jsonl", line([], message={
            "content": [{"type": "tool_use", "name": "Read"}],
            "model": "claude-haiku-5-5", "usage": {"output_tokens": 12}}))
        self.run_once()
        ev = self.posts[0][1]
        self.assertEqual(ev["agent_id"], "kid")
        self.assertEqual(ev["text"], "")
        self.assertEqual(ev["usage"], {"input_tokens": 0, "output_tokens": 12,
                                     "cache_read_input_tokens": 0, "cache_creation_input_tokens": 0})

    def test_separate_content_lines_and_reposts_keep_message_id_and_cache_durations(self):
        self.run_once()
        usage = {"input_tokens": 12, "output_tokens": 34,
                 "cache_read_input_tokens": 56, "cache_creation_input_tokens": 90,
                 "cache_creation": {"ephemeral_1h_input_tokens": 70, "ephemeral_5m_input_tokens": 20}}
        for block in [text("first"), {"type": "tool_use", "name": "Read"}]:
            self.append("proj/s1.jsonl", line([], message={
                "id": "msg-1", "content": [block], "model": "claude-opus-5-5", "usage": usage}))
        self.run_once()
        tailer.save_state(self.state, {})
        self.run_once()
        self.assertEqual(len(self.posts), 4)
        for _, ev, _ in self.posts:
            self.assertEqual(ev["message_id"], "msg-1")
            self.assertEqual(ev["usage"], usage)

    def test_synthetic_model_values_are_not_posted(self):
        self.run_once()
        for model in ["<synthetic>", "<other>", "claude-opus-5-5"]:
            self.append("proj/s1.jsonl", line([], message={"content": [text("hello")], "model": model}))
        self.run_once()
        self.assertEqual([p[1].get("model") for p in self.posts], [None, None, "claude-opus-5-5"])

    def test_baseline_inside_partial_line_still_posts_completed_record(self):
        full = line([text("split")])
        self.append("proj/s1.jsonl", full[:25])
        self.run_once()
        self.append("proj/s1.jsonl", full[25:])
        self.run_once()
        self.assertEqual([p[1]["text"] for p in self.posts], ["split"])

    def test_server_down_does_not_raise(self):
        self.run_once()
        self.append("proj/s1.jsonl", line([text("a")]))
        self.run_once(url="http://127.0.0.1:1")

    def test_lines_a_down_server_missed_are_sent_when_it_is_back(self):
        self.run_once()
        self.append("proj/s1.jsonl", line([text("a")]) + line([text("b")]))
        self.run_once(url="http://127.0.0.1:1")
        self.assertEqual(self.posts, [])
        self.run_once()
        self.assertEqual([p[1]["text"] for p in self.posts], ["a", "b"])
        self.run_once()
        self.assertEqual(len(self.posts), 2)

    def test_offsets_of_deleted_transcripts_are_dropped(self):
        self.append("proj/s1.jsonl", line([text("a")]))
        gone = self.append("proj/s2.jsonl", line([text("b")]))
        self.run_once()
        os.remove(gone)
        self.run_once()
        with open(self.state, encoding="utf-8") as f:
            self.assertEqual(list(json.load(f)), [os.path.join(self.root, "proj", "s1.jsonl")])

    def test_offsets_survive_a_folder_that_cannot_be_read_for_a_moment(self):
        path = self.append("proj/s1.jsonl", line([text("old")]))
        self.run_once()
        self.append("proj/s1.jsonl", line([text("a")]))
        real = os.scandir

        def denied(d):
            if os.path.abspath(d) == os.path.dirname(path):
                raise PermissionError(d)
            return real(d)

        tailer.os.scandir = denied
        try:
            self.run_once()
        finally:
            tailer.os.scandir = real
        self.run_once()
        self.assertEqual([p[1]["text"] for p in self.posts], ["a"])


class LoadStateTest(unittest.TestCase):
    def test_null_value_is_corrupt_state(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "state.json")
            with open(path, "w", encoding="utf-8") as f:
                json.dump({"a/b.jsonl": None}, f)
            self.assertEqual(tailer.load_state(path), ({}, False))


class EntrypointTest(unittest.TestCase):
    def events(self, extra):
        obj = {"type": "assistant", "sessionId": "s1", "message": {"id": "m", "content": [{"type": "text", "text": "hi"}]}}
        obj.update(extra)
        return tailer.build_events(json.dumps(obj), "/r/p/s1.jsonl", "/r")

    def test_entrypoint_carried(self):
        self.assertEqual(self.events({"entrypoint": "sdk-cli"})[0]["entrypoint"], "sdk-cli")
        self.assertEqual(self.events({"entrypoint": "cli"})[0]["entrypoint"], "cli")

    def test_entrypoint_missing(self):
        self.assertNotIn("entrypoint", self.events({})[0])


class PlatformTest(unittest.TestCase):
    def test_paths(self):
        no = lambda p: False
        self.assertEqual(tailer.data_dir("win32", {"LOCALAPPDATA": "C:\\L"}, "C:\\h", lambda p: p.endswith("AgentWatch")), "C:\\L\\AgentWatch")
        self.assertEqual(tailer.data_dir("win32", {"LOCALAPPDATA": "C:\\L"}, "C:\\h", lambda p: p.endswith(("CanopyData", "AgentWatch"))), "C:\\L\\CanopyData")
        self.assertEqual(tailer.data_dir("win32", {"LOCALAPPDATA": "C:\\L"}, "C:\\h", no), "C:\\L\\CanopyData")
        self.assertEqual(tailer.data_dir("darwin", {}, "/Users/j", no), "/Users/j/Library/Application Support/CanopyData")
        self.assertEqual(tailer.data_dir("darwin", {}, "/Users/j", lambda p: p.endswith("AgentWatch")), "/Users/j/Library/Application Support/AgentWatch")
        self.assertEqual(tailer.data_dir("darwin", {}, "/Users/j", lambda p: p.endswith(("CanopyData", "AgentWatch"))), "/Users/j/Library/Application Support/CanopyData")
        self.assertEqual(tailer.data_dir("linux", {}, "/h", no), "/h/.local/share/CanopyData")
        self.assertEqual(tailer.data_dir("linux", {"XDG_DATA_HOME": "/x"}, "/h", no), "/x/CanopyData")
        self.assertEqual(tailer.data_dir("linux", {"CANOPY_DATA_ROOT": "/r"}, "/h", no), "/r")

    def test_header_and_state_paths(self):
        ctx = dict(platform="darwin", env={}, home="/Users/j", exists=lambda p: False)
        self.assertEqual(tailer.default_hook_header(**ctx), "/Users/j/Library/Application Support/CanopyData/hook-header")
        self.assertEqual(tailer.default_state(**ctx), "/Users/j/Library/Application Support/CanopyData/tailer-state.json")
        w = dict(platform="win32", env={"LOCALAPPDATA": "C:\\L"}, home="C:\\h", exists=lambda p: p.endswith("AgentWatch"))
        self.assertEqual(tailer.default_hook_header(**w), "C:\\L\\AgentWatch\\hook-header")
        moved = dict(ctx, env={"CANOPY_SECRETS_DIR": "/s"})
        self.assertEqual(tailer.default_hook_header(**moved), "/s/hook-header")

    def test_transcript_root_follows_claude_config_dir(self):
        self.assertEqual(tailer.claude_projects({}, "/h"), os.path.join("/h", ".claude", "projects"))
        self.assertEqual(tailer.claude_projects({"CLAUDE_CONFIG_DIR": "/c"}, "/h"), os.path.join("/c", "projects"))
        self.assertEqual(tailer.claude_projects({"CLAUDE_CONFIG_DIR": "/c", "CLAUDE_PROJECTS": "/p"}, "/h"), "/p")

    def test_machine_name(self):
        self.assertEqual(tailer.machine_name("win32", {"COMPUTERNAME": "Main-PC"}, "x"), "MAIN-PC")
        self.assertEqual(tailer.machine_name("darwin", {"COMPUTERNAME": "ignored"}, "Joshs-MBP.local"), "JOSHS-MBP")
        self.assertEqual(tailer.machine_name("linux", {}, "box"), "BOX")


if __name__ == "__main__":
    unittest.main()
