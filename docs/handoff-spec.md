# Cross-machine projects and chat handoff

Josh's ask (2026-11-02): "canopy with connections can compile in projects together, so if I am working on one device I can open the other and continue from there." On moving: "move the chat, but before moving, it should stage the work on gh."

Facts: one Canopy server runs on MAIN-PC. STREAM-PC's desktop app points at http://MAIN-PC:8790 and its hooks post there. Machines come from canopy.json `machines` (`name`, `local`, `ssh` like `josh@stream-pc`). Remote Windows OpenSSH default shell is cmd.exe. `claude`, `git` and `scp` are on PATH on both PCs.

## 1. Projects span machines (server: projects.mjs)

- A project gains `folders: { [host]: absolutePath }`. Its own `host`/`folder` stay as they are and are always in `folders`.
- `view()` fills `folders` for every configured machine missing from it by mapping the project folder's path under the owning machine's home to the other machine's home. Home for a machine: local is `os.homedir()`; for others, the parent of the parent of a known folder is not reliable, so use `machine.home` when present in canopy.json, else `C:/Users/<user part of machine.ssh>` on Windows. Paths use forward slashes.
- PATCH accepts `folders` (object of host -> path; hosts must be configured machines; local paths must exist, remote paths go through the same check as today's remote folder).
- Example: project Main-PC folder `C:/Users/joshb/Documents/Library Nook` gets `folders["STREAM-PC"] = "C:/Users/Josh/Documents/Library Nook"`.

## 2. Sidebar groups chats from every machine (web)

- `inProject` matches a chat when its host has an entry in `p.sp.folders` and `inFolder(r.cwd, folders[r.host])`. Fall back to today's rule when `folders` is missing.
- Chat tiles keep their host dot so you can still see where each chat ran.
- Project settings show one folder field per machine (the "Also on" folders), editable, saved through PATCH `folders`.

## 3. Sessions know their host (server: sessions.mjs)

- Session meta gains `host` (default: local machine name). `create` accepts `host`.
- `spawnChild` for a non-local host runs `ssh -T -o BatchMode=yes <machine.ssh> "cd /d \"<cwd>\" && claude <args>"` (args from buildSpawnArgs, which are plain tokens). Everything else (stdin/stdout stream-json, permissions, stop) is unchanged; stopping kills the local ssh process.
- Remote hosting is Claude engine only. Codex and Cursor sessions on a remote host return 409 "Only Claude chats can run on another machine yet."

## 4. Move a chat: POST /api/sessions/handoff

Body: `{ to: host, id?: canopySessionId, source?: { host, session_id, cwd, title? } , skipGit?: boolean }`. `id` moves a Canopy-hosted chat; `source` moves a chat Canopy only observed through hooks (a terminal chat). Returns the session view of the chat now hosted on `to`. Errors are `{ error, code }` with status 409 and a sentence Josh can act on.

Steps, in a new module server/handoff.mjs with a runner `run(host, argv, { cwd, input })` that runs locally or through ssh:

1. Refuse if the chat is mid-turn (`code: "busy"`), if `to` equals the current host, or the engine is not Claude.
2. Target folder: find the project whose `folders[sourceHost]` contains the chat cwd; target cwd = `folders[to]` + the same relative path. No match: map by home prefix. 
3. Stage on GitHub (source host, in the repo containing cwd):
   - Not a git repo, or no `origin` remote: 409 `code: "no-remote"` unless `skipGit`.
   - Build a commit without touching the source working tree or index: temp index file (`GIT_INDEX_FILE` in the OS temp dir), `git read-tree HEAD`, `git add -A`, `git write-tree`, `git commit-tree <tree> -p HEAD -m "Canopy handoff: <title> from <host>"`.
   - Push it: `git push origin <commit>:refs/heads/canopy-handoff/<8 chars of claude id>-<yyyymmddHHMMss>`. Push failure: 409 `code: "push-failed"` with git's last stderr line.
   - Only after a successful push, if the tree was dirty: `git stash push -u -m "canopy handoff <ref>"` so the source is clean and the work is recoverable there too.
4. Apply on the target host, in the target repo:
   - Repo missing: 409 `code: "no-repo"` naming the folder ("Clone <origin> into <folder> on STREAM-PC first").
   - Dirty tree: 409 `code: "target-dirty"`.
   - `git fetch origin <ref>`; base = `FETCH_HEAD^`. Check out the source branch (create it at base if it does not exist), `git merge --ff-only <base>` (failure: 409 `code: "diverged"`). If the handoff commit has changes, `git cherry-pick --no-commit FETCH_HEAD` then `git reset -q`, so the work lands as uncommitted changes like it was on the source.
5. Transcript: copy `~/.claude/projects/<slug(sourceCwd)>/<claudeId>.jsonl` and the `<claudeId>/` folder if present to `~/.claude/projects/<slug(targetCwd)>/` on the target. slug = path with every character outside `[A-Za-z0-9]` replaced by `-`. Use scp for remote ends; mkdir the target dir first.
6. Hosted chat: stop it, set `meta.host = to`, `meta.cwd = targetCwd`, note "Moved from <host> to <to>; work staged on <ref>." Observed chat: create a Canopy session with that `claudeSessionId`, `host = to`, no first prompt, status idle. The next send resumes with `--resume` on the target.
7. Order matters: nothing changes on the target or in meta until step 3 succeeds; if step 4 or 5 fails after staging, report the ref so the work is not lost.

## 5. Move button (web)

- Chat menu item "Continue on <other machine label>" for Claude chats (hosted or observed), one per other configured machine.
- On `no-remote` show: "<folder> has no GitHub remote. Move the chat without staging the files?" with Move anyway (sends `skipGit: true`) and Cancel.
- Other errors show the server's sentence. Success opens the moved chat.

## Tests

- server/handoff.test.mjs with scratch repos under the OS temp dir: a bare repo as origin, a source clone and a target clone standing in for two machines (the runner takes a host-to-home map so "remote" runs locally). Cover: dirty work arrives on target as uncommitted changes and source is stashed; clean tree with unpushed commit fast-forwards; target dirty refused; no-remote refused and skipGit works; push failure leaves meta unchanged; transcript copied to the right slug folder.
- projects.test.mjs: folders auto-map and PATCH validation.
- sessions.test.mjs: remote spawn builds the ssh command (inject the spawn function).
- All tests leave no residue. Never touch real ~/.claude or real repos.
