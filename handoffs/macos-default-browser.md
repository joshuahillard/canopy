# macOS default browser verification

Build this lane on a Mac and run `cargo test --manifest-path src-tauri/Cargo.toml`.
The URL classification tests cover local and LAN servers, external origins,
loading pages, and a foreign URL using Canopy's update path.

In the built Canopy app, open an external HTTPS link in the same window, a
target-blank link, and a link opened by window.open. Each must open in the
browser selected in macOS Default web browser. Canopy must stay on its page.
Verify Canopy's internal navigation and its update action still work.

The macOS command remains `open <url>`, which delegates to the system handler.
Native macOS interaction has not been exercised on Windows.
