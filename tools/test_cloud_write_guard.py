from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

GUARD = Path(__file__).resolve().parent.parent / "server" / "cloud_write_guard.py"


class CloudWriteGuardTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.window = Path(self._tmp.name) / "window.json"
        self.log = Path(self._tmp.name) / "guard.log"

    def open_window(self, minutes: int) -> None:
        until = datetime.now(timezone.utc) + timedelta(minutes=minutes)
        self.window.write_text(json.dumps({"until": until.isoformat(), "note": "test"}))

    def run_guard(self, tool: str, **tool_input: str) -> str:
        env = dict(os.environ, CANOPY_WRITE_WINDOW=str(self.window), CANOPY_WRITE_GUARD_LOG=str(self.log))
        result = subprocess.run([sys.executable, "-I", str(GUARD)], input=json.dumps({"tool_name": tool, "tool_input": tool_input}),
                                capture_output=True, text=True, env=env, timeout=30)
        self.assertEqual(result.returncode, 0)
        return result.stdout

    def assertDenied(self, tool: str, **tool_input: str) -> None:
        out = json.loads(self.run_guard(tool, **tool_input))["hookSpecificOutput"]
        self.assertEqual(out["permissionDecision"], "deny")
        self.assertTrue(out["permissionDecisionReason"].startswith("Canopy cloud agent write guard:"))

    def assertAllowed(self, tool: str, **tool_input: str) -> None:
        self.assertEqual(self.run_guard(tool, **tool_input), "")

    def test_slack_send_denied_without_window(self) -> None:
        self.assertDenied("mcp__claude_ai_Slack__slack_send_message")

    def test_slack_send_denied_with_expired_window(self) -> None:
        self.open_window(-5)
        self.assertDenied("mcp__claude_ai_Slack__slack_send_message")

    def test_slack_send_allowed_with_open_window(self) -> None:
        self.open_window(30)
        self.assertAllowed("mcp__claude_ai_Slack__slack_send_message")

    def test_reads_allowed(self) -> None:
        self.assertAllowed("mcp__claude_ai_Slack__slack_read_channel")
        self.assertAllowed("Bash", command="slack api conversations.history channel=C1")
        self.assertAllowed("Bash", command="curl https://api.linear.app/graphql -d '{\"query\":\"{ viewer { id } }\"}'")
        self.assertAllowed("Bash", command="curl -X GET https://api.clickup.com/api/v2/task/1")

    def test_curl_body_writes_denied(self) -> None:
        self.assertDenied("Bash", command="curl https://api.clickup.com/api/v2/list/1/task -d '{\"name\":\"x\"}'")
        self.assertDenied("Bash", command="curl -X PATCH https://www.googleapis.com/calendar/v3/calendars/primary/events/1")
        self.assertDenied("Bash", command="curl --json '{}' https://gmail.googleapis.com/gmail/v1/users/me/messages/send")
        self.assertAllowed("Bash", command="curl https://www.googleapis.com/drive/v3/files?q=x")

    def test_agent_cannot_open_its_own_window(self) -> None:
        self.open_window(30)
        self.assertDenied("Bash", command="python3 ~/.claude/scripts/mono-writes-open.py 30")
        self.assertDenied("Write", file_path=str(self.window), content="{}")

    def test_linear_mutation_denied(self) -> None:
        self.assertDenied("Bash", command="curl https://api.linear.app/graphql -d '{\"query\":\"mutation { issueCreate }\"}'")

    def test_linear_mcp_write_denied(self) -> None:
        self.assertDenied("mcp__claude_ai_Linear__save_issue")
        self.assertAllowed("mcp__claude_ai_Linear__list_issues")

    def test_clickup_writes_denied(self) -> None:
        self.assertDenied("mcp__claude_ai_ClickUp__clickup_create_task")
        self.assertDenied("Bash", command="curl -X POST https://api.clickup.com/api/v2/list/1/task")

    def test_gmail_send_denied_draft_allowed(self) -> None:
        self.assertDenied("mcp__claude_ai_Gmail__send_message")
        self.assertAllowed("mcp__claude_ai_Gmail__create_draft")

    def test_calendar_and_drive_denied(self) -> None:
        self.assertDenied("mcp__claude_ai_Google_Calendar__create_event")
        self.assertDenied("mcp__claude_ai_Google_Drive__create_file")

    def test_git_push_and_slack_cli_writes_denied(self) -> None:
        self.assertDenied("Bash", command="git push origin main")
        self.assertDenied("Bash", command="slack api reactions.add name=x")

    def test_git_push_with_global_options_denied(self) -> None:
        self.assertDenied("Bash", command="git -C /repo push origin main")
        self.assertDenied("Bash", command="git --no-pager push")
        self.assertDenied("Bash", command="git -c http.extraheader=x push origin main")
        self.assertAllowed("Bash", command="git -C /repo status")

    def test_git_push_with_quoted_option_values_denied(self) -> None:
        self.assertDenied("Bash", command='git -C "C:/My Repo" push origin main')
        self.assertDenied("Bash", command="git -C 'C:/My Repo' push")
        self.assertDenied("Bash", command='git -c "user.name=Josh H" --git-dir="C:/a b/.git" push')
        self.assertAllowed("Bash", command='git -C "C:/My Repo" log --grep push')

    def test_gh_api_release_and_repo_writes_denied(self) -> None:
        self.assertDenied("Bash", command="gh api repos/o/r/pulls -f title=x -f head=b")
        self.assertDenied("Bash", command="gh api -X DELETE repos/o/r")
        self.assertDenied("Bash", command="gh api --method=PATCH repos/o/r -F private=true")
        self.assertDenied("Bash", command="gh api graphql -f query='mutation { addStar }'")
        self.assertDenied("Bash", command="gh release create v1.0.0")
        self.assertDenied("Bash", command="gh repo create o/new --private")
        self.assertAllowed("Bash", command="gh api repos/o/r/pulls")
        self.assertAllowed("Bash", command="gh api graphql -f query='{ viewer { login } }'")
        self.assertAllowed("Bash", command="gh release list")

    def test_gh_api_explicit_get_with_fields_allowed(self) -> None:
        self.assertAllowed("Bash", command="gh api repos/o/r/issues --method GET -f state=closed")
        self.assertAllowed("Bash", command="gh api -X GET search/issues -f q=repo:o/r")
        self.assertDenied("Bash", command="gh api -X GET repos/o/r; gh api repos/o/r/issues -f title=x")
        self.assertDenied("Bash", command="gh api repos/o/r/issues -X GET -X POST -f title=x")

    def test_curl_glued_body_flags_denied(self) -> None:
        self.assertDenied("Bash", command="curl https://api.clickup.com/api/v2/list/1/task -d'{\"name\":\"x\"}'")
        self.assertDenied("Bash", command="curl https://api.clickup.com/api/v2/list/1/task -d@body.json")
        self.assertDenied("Bash", command="curl -sd @body.json https://api.clickup.com/api/v2/list/1/task")
        self.assertAllowed("Bash", command="curl -f -D headers.txt https://api.clickup.com/api/v2/task/1")
        self.assertAllowed("Bash", command="curl -XGET https://api.clickup.com/api/v2/task/1")

    def test_bad_stdin_silent(self) -> None:
        env = dict(os.environ, CANOPY_WRITE_WINDOW=str(self.window), CANOPY_WRITE_GUARD_LOG=str(self.log))
        for text in ("", "not json"):
            result = subprocess.run([sys.executable, "-I", str(GUARD)], input=text, capture_output=True, text=True, env=env, timeout=30)
            self.assertEqual((result.returncode, result.stdout), (0, ""))

    def test_log_written_to_override_path(self) -> None:
        self.assertDenied("mcp__claude_ai_Slack__slack_send_message")
        entry = json.loads(self.log.read_text().splitlines()[-1])
        self.assertEqual((entry["tool"], entry["allowed"]), ("mcp__claude_ai_Slack__slack_send_message", False))


if __name__ == "__main__":
    unittest.main()
