"""Register or remove the Canopy async command hooks in a Claude settings.json."""
import argparse
import re
import json
import os
import shutil
import socket
import sys
from datetime import datetime
from pathlib import Path

EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse",
          "SubagentStart", "SubagentStop", "Stop", "StopFailure", "SessionEnd", "Notification"]
FOREST_CONTEXT = Path(__file__).resolve().parent / "forest_context.py"


def target(url, event):
    return f"{url}/hooks/{event}"


def data_dir(platform=None, env=None, home=None, exists=None):
    """Same rules as server/platform.mjs dataRoot. Returns (path, is_windows_default_under_LOCALAPPDATA)."""
    platform = platform or sys.platform
    env = os.environ if env is None else env
    home = home or str(Path.home())
    exists = exists or os.path.exists
    win = platform == "win32"
    if env.get("CANOPY_DATA_ROOT"):
        return env["CANOPY_DATA_ROOT"], False
    if win:
        base = env.get("LOCALAPPDATA") or home.rstrip("\\/") + "\\AppData\\Local"
        sep = "\\"
    elif platform == "darwin":
        base, sep = home.rstrip("/") + "/Library/Application Support", "/"
    else:
        base, sep = env.get("XDG_DATA_HOME") or home.rstrip("/") + "/.local/share", "/"
    # Keep existing CanopyData installations canonical; use AgentWatch only for legacy-only installs.
    current = base + sep + "CanopyData"
    legacy = base + sep + "AgentWatch"
    return (current if exists(current) or not exists(legacy) else legacy), win and not env.get("CANOPY_DATA_ROOT")


def machine_name(platform=None, env=None, hostname=None):
    platform = platform or sys.platform
    env = os.environ if env is None else env
    name = env.get("COMPUTERNAME") if platform == "win32" else None
    name = name or hostname or socket.gethostname()
    return re.sub(r"\.local$", "", name, flags=re.I).upper()


def child(url, event, platform=None, env=None, home=None, hostname=None, exists=None):
    platform = platform or sys.platform
    env = os.environ if env is None else env
    root, under_localappdata = data_dir(platform, env, home, exists)
    # server/auth.mjs writes hook-header to CANOPY_SECRETS_DIR when it is set.
    secrets = env.get("CANOPY_SECRETS_DIR")
    if secrets:
        root, under_localappdata = secrets, False
    if platform == "win32":
        host = "$COMPUTERNAME"
        header = f"$LOCALAPPDATA/{Path(root.replace(chr(92), '/')).name}/hook-header" if under_localappdata             else root.replace("\\", "/") + "/hook-header"
        curl = "curl.exe"
    else:
        host = machine_name(platform, env, hostname)
        header = root + "/hook-header"
        curl = "curl"
    cmd = (f'{curl} -s -m 2 -o /dev/null -X POST -H "Content-Type: application/json" '
           f'-H "X-Agent-Host: {host}" -H @"{header}" --data-binary @- {target(url, event)}')
    return {"type": "command", "command": cmd, "async": True, "timeout": 5}


def entry(url, event, **ctx):
    return {"hooks": [child(url, event, **ctx)]}


def forest_context_child(url="http://localhost:8790", platform=None):
    platform = platform or sys.platform
    py = "python.exe" if platform == "win32" else "python3"
    script = str(FOREST_CONTEXT).replace("\\", "/")
    base = url.rstrip("/")
    return {"type": "command", "command": f'{py} -I "{script}" "{base}"', "async": False, "timeout": 5}


def is_forest_context(c):
    return isinstance(c, dict) and c.get("type") == "command" and "forest_context.py" in str(c.get("command", ""))


def ensure_forest_context(hooks, remove, url="http://localhost:8790"):
    items = hooks.get("SessionStart", [])
    if not isinstance(items, list):
        return False
    want = None if remove else forest_context_child(url)
    if not remove:
        for item in items:
            kids = item.get("hooks") if isinstance(item, dict) else None
            for k in kids if isinstance(kids, list) else []:
                if is_forest_context(k) and (want is None or k.get("command") == want.get("command")):
                    return False
    out, placed = [], False
    for item in items:
        kids = item.get("hooks") if isinstance(item, dict) else None
        if not isinstance(kids, list) or not any(is_forest_context(k) for k in kids):
            out.append(item)
            continue
        new_kids = []
        for k in kids:
            if not is_forest_context(k):
                new_kids.append(k)
            elif want is not None and not placed:
                new_kids.append(want)
                placed = True
        if new_kids:
            out.append({**item, "hooks": new_kids})
    if want is not None and not placed:
        out.append({"hooks": [want]})
    if out == items:
        return False
    if out:
        hooks["SessionStart"] = out
    elif "SessionStart" in hooks:
        del hooks["SessionStart"]
    return True


