Canopy repo on the Windows PC. Test release 0.4.1 before it merges. Do not merge, tag or push to main.

1. git fetch origin, then check out release/v0-4-1 in its own worktree. Run npm ci, npm --prefix web ci and the gate in loop.yaml.
2. Build the desktop app: npm run tauri build. Install the build over the current Canopy.
3. Attachments: in a Claude chat, paste an image, drop a text file and pick a file with the picker. Send. Confirm the chips show, the agent reads all three, and a queued message keeps its attachment.
4. Sidebar: Mark unread and Mark read on an old chat, archive then Unarchive a chat, switch Density to Compact and confirm rows shrink.
5. Theme: set Appearance to System. Switch Windows between Light and Dark in Settings > Personalization > Colors with Canopy open. On Home, the Chats/Automations and Today/7 days/30 days/All time segments and the New chat button must switch to dark text on light. macOS CI saw them keep light text after a live switch; report PASS or FAIL with a screenshot.
6. Updates: open Settings > Providers. If a Claude update shows, run it. Confirm Canopy either reports the new version or names the other install path.
7. Run the e2e suite once: cd web && npm run build, then web/node_modules/.bin/playwright test --reporter=line from the repo root.
8. Report PASS or FAIL per step with the failing output. Commit nothing unless a step fails and the fix is small; then commit it on release/v0-4-1 and push.
