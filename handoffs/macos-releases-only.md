Canopy repo: ~/Developer/josh/canopy. Use the worktree for branch feat/releases-only (~/Developer/worktrees/canopy/feat-releases-only). The Windows part is done. Do the Mac part: the server and tailer login items run from the installed app, and a release updates them. Read deploy/install.sh, deploy/uninstall.sh and src-tauri/src/lib.rs (ensure_server, install_update) first.

1. Update deploy/install.sh. write_plist com.canopy.server runs node /Applications/Canopy.app/Contents/Resources/server/server.mjs and com.canopy.tailer runs python3 /Applications/Canopy.app/Contents/Resources/tailer/tailer.py. The Resources layout may be Contents/Resources/server; verify the real bundle layout after the build in step 3 and use it. Fail with a clear message when /Applications/Canopy.app is missing. Keep the existing node path logic.
2. deploy/uninstall.sh stays unchanged. Confirm it still removes both login items.
3. Build: npm run tauri build -- --target aarch64-apple-darwin. Confirm Canopy.app/Contents/Resources/tailer/tailer.py and server/server.mjs exist.
4. Version handshake: run the old LaunchAgent, install a build with a different version, start the app, confirm launchctl kickstart -k gui/<uid>/com.canopy.server restarts it and curl 127.0.0.1:8790/healthz shows the new version.
5. Auto-update: serve a scratch updater endpoint or use a draft release. Confirm the app installs the update at start without a click and relaunches.
6. Run cargo test in src-tauri and the gate in loop.yaml.
7. Report PASS or FAIL per check. Commit only the files you changed on feat/releases-only. Delete the scratch folder. The release waits until the Mac and Windows parts have both merged.
