@AGENTS.md

## Verify

- Test: `npm test`
- Typecheck: `npm --prefix web run typecheck`
- Design tokens: `npm --prefix web run check:tokens`
- Web unit tests: `npm run test:web`
- Python tools and tailer: `npm run test:py`
- Run one test file: `node --test server/<name>.test.mjs`
- End to end (after `cd web && npm run build`): `web/node_modules/.bin/playwright test e2e/<name>.spec.mjs --reporter=line`

The gate in `loop.yaml` is what CI and the stop hook run. Branches, commits, PRs and releases follow `~/agent-rules/github-workflow.md`.
