# Canopy tailer

Watches Claude Code transcripts (`~/.claude/projects/**/*.jsonl`) and posts each assistant text block to the Canopy server at `/hooks/AssistantText`, so the dashboard shows what an agent said before it acted. Python 3.13, standard library only.

## Run

```
python -I tailer\tailer.py --url http://localhost:8790 --verbose
```

`--url` defaults to `http://localhost:8790`. On a machine that sends to a Canopy server elsewhere, pass that server's address, for example `--url http://OTHER-PC:8790`.

Options: `--root` (default `CLAUDE_PROJECTS`, else `projects` in `CLAUDE_CONFIG_DIR`, else `~/.claude/projects`), `--state` (default `%LOCALAPPDATA%\CanopyData\tailer-state.json` (existing installs keep using the AgentWatch folder), `--once` (one pass, then exit), `--verbose`.

First run with no state file starts at the end of existing files and does not replay history. After that, byte offsets in the state file keep a restart from reposting. Polls every 500 ms. Post failures are logged to stderr and skipped.

## Scheduled task (sign-in, run on each PC)

Windows Terminal ignores hidden windows, so the task must start through `conhost.exe --headless`:

```
conhost.exe --headless python -I "<repo>\tailer\tailer.py" --url http://localhost:8790
```

Example registration:

```
schtasks /create /tn "Canopy Tailer" /sc onlogon /rl limited /tr "conhost.exe --headless python -I \"<repo>\tailer\tailer.py\" --url http://localhost:8790"
```

Undo: `schtasks /delete /tn "Canopy Tailer" /f`.

## Tests

```
python -I -m unittest discover -s tailer -p "test_*.py"
```
