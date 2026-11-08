Canopy repo: ~/Developer/josh/canopy. Use the worktree for branch fix/bugbash-desktop (~/Developer/worktrees/canopy/fix-bugbash-desktop). The Windows part is done. Do the Mac part: verify the install.sh and Rust changes on macOS. Read deploy/install.sh and src-tauri/src/server.rs (needs_restart, server.json read, port_of) first.

1. install.sh reinstall: copy or clone the repo to a path with a space (for example `~/tmp canopy/repo`). Run `bash deploy/install.sh`, then run it again while com.canopy.server and com.canopy.tailer are loaded. Both runs must finish with exit 0, and `launchctl print gui/$UID/com.canopy.server` and `.../com.canopy.tailer` must both show a running state. A retry is fine; a failure at the server agent that skips the tailer is not.
2. Printed commands: on the Linux branch (or by reading the `echo` lines) check that the `cd ... && node ...` and `python3 ...` lines are shell-quoted, paste them into a shell, and confirm they run from the path with a space.
3. Rust: in src-tauri run `cargo test`. All tests must pass, including the new ones for needs_restart, the server.json BOM read and port_of defaulting by scheme.
4. Restart rule: build or run the app against a running local server.
   - Server version equal to or newer than the app: the app must not restart it (check `launchctl print` start time or the server pid does not change).
   - Server version older than the app: exactly one restart (`launchctl kickstart -k gui/$UID/com.canopy.server`), and `curl 127.0.0.1:8790/healthz` then shows the app version.
5. Report PASS or FAIL per check. Commit only files you changed on fix/bugbash-desktop. Delete scratch folders.
