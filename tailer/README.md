# Agent Watch tailer

Watches Claude Code transcripts (`~/.claude/projects/**/*.jsonl`) and posts each assistant text block to the Agent Watch server at `/hooks/AssistantText`, so the dashboard shows what an agent said before it acted. Python 3.13, standard library only.

## Run

```
python -I tailer\tailer.py --url http://MAIN-PC:8790 --verbose
```

Options: `--root` (default `~/.claude/projects`), `--state` (default `%LOCALAPPDATA%\AgentWatch\tailer-state.json`), `--once` (one pass, then exit), `--verbose`.

First run with no state file starts at the end of existing files and does not replay history. After that, byte offsets in the state file keep a restart from reposting. Polls every 500 ms. Post failures are logged to stderr and skipped.

## Scheduled task (sign-in, run on each PC)

Windows Terminal ignores hidden windows, so the task must start through `conhost.exe --headless`:

```
conhost.exe --headless python -I "<repo>\tailer\tailer.py" --url http://MAIN-PC:8790
```

Example registration:

```
schtasks /create /tn "Agent Watch Tailer" /sc onlogon /rl limited /tr "conhost.exe --headless python -I \"<repo>\tailer\tailer.py\" --url http://MAIN-PC:8790"
```

Undo: `schtasks /delete /tn "Agent Watch Tailer" /f`.

## Tests

```
python -I -m unittest discover -s tailer -p "test_*.py"
```
