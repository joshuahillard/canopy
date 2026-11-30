Canopy 0.4.4 check on this Windows PC (MAIN-PC or STREAM-PC). Run it after v0.4.4 is released at https://github.com/joshuahillard/canopy/releases/tag/v0.4.4. Do not build, merge, tag or push.

1. Quit Canopy and open it again. At startup it installs the newer release and restarts. If Canopy is already open and shows the update bubble, click it. Confirm the update finishes and Canopy reopens without a "server is not answering" error.
2. Run `curl http://127.0.0.1:8790/healthz` and confirm "version":"0.4.4".
3. Start a Codex chat, send one message, wait for the reply, then send a second message. The second turn must reply, not fail with "unexpected argument".
4. In the icon rail, click New project and then Project settings. Each opens beside the rail and closes on a click outside it.
5. In the repo, git fetch origin and check out origin/main in a scratch worktree. Run npm ci, npm --prefix web ci, cd web && npm run build, then from the repo root web/node_modules/.bin/playwright test e2e/tabs.spec.mjs --reporter=line --repeat-each=3. Report whether "only the open tab is a bubble and a long title fades (light)" fails every time or only sometimes, with the error.
6. Take one screenshot of Windows Settings > Apps > Installed apps showing Canopy 0.4.4, with Canopy open beside it.
7. Report the PC name, PASS or FAIL per step, the healthz output and the screenshot path.
