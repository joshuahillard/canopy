"""Register or remove the Agent Watch HTTP hooks in a Claude settings.json."""
import argparse
import json
import shutil
import sys
from datetime import datetime
from pathlib import Path

EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse",
          "SubagentStart", "SubagentStop", "Stop", "SessionEnd"]


def entry(url, event):
    return {"hooks": [{"type": "http", "url": f"{url}/hooks/{event}", "timeout": 2,
                       "headers": {"X-Agent-Host": "$COMPUTERNAME"},
                       "allowedEnvVars": ["COMPUTERNAME"]}]}


def is_ours(item, target):
    return isinstance(item, dict) and any(
        isinstance(h, dict) and h.get("url") == target for h in item.get("hooks", []))


def apply(data, url, remove):
    changes = []
    hooks = data.get("hooks")
    if not isinstance(hooks, dict):
        if remove:
            return changes
        hooks = data["hooks"] = {}
    for event in EVENTS:
        want = entry(url, event)
        items = hooks.get(event, [])
        ours = [i for i in items if is_ours(i, want["hooks"][0]["url"])]
        if remove:
            if ours:
                rest = [i for i in items if i not in ours]
                if rest:
                    hooks[event] = rest
                else:
                    del hooks[event]
                changes.append(f"removed {event}")
        elif ours != [want]:
            rest = [i for i in items if i not in ours]
            if ours:
                rest.insert(items.index(ours[0]), want)
            else:
                rest.append(want)
            hooks[event] = rest
            changes.append(f"{'updated' if ours else 'added'} {event}")
    if remove and not hooks:
        del data["hooks"]
    return changes


def main(argv=None):
    home = Path.home()
    p = argparse.ArgumentParser()
    p.add_argument("--settings", default=str(home / ".claude" / "settings.json"))
    p.add_argument("--url", default="http://MAIN-PC:8790")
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
        backup = Path(a.backup_dir) / f"agent-watch-{stamp}" / "settings.json"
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
