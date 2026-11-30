Canopy 0.4.4 check on MAIN-PC. v0.4.4 is released at https://github.com/joshuahillard/canopy-releases/releases/tag/v0.4.4. The Windows e2e job was skipped for this release, so this run is its Windows test. Report what you find. Do not fix code, build an installer, merge, tag or push.

1. Quit Canopy and open it again. At startup it installs the newer release and restarts. If Canopy is already open and shows the update bubble, click it. Confirm the update finishes and Canopy reopens without a "server is not answering" error.
2. Run `curl http://127.0.0.1:8790/healthz` and confirm "version":"0.4.4".
3. Start a Codex chat, send one message, wait for the reply, then send a second message. The second turn must reply, not fail with "unexpected argument".
4. In the icon rail, click New project and then Project settings. Each opens beside the rail and closes on a click outside it. Open New project again, press Escape, and confirm focus returns to the New project button.
5. In the canopy repo, run `git fetch origin --tags`, then `git worktree add <scratch>\v0-4-4-e2e v0.4.4`. In that worktree run `npm ci`, `npm --prefix web ci`, `web/node_modules/.bin/playwright install chromium`, `cd web && npm run build`, then from the worktree root `web/node_modules/.bin/playwright test --reporter=line`. Never run a dev server on port 8790.
6. Rerun each failing test with `--repeat-each=3` and mark it constant (fails every run) or flaky. On CI before the skip, board.spec.mjs:1013 (drawer opacity) failed, and tabs.spec.mjs:193 and board.spec.mjs:654 were flaky. Say whether each of those three still fails here, with the error line.
7. Remove the scratch worktree with `git worktree remove --force <scratch>\v0-4-4-e2e`.
8. Take one screenshot of Windows Settings > Apps > Installed apps showing Canopy 0.4.4, with Canopy open beside it.
9. Report the PC name, PASS or FAIL per step, the healthz output, the e2e pass and fail counts, each failing test as constant or flaky with its error line, and the screenshot path.
