"""Tail Claude Code transcripts and post assistant text to the Canopy server."""
import argparse
import json
import os
import re
import socket
import sys
import time
import urllib.request

MAX_TEXT = 2000


def data_dir(platform=None, env=None, home=None, exists=None):
    """Same rules as server/platform.mjs dataRoot."""
    platform = platform or sys.platform
    env = os.environ if env is None else env
    home = home or os.path.expanduser("~")
    exists = exists or os.path.exists
    if env.get("CANOPY_DATA_ROOT"):
        return env["CANOPY_DATA_ROOT"]
    if platform == "win32":
        base, sep = env.get("LOCALAPPDATA") or home.rstrip("\\/") + "\\AppData\\Local", "\\"
    elif platform == "darwin":
        base, sep = home.rstrip("/") + "/Library/Application Support", "/"
    else:
        base, sep = env.get("XDG_DATA_HOME") or home.rstrip("/") + "/.local/share", "/"
    # Old installs: an existing AgentWatch folder keeps being used.
    legacy = base + sep + "AgentWatch"
    return legacy if exists(legacy) else base + sep + "CanopyData"


def machine_name(platform=None, env=None, hostname=None):
    platform = platform or sys.platform
    env = os.environ if env is None else env
    name = env.get("COMPUTERNAME") if platform == "win32" else None
    name = name or hostname or socket.gethostname()
    return re.sub(r"\.local$", "", name, flags=re.I).upper()


def default_state(**ctx):
    sep = "\\" if (ctx.get("platform") or sys.platform) == "win32" else "/"
    return data_dir(**ctx) + sep + "tailer-state.json"


def log(msg):
    print(msg, file=sys.stderr, flush=True)


def load_state(path):
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        return {k: int(v) for k, v in data.items()}, True
    except (OSError, ValueError, AttributeError):
        return {}, False


def save_state(path, offsets):
    try:
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(offsets, f)
        os.replace(tmp, path)
    except OSError as e:
        log(f"state write failed: {e}")


def find_files(root):
    out = []
    for dirpath, _, names in os.walk(root):
        for n in names:
            if n.endswith(".jsonl"):
                out.append(os.path.join(dirpath, n))
    return out


def parent_session(path, root):
    """Return the parent session id if path sits under <session-id>/ next to <session-id>.jsonl."""
    root = os.path.abspath(root)
    d = os.path.dirname(os.path.abspath(path))
    while len(d) > len(root):
        if os.path.isfile(d + ".jsonl"):
            return os.path.basename(d)
        d = os.path.dirname(d)
    return None


def build_events(line, path, root):
    try:
        obj = json.loads(line)
    except ValueError:
        return []
    if not isinstance(obj, dict) or obj.get("type") != "assistant":
        return []
    msg = obj.get("message")
    content = msg.get("content") if isinstance(msg, dict) else None
    if not isinstance(content, list):
        return []
    parent = parent_session(path, root)
    session_id = parent or obj.get("sessionId") or obj.get("session_id")
    agent_id = obj.get("agentId") or obj.get("agent_id")
    if parent and not agent_id:
        stem = os.path.splitext(os.path.basename(path))[0]
        agent_id = stem[6:] if stem.startswith("agent-") else stem
    text = "\n".join(block["text"] for block in content
                     if isinstance(block, dict) and block.get("type") == "text"
                     and isinstance(block.get("text"), str))
    usage = msg.get("usage") if isinstance(msg.get("usage"), dict) else {}
    model = msg.get("model")
    ev = {
        "hook_event_name": "AssistantText",
        "session_id": session_id,
        "transcript_path": path,
        "text": text[:MAX_TEXT],
        "message_id": msg.get("id"),
        "model": model if isinstance(model, str) and not model.startswith("<") else None,
        "usage": {key: usage.get(key, 0) for key in (
            "input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")},
    }
    if isinstance(usage.get("cache_creation"), dict):
        ev["usage"]["cache_creation"] = {
            key: usage["cache_creation"][key] for key in (
                "ephemeral_1h_input_tokens", "ephemeral_5m_input_tokens")
            if key in usage["cache_creation"]
        }
    if obj.get("cwd"):
        ev["cwd"] = obj["cwd"]
    if agent_id:
        ev["agent_id"] = agent_id
    if isinstance(obj.get("entrypoint"), str):
        ev["entrypoint"] = obj["entrypoint"]
    if obj.get("timestamp"):
        ev["ts_source"] = obj["timestamp"]
    if obj.get("gitBranch"):
        ev["git_branch"] = obj["gitBranch"]
    return [ev]


def default_hook_header(**ctx):
    sep = "\\" if (ctx.get("platform") or sys.platform) == "win32" else "/"
    return data_dir(**ctx) + sep + "hook-header"


def read_hook_header(path):
    try:
        with open(path, encoding="utf-8") as f:
            name, _, value = f.readline().partition(":")
        return (name.strip(), value.strip()) if name.strip() and value.strip() else None
    except OSError:
        return None


def post(url, ev, verbose, hook_header=None):
    req = urllib.request.Request(
        url.rstrip("/") + "/hooks/AssistantText",
        data=json.dumps(ev).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "X-Agent-Host": machine_name(),
        },
        method="POST",
    )
    if hook_header:
        req.add_header(*hook_header)
    try:
        with urllib.request.urlopen(req, timeout=2) as r:
            r.read()
        if verbose:
            log(f"posted {ev['session_id']} {ev['text'][:60]!r}")
    except Exception as e:
        log(f"post failed: {e}")


def read_new(path, offset):
    """Return (complete lines as bytes, new offset). A trailing partial line is left unread."""
    try:
        size = os.path.getsize(path)
        if size < offset:
            offset = 0
        if size == offset:
            return [], offset
        with open(path, "rb") as f:
            f.seek(offset)
            data = f.read()
    except OSError:
        return [], offset
    end = data.rfind(b"\n")
    if end < 0:
        return [], offset
    return data[: end + 1].splitlines(), offset + end + 1


def scan(args, offsets, baseline):
    changed = False
    for path in find_files(args.root):
        if path not in offsets:
            if baseline:
                try:
                    with open(path, "rb") as f:
                        offsets[path] = f.read().rfind(b"\n") + 1
                except OSError:
                    continue
                changed = True
                continue
            offsets[path] = 0
        lines, new = read_new(path, offsets[path])
        if new != offsets[path]:
            offsets[path] = new
            changed = True
        for raw in lines:
            for ev in build_events(raw.decode("utf-8", "replace"), path, args.root):
                post(args.url, ev, args.verbose, read_hook_header(args.hook_header))
    return changed


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--root", default=os.path.join(os.path.expanduser("~"), ".claude", "projects"))
    p.add_argument("--state", default=default_state())
    p.add_argument("--url", default="http://localhost:8790")
    p.add_argument("--hook-header", default=default_hook_header())
    p.add_argument("--once", action="store_true")
    p.add_argument("--verbose", action="store_true")
    args = p.parse_args(argv)

    offsets, had_state = load_state(args.state)
    baseline = not had_state
    while True:
        try:
            if scan(args, offsets, baseline) or baseline:
                save_state(args.state, offsets)
        except Exception as e:
            log(f"scan failed: {e}")
        baseline = False
        if args.once:
            return 0
        time.sleep(0.5)


if __name__ == "__main__":
    sys.exit(main())
