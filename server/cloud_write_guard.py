#!/usr/bin/env python3
"""PreToolUse hook for Canopy cloud agents: deny connected-system writes unless Josh's timed window is open.

Open the window with: python3 ~/.claude/scripts/mono-writes-open.py 30
Env overrides for tests: CANOPY_WRITE_WINDOW, CANOPY_WRITE_GUARD_LOG.
"""

from __future__ import annotations

from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import sys

STATE = Path.home() / ".claude/run-state"
WINDOW = Path(os.environ.get("CANOPY_WRITE_WINDOW") or STATE / "mono-writes-open.json")
LOG = Path(os.environ.get("CANOPY_WRITE_GUARD_LOG") or STATE / "cloud-write-guard.log")
TOOL_PATTERN = re.compile(
    r"(mcp__claude_ai_Gmail__(send_message|reply|forward)"
    r"|mcp__claude_ai_Google_Calendar__(create_event|update_event|delete_event|respond_to_event)"
    r"|mcp__claude_ai_Google_Drive__(update_file|share_file|trash_file|create_file|copy_file)"
    r"|mcp__claude_ai_Zoom_for_Claude__(meeting_create|meeting_update|meeting_delete)"
    r"|mcp__claude_ai_ClickUp__clickup_(create|update|move|delete|add|remove|send|start|stop|attach|execute|request)_"
    r"|mcp__claude_ai_Slack__slack_(send_message|schedule_message|add_reaction|create_canvas|update_canvas|create_conversation)"
    r"|mcp__github-local__(create_or_update_file|delete_file|push_files|merge_pull_request|create_pull_request|issue_write|pull_request_review_write|sub_issue_write|update_pull_request|add_issue_comment|add_reply_to_pull_request_comment|create_branch|create_repository|fork_repository)"
    r")")
# A write method, or a body flag that makes curl send a POST.
WRITE_CURL = re.compile(r"(-X\s*|--request[\s=]+)['\"]?(POST|PUT|PATCH|DELETE)\b"
                        r"|(?-i:\s-[fikLsSv]*[dFT])|\s(--data[\w-]*|--form[\w-]*|--json|--upload-file)[\s=]", re.I)
# A write method, or a field flag that makes gh api send a POST unless that call names GET or HEAD.
GH_API_WRITE = re.compile(r"(-X|--method)[\s=]*['\"]?(POST|PUT|PATCH|DELETE)\b"
                          r"|\bgh\s+api\b(?!\s+graphql\b)(?![^;&|\n]*(-X|--method)[\s=]*['\"]?(GET|HEAD)\b)"
                          r"[^;&|\n]*(?-i:\s(-[fF]|--field|--raw-field|--input))", re.I)
# One shell word, quoted parts included.
WORD = r"""(?:"[^"]*"|'[^']*'|[^\s"'])+"""
LINEAR_VERB = re.compile(r"(^|_)(create|update|delete|save|archive)(_|$)", re.I)
BASH_PATTERNS = [
    (re.compile(r"api\.linear\.app", re.I), re.compile(r"\bmutation\b", re.I)),
    (re.compile(r"api\.clickup\.com|googleapis\.com/(gmail|calendar|drive|upload)", re.I), WRITE_CURL),
    (re.compile(r"\bslack\s+api\s+(chat\.|reactions\.|conversations\.(create|invite|archive)\b)", re.I), None),
    (re.compile(r"\bgh\s+pr\s+(create|merge|close|edit|comment|review)\b", re.I), None),
    (re.compile(r"\bgh\s+issue\s+(create|close|edit|comment)\b", re.I), None),
    (re.compile(r"\bgh\s+release\s+(create|delete|delete-asset|edit|upload)\b", re.I), None),
    (re.compile(r"\bgh\s+repo\s+(create|delete|edit|fork|rename|archive|unarchive|sync)\b", re.I), None),
    (re.compile(r"\bgh\s+api\s+graphql\b", re.I), re.compile(r"\bmutation\b", re.I)),
    (re.compile(r"\bgh\s+api\b(?!\s+graphql\b)", re.I), GH_API_WRITE),
    (re.compile(rf"\bgit(\s+-{{1,2}}[\w-]+(={WORD}?)?(\s+(?!-){WORD})?)*\s+push\b", re.I), None),
    (re.compile(r"chat\.postMessage", re.I), None),
]


def window_open() -> tuple[bool, str]:
    if not WINDOW.is_file():
        return False, "no open window"
    try:
        data = json.loads(WINDOW.read_text(encoding="utf-8"))
        until = datetime.fromisoformat(str(data.get("until")).replace("Z", "+00:00"))
    except (OSError, ValueError, TypeError, AttributeError):
        return False, "window file unreadable"
    if until.tzinfo is None:
        return False, "window file has no timezone"
    if datetime.now(timezone.utc) >= until:
        return False, f"window expired at {until.isoformat()}"
    return True, f"window open until {until.isoformat()} ({data.get('note', '')})"


def opens_window(tool_input: dict) -> bool:
    """Only Josh opens the window; an agent touching the window file or its opener is denied."""
    text = json.dumps(tool_input)
    return "mono-writes-open" in text or WINDOW.name in text


def in_scope(tool: str, tool_input: dict) -> str | None:
    if TOOL_PATTERN.match(tool):
        return tool
    if tool.startswith("mcp__") and "linear" in tool.lower() and LINEAR_VERB.search(tool.split("__")[-1]):
        return tool
    if tool == "Bash":
        command = str(tool_input.get("command", ""))
        for primary, secondary in BASH_PATTERNS:
            if primary.search(command) and (secondary is None or secondary.search(command)):
                return f"Bash: {primary.pattern}"
    return None


def main() -> int:
    try:
        payload = json.loads(sys.stdin.read() or "{}")
    except json.JSONDecodeError:
        return 0
    if not isinstance(payload, dict):
        return 0
    tool = str(payload.get("tool_name") or "")
    tool_input = payload.get("tool_input")
    tool_input = tool_input if isinstance(tool_input, dict) else {}
    if opens_window(tool_input):
        scope, allowed, detail = f"{tool}: the write window", False, "only Josh opens it"
    else:
        scope = in_scope(tool, tool_input)
        if not scope:
            return 0
        allowed, detail = window_open()
    try:
        LOG.parent.mkdir(parents=True, exist_ok=True)
        with LOG.open("a", encoding="utf-8") as stream:
            stream.write(json.dumps({"at": datetime.now(timezone.utc).isoformat(), "tool": tool, "scope": scope, "allowed": allowed, "detail": detail}) + "\n")
    except OSError:
        pass
    if allowed:
        return 0
    reason = (f"Canopy cloud agent write guard: {scope} is a connected-system write ({detail}). "
              "Josh approves the batch in chat and runs: python3 ~/.claude/scripts/mono-writes-open.py 30")
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": reason}}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
