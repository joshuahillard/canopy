# Baseline on main (9548e2c, release v0.3.16), 2026-11-07

## Gate (loop.yaml), Windows, MAIN-PC

- `npm test`: tests 933, pass 932, fail 0, skipped 1.
- `npm --prefix web run typecheck`: pass.
- `npm --prefix web run check:tokens`: ok (532 baseline hits).

## Web unit tests

CI runs only the gate, which does not include them. Run here with `node --test "web/src/**/*.test.mjs"` (99 files):

- tests 678, pass 676, fail 2.
- Failing, both in web/src/security-web.test.mjs and both pre-existing: "dangerouslySetInnerHTML only in allowlisted files" and "mascot/Duck.tsx has no innerHTML" (mascot/Duck.tsx innerHTML). Re-checked: still failing.

## End to end (Playwright, headless Chromium in WSL Ubuntu)

A clean copy of main (`git archive HEAD`) in /tmp/agent-scratch/e2e-base inside WSL, `npm ci` for root and web, `npm run build` in web, then `web/node_modules/.bin/playwright test --reporter=line`.

- Full run: 249 tests. 152 passed, 21 failed, 1 skipped, 75 did not run (tests later in a serial describe after a failure).
- Rerun of the 21 failures with `--last-failed --workers=1`: 20 still fail; chatlist.spec.mjs:56 passed (load flake).

Failing on main, consistent in both runs:

| Spec | Was on the known list |
|---|---|
| board.spec.mjs:291 palette finds a vault note | yes |
| canopy.spec.mjs:226 archive and unarchive survive a restart | yes |
| chatlist.spec.mjs:40 300 chats render in one column | no |
| contextmenu.spec.mjs:37 right click a chat tab | no |
| dashboard.spec.mjs:371 facts route feeds Where your time went | no |
| follow-fit.spec.mjs:161 SMALL stays inside the window (1712x1000 and 2560x1440) | yes (listed as :138) |
| project-automations.spec.mjs:49 project switch lists its automations | no |
| project-page.spec.mjs:81 each project page lists only its own chats | no |
| projects.spec.mjs:70 rename and color persist | yes |
| providers.spec.mjs:76 accounts usage meter | yes |
| qol.spec.mjs:130 star, pin and tag a chat | no |
| tabs.spec.mjs:37 (dark, light), :132 (Windows, macOS), :152, :186 | no |
| timeproject.spec.mjs:90 Home leads with productivity | yes |
| updates-signin.spec.mjs:76 GitHub row sign in | no |

Not failing here: board.spec.mjs:91 from the known list passed.

The refactor is measured against this list: the after run must have no failure outside it and no fewer passes.

## Screenshots

Dev server from this worktree on port 8792 with every data path in /tmp/agent-scratch/refactor/devdata (CANOPY_DATA_ROOT, CANOPY_CONFIG, CLAUDE_PROJECTS, CODEX_SESSIONS, CANOPY_USAGE_CACHE, CANOPY_ACCOUNTS, CANOPY_MONOCODE_DB, OBSIDIAN_CONFIG, CLAUDE_CONFIG_DIR, CODEX_HOME). Headless Chromium in WSL, dark, 1x, 1712x1000 and 2560x1440, animations off.

Pages: home, archived, board, inbox, automations, breeze, forest, settings, health, mock home (`?mock=1`), mock chat. Saved to `~/Documents/Personal/Canopy Screenshots/refactor-structure-before-2026-11-07/` (22 files).

Noise floor, from a second before run two minutes later: the sidebar clock (about 40 px), the health page uptime, inbox times, and the mock data's ages and timers. A difference in the after set counts only outside those areas.

## After (lane head, same machine and method)

- Gate: tests 934, pass 933, fail 0, skipped 1 (one new platform test).
- Web unit tests: tests 678, pass 676, fail 2 (the same two security-web failures).
- cargo test: 6 pass, 0 fail, before and after. cargo clippy: the same 4 warnings as main.
- e2e: 249 tests. 153 passed, 20 failed, 1 skipped, 75 did not run. The 20 failures are exactly the 20 that failed twice on main; chatlist.spec.mjs:56, a load flake on main, passed.
- Screenshots: `~/Documents/Personal/Canopy Screenshots/refactor-structure-after-2026-11-07/` (22 files). Every pixel difference from the before set is time-driven text: the sidebar clock, the Commits widget count (this lane added commits to the canopy repo), the health page uptime, inbox ages, and the mock data's ages, timers and order. No layout, color or text change.