def is_ours(c, event):
    """A Canopy hook for this event, whatever server it points at, so a new --url replaces it and --remove finds it."""
    if not isinstance(c, dict):
        return False
    ours = re.compile(rf"https?://\S+/hooks/{event}")
    if c.get("type") == "http":
        return bool(ours.fullmatch(str(c.get("url", ""))))
    return c.get("type") == "command" and any(ours.fullmatch(w) for w in str(c.get("command", "")).split())


def rebuild(items, event, want):
    """Replace our first child with want (or drop ours when want is None); keep everything else."""
    out, placed, found = [], False, False
    for item in items:
        kids = item.get("hooks") if isinstance(item, dict) else None
        if not isinstance(kids, list) or not any(is_ours(k, event) for k in kids):
            out.append(item)
            continue
        found = True
        new_kids = []
        for k in kids:
            if not is_ours(k, event):
                new_kids.append(k)
            elif want is not None and not placed:
                new_kids.append(want)
                placed = True
        if new_kids:
            out.append({**item, "hooks": new_kids})
    return out, found


def apply(data, url, remove, **ctx):
    changes = []
    hooks = data.get("hooks")
    if not isinstance(hooks, dict):
        if remove:
            return changes
        hooks = data["hooks"] = {}
    for event in EVENTS:
        items = hooks.get(event)
        if items is not None and not isinstance(items, list):
            print(f"warning: hooks.{event} is not a list; left unchanged", file=sys.stderr)
            continue
        if items is None:
            if remove:
                continue
            items = []
        want = None if remove else child(url, event, **ctx)
        new, found = rebuild(items, event, want)
        if remove:
            if found:
                if new:
                    hooks[event] = new
                else:
                    del hooks[event]
                changes.append(f"removed {event}")
        else:
            if not found:
                new.append({"hooks": [want]})
            if new != items:
                hooks[event] = new
                changes.append(f"{'updated' if found else 'added'} {event}")
    if isinstance(data.get("hooks"), dict):
        if ensure_forest_context(data["hooks"], remove, url):
            changes.append("removed Forest context" if remove else "added Forest context")
    if remove and isinstance(data.get("hooks"), dict) and not data["hooks"]:
        del data["hooks"]
    return changes


def check(data, url, **ctx):
    missing, stale = [], []
    hooks = data.get("hooks") if isinstance(data.get("hooks"), dict) else {}
    for event in EVENTS:
        want = child(url, event, **ctx)
        ours = [k for item in (hooks.get(event) if isinstance(hooks.get(event), list) else []) if isinstance(item, dict) and isinstance(item.get("hooks"), list)
                for k in item["hooks"] if is_ours(k, event)]
        if not ours:
            missing.append(event)
        elif ours[0] != want:
            stale.append(event)
    return missing, stale


def main(argv=None, **ctx):
    home = Path.home()
    env = os.environ if ctx.get("env") is None else ctx["env"]
    claude_dir = Path(env["CLAUDE_CONFIG_DIR"]) if env.get("CLAUDE_CONFIG_DIR") else home / ".claude"
    p = argparse.ArgumentParser()
    p.add_argument("--settings", default=str(claude_dir / "settings.json"))
    p.add_argument("--url", default="http://localhost:8790")
    p.add_argument("--remove", action="store_true")
    p.add_argument("--check", action="store_true", help="print JSON status, write nothing, exit 1 if not ok")
    p.add_argument("--repair", action="store_true", help="install or update Canopy hook entries, print JSON")
    p.add_argument("--backup-dir", default=str(home / "Backups-local"))
    a = p.parse_args(argv)

    path = Path(a.settings)
    text = path.read_text(encoding="utf-8-sig") if path.exists() else ""
    try:
        data = json.loads(text) if text.strip() else {}
    except ValueError as e:
        print(f"error: {path} is not valid JSON: {e}", file=sys.stderr)
        return 2
    if not isinstance(data, dict):
        print(f"error: {path} root is not a JSON object", file=sys.stderr)
        return 2
    url = a.url.rstrip("/")
    if a.check:
        missing, stale = check(data, url, **ctx)
        ok = not missing and not stale
        print(json.dumps({"ok": ok, "missing": missing, "stale": stale}))
        return 0 if ok else 1
    changes = apply(data, url, a.remove, **ctx)
    if not changes:
        print(json.dumps({"ok": True, "changed": []}) if a.repair else "no changes")
        return 0

    backup = None
    if path.exists():
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        folder = Path(a.backup_dir) / f"canopy-{stamp}"
        n = 1
        while folder.exists():
            n += 1
            folder = Path(a.backup_dir) / f"canopy-{stamp}-{n}"
        backup = folder / "settings.json"
        backup.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, backup)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    if a.repair:
        print(json.dumps({"ok": True, "changed": changes}))
        return 0
    print("\n".join(changes))
    print(f"backup: {backup}" if backup else "backup: none (settings file did not exist)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
