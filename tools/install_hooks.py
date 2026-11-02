"""Register or remove the Agent Watch async command hooks in a Claude settings.json."""
import argparse
import json
import shutil
import sys
from datetime import datetime
from pathlib import Path

EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse",
          "SubagentStart", "SubagentStop", "Stop", "SessionEnd", "Notification"]


def target(url, event):
    return f"{url}/hooks/{event}"


def child(url, event):
    cmd = ('curl.exe -s -m 2 -o /dev/null -X POST -H "Content-Type: application/json" '
           f'-H "X-Agent-Host: $COMPUTERNAME" -H @"$LOCALAPPDATA/AgentWatch/hook-header" --data-binary @- {target(url, event)}')
    return {"type": "command", "command": cmd, "async": True, "timeout": 5}


def entry(url, event):
    return {"hooks": [child(url, event)]}


def is_ours(c, tgt):
    if not isinstance(c, dict):
        return False
    if c.get("type") == "http":
        return c.get("url") == tgt
    return c.get("type") == "command" and tgt in str(c.get("command", "")).split()


def rebuild(items, tgt, want):
    """Replace our first child with want (or drop ours when want is None); keep everything else."""
    out, placed, found = [], False, False
    for item in items:
        kids = item.get("hooks") if isinstance(item, dict) else None
        if not isinstance(kids, list) or not any(is_ours(k, tgt) for k in kids):
            out.append(item)
            continue
        found = True
        new_kids = []
        for k in kids:
            if not is_ours(k, tgt):
                new_kids.append(k)
            elif want is not None and not placed:
                new_kids.append(want)
                placed = True
        if new_kids:
            out.append({**item, "hooks": new_kids})
    return out, found


def apply(data, url, remove):
    changes = []
    hooks = data.get("hooks")
    if not isinstance(hooks, dict):
        if remove:
            return changes
        hooks = data["hooks"] = {}
    for event in EVENTS:
        items = hooks.get(event, [])
        want = None if remove else child(url, event)
        new, found = rebuild(items, target(url, event), want)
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
    if remove and not hooks:
        del data["hooks"]
    return changes


def main(argv=None):
    home = Path.home()
    p = argparse.ArgumentParser()
    p.add_argument("--settings", default=str(home / ".claude" / "settings.json"))
    p.add_argument("--url", default="http://localhost:8790")
    p.add_argument("--remove", action="store_true")
    p.add_argument("--backup-dir", default=str(home / "Backups-local"))
    a = p.parse_args(argv)

    path = Path(a.settings)
    text = path.read_text(encoding="utf-8-sig") if path.exists() else ""
    data = json.loads(text) if text.strip() else {}
    changes = apply(data, a.url.rstrip("/"), a.remove)
    if not changes:
        print("no changes")
        return 0

    backup = None
    if path.exists():
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        folder = Path(a.backup_dir) / f"agent-watch-{stamp}"
        n = 1
        while folder.exists():
            n += 1
            folder = Path(a.backup_dir) / f"agent-watch-{stamp}-{n}"
        backup = folder / "settings.json"
        backup.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, backup)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    print("\n".join(changes))
    print(f"backup: {backup}" if backup else "backup: none (settings file did not exist)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
