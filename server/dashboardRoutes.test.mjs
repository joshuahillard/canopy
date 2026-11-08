import { test } from "node:test";
import assert from "node:assert/strict";
import { createDashboardRoutes } from "./dashboardRoutes.mjs";

const facts = { days: [] };
const make = (getRepoDay) => createDashboardRoutes({
  loadModule: async (name) => name === "./repos.mjs" ? { getRepoDay } : { getFacts: async () => facts },
  setup: { get: () => ({ contentNames: {}, hiddenFolders: [], historySince: null }) },
  localName: () => "test",
});
const call = async (routes, pathname, query) => {
  const out = {};
  const res = { writeHead: (code) => { out.code = code; }, end: (text) => { out.text = text; } };
  await routes.dashboardRoute({ headers: {} }, res, pathname, new URL(`http://x${pathname}?${query}`));
  return out;
};

test("usage facts rejects dates that roll over, accepts real ones", async () => {
  const routes = make(async () => ({}));
  assert.equal((await call(routes, "/api/usage/facts", "from=2026-02-31")).code, 400);
  assert.equal((await call(routes, "/api/usage/facts", "to=2026-13-45")).code, 400);
  assert.equal((await call(routes, "/api/usage/facts", "from=2026-02-28&to=2026-03-01")).code, 200);
});

test("repos/day maps errors to status codes and keeps the body", async () => {
  for (const [error, code] of [["day must be YYYY-MM-DD", 400], ["no such day", 400], ["unknown repo", 404], ["git log failed", 500]]) {
    const out = await call(make(async () => ({ error, commits: [] })), "/api/repos/day", "path=p&day=d");
    assert.equal(out.code, code, error);
    assert.deepEqual(JSON.parse(out.text), { error, commits: [] });
  }
  const ok = await call(make(async () => ({ commits: [1] })), "/api/repos/day", "path=p&day=d");
  assert.equal(ok.code, 200);
});
