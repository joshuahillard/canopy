# Continue the Infrastructure page and Work graph on the PC

Paused on the Mac on 2026-12-09 to move build work to the PC. Branch `feat/infra-and-work-graph` is pushed. Do not open a PR, tag, merge or push to main: PR checks cost money and PR #114 (Linux-only PR checks) is still waiting for Josh. A branch push runs no workflow. Never run a dev server on port 8790.

## Where it stands

- Systems tab: done. Josh picked variant A, a list grouped by source with a detail pane and an action row (run now, pause, snooze, open log, reveal plist, copy command, fix with agent). Variant B is deleted.
- Work graph tab: two navigation variants behind `?nav=a|b`, with the note panel, needs attention lens, glow, pulse and tween motion. Josh has not picked one yet. The builder was stopped while moving attention labels after the `must` labels in the canvas label pass, so they get priority but are still culled on collision. Finish or drop that change.
- Plans and the decisions both foremen agreed are in `handoffs/infra-graph/` (`DECISIONS.md`, `item5-NAV-PLAN.md`, `item5-NAV-CONTRACT.md`).
- Gate on the Mac at the last commit: `npm test` 1335 tests, 1325 pass, 0 fail; `npm run test:web` 888 pass; typecheck pass; check:tokens ok.

## Steps

1. Fetch the branch, add a worktree on `feat/infra-and-work-graph`, run `npm ci` and `npm --prefix web ci`, then run the gate and keep the summary lines.
2. Fix the Vercel dashboards read in `server/infraSources.mjs` (`readDashboards`) and `server/infraRoutes.mjs`. Measured on the Mac on 12/9:
   - Each `vercel logs --since 24h --query <event> --json` call took 44 to 50 s. Three run in parallel under a 60 s timeout.
   - Adding `--limit 20` returned the same 18 lines in 18 s. A 2 h window still took 24 s.
   - Cause 1: on first load the route returns `[]` with "Loading from Vercel" after `firstWaitMs`, so the source chip reads 0.
   - Cause 2: `readDashboards` uses `Promise.all`, so one timed-out event rejects every dashboard card. `refresh()` keeps the last good value, but on a first failure there is none, so the piece shows 0.
   - Fix: pass `--limit 20`. Catch per event and return that event's card with status unknown and detail `Vercel read failed: <message>` while the other events still show. While the first read is pending, return one placeholder card per configured event (status unknown, detail "Loading from Vercel") instead of `[]`.
   - Test with the fake `run` only: one event times out, the first load is slow, and a refresh fails after a good read. The PC has no access to the work Vercel project, so the live check waits for the Mac.
3. Work graph: finish the label change, run the gate, and take `nav-a` and `nav-b` screenshots at 1712x1000 against a test vault on the PC (no work notes). When Josh picks, delete the other variant and the shared `nav` URL param in `web/src/infra/route.ts`, as DECISIONS Q7 says.
4. Windows side: do steps 3 to 6 of `handoffs/windows-infra-graph.md` (scheduled task reader, local e2e run, Windows vault paths, screenshots).
5. Run the gate again, commit with Conventional Commits, and push `feat/infra-and-work-graph` only. Report the SHA, the gate lines and the screenshot paths.

## Left for the Mac

- Run now and pause against a real launchd job, and paused detection on a real paused job.
- The live Vercel read after step 2.
- The dataset card, which reads the work dataset database named in the Mac's local `infra.json`. It read correctly on 12/9.
- Restart the 8807 demo server with the new build.
