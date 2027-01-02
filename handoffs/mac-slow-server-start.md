# Mac check: the app waits for the real server

The desktop app used to start a bundled server with an empty data folder when the LaunchAgent server took longer than 15 seconds to answer. It now waits up to 180 seconds for a server that launchd owns, then shows the error with Retry.

On the Mac, on branch `fix/slow-server-start`:

1. Run `cargo test` in `src-tauri`. Expect every test to pass.
2. Quit Canopy. Run `launchctl kill STOP gui/$(id -u)/com.canopy.server`, then open the built app.
3. After 30 seconds, run `launchctl kill CONT gui/$(id -u)/com.canopy.server`. Expect the app to load with your usual projects and chats.
4. Run `lsof -nP -iTCP:8790 -sTCP:LISTEN`. Expect one node process.
