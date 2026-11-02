# Lessons

Rules the system learned from real runs. One bullet each, newest last. Served at /api/lessons.

- 2026-11-01: Claude Code blocks HTTP hooks to LAN addresses (only loopback is allowed), so cross-PC hooks must be async curl command hooks.
- 2026-11-01: `codex exec` takes its prompt on stdin only. A piped stdin makes it ignore the argument, and an open stdin makes it hang.
- 2026-11-01: Never stop processes by image name (taskkill /IM node.exe). MonoCode and every Claude session run on node. Stop the PID on the port or the scheduled task.
- 2026-11-01: Agent definition files load once per session. Test a wrapper or agent-file edit in a fresh session.
- 2026-11-01: Node 24 treats `node --test dir/` as a module path. Use quoted globs such as "shared/*.test.mjs".
- 2026-11-01: Commit each worker's output when it returns, before dispatching the next wave, so a restart loses one worker and not a wave.
- 2026-11-01: Vendor reviews (Codex and others) are read-only and run no tests. The main agent runs the tests and pastes the summary lines into the review prompt.
- 2026-11-01: Start every subagent dispatch prompt with a `Reason:` line so the board can show the decision trail.
- 2026-11-01: Use the Write tool, not a shell heredoc, for any file whose content holds quotes or backticks.
- 2026-11-01: Parallel workers are limited by disjoint file ownership, not by a fixed count. Each worker owns its files and runs no git commands.
- 2026-11-02: Persona and test agents delete only a scratch folder named by its full path in the prompt, never its parent. A Haiku agent told to delete its scratch folder removed all of %TEMP%/canopy-night, which three lanes shared.
