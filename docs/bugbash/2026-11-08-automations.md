# Automation bug bash

Branch: `fix/bugbash-automations`. Base: `01c4966` (0.3.17). Coordination: #65.

## Fixed behavior

- A pending run cancelled while the preceding remote run stops no longer launches afterward.
- Trigger validation rejects inherited object properties such as `constructor`, `toString` and `__proto__`.
- Headless transcript parsing accepts ordinary JSON whitespace in top-level user records.
- Remote state writes retry transient rename failures, keep private file permissions and remove temporary files after terminal failure.
- Run history shows elapsed time while a run waits for approval.
- Changing canopies resets the Automation pane, draft, filter and local error. A foreign canopy's editor cannot remain selected.
- Delayed Create/Delete and dirty-state callbacks from an earlier canopy visit cannot replace the current draft. Delayed toggle errors remain in their originating visit. Global list refreshes still run.

The cloud-agent listing test factory now injects its fake command runner. Previously those tests could invoke real `gh` and `codex`. Automation route fixtures also stub background usage readers and use temporary secrets.

## Verification

- Backend regressions were reproduced before fixes. Main-agent Windows owned-area run: 86 tests, 86 passed, 0 failed, 0 skipped.
- Main-agent Linux remote-agent suite in WSL: 13 passed, including POSIX private-file mode checks.
- Offline cloud-agent test factory: 12 passed.
- Waiting-duration regression failed before the fix. Model and template suite: 18 passed.
- Final scope regressions: main headless WSL run, 8 passed in 29.5 seconds at 1712 x 1000 and 2560 x 1440, dark, scale 1. It checks history navigation, draft/filter resets, delayed Create after Garden -> Orchard -> Garden, preserved dirty confirmation and delayed toggle error isolation.
- Final bundle build, typecheck and tokens passed; token check reports 523 existing baseline hits.
- Independent review found the stale-response race; deferred-response regressions reproduced it before the generation guard. Final independent review passed. Delayed Delete uses the same inspected guard but has no separate deferred browser test.
- Changed-file ai-slop-cleaner inspection required no additional edits. Impeccable detector returned no findings.
- Windows Server 2025 CI full gate passed on commit `1292e2c`: 939 tests, 938 passed, 0 failed, 1 skipped, then typecheck and token check. [Run 42455619399](https://github.com/joshuahillard/canopy/actions/runs/42455619399).
- MAIN-PC full gate remains open. The initial run took 1037 seconds and finished only after its verified leaking sessions-test child was stopped: 939 tests, 918 passed, 20 failed, 1 skipped. Failures included load timeouts, sessions cleanup, and path assumptions broken by that run's temporary HOME override. The shared test-isolation prerequisite is owned by the server-core/chat lanes.
- macOS was not run. Linux permission checks are not a substitute for a Mac run.

## Browser evidence

[Window size](automations-1712x1000.png) and [full screen](automations-2560x1440.png) show Orchard's editor after switching from Garden and a waiting run with 12 minutes elapsed. The browser probe found no visible text below 11.5 px or primary text below the required color floor. The screenshots precede the additional stale-response guard; that guard does not change the layout.

The browser regression also exposed a separate boot deep-link overwrite in `main.tsx`. That finding was sent to the shell owner. Scope tests establish their starting route through the real sidebar before asserting Back navigation; the Back assertion remains.

## Scope and rollback

All browser checks use isolated fixtures and headless WSL. The installed release on 8790 was not changed. The owned dev fixture server on 8832 was stopped. No run was sent to a real agent by the new fixtures.

Revert the Automation fix commits to undo these changes. No migration is required. PR #69 remains draft for morning review.

Scratch cleanup is open. Automatic approval review rejected both the earlier fixture cleanup and the later verified partial-dependency cleanup with `blocked by policy`. No alternate deletion mechanism was attempted. The inventory found 33,613 files (395,995,023 bytes), no reparse entries, and no running process naming these scratch/worktree roots. Evidence and screenshots are preserved here; temporary fixtures, logs and abandoned dependency copies remain under `%TEMP%/agent-scratch/codex-bugbash`. Peer checks of Credential Manager found zero `canopy-test` entries.
