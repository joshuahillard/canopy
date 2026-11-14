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

test("/api/repos answers at once then rescans usage in the background", async () => {
  let usageCalls = 0;
  const routes = createDashboardRoutes({
    loadModule: async (name) => {
      if (name === "./repos.mjs") return { getRepos: async ({ folders }) => ({ generatedAt: 1, repos: folders }) };
      if (name === "./usage.mjs") return { getUsage: async () => { usageCalls++; return { days: [{ day: "2026-01-01", byFolder: { "/a": {} } }] }; } };
      throw new Error(name);
    },
    setup: { get: () => ({ contentNames: {}, hiddenFolders: [], historySince: null }) },
    localName: () => "test",
  });
  const out = await call(routes, "/api/repos", "");
  assert.equal(out.code, 200);
  assert.deepEqual(JSON.parse(out.text), { generatedAt: 1, repos: [] });
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(usageCalls >= 1);
  const again = await call(routes, "/api/repos", "");
  assert.deepEqual(JSON.parse(again.text), { generatedAt: 1, repos: ["/a"] });
  assert.equal(usageCalls, 1);
});

test("reset ignores a stale repos scan", async () => {
  let usageCalls = 0;
  const routes = createDashboardRoutes({
    loadModule: async (name) => {
      if (name === "./repos.mjs") return { getRepos: async ({ folders }) => ({ generatedAt: 1, repos: folders }) };
      if (name === "./usage.mjs") return {
        getUsage: async () => {
          usageCalls++;
          await new Promise((r) => setTimeout(r, 40));
          return { days: [{ day: "2026-01-01", byFolder: { "/stale": {} } }] };
        },
      };
      throw new Error(name);
    },
    setup: { get: () => ({ contentNames: {}, hiddenFolders: [], historySince: null }) },
    localName: () => "test",
  });
  await call(routes, "/api/repos", "");
  routes.reset();
  await new Promise((r) => setTimeout(r, 100));
  const out = await call(routes, "/api/repos", "");
  assert.deepEqual(JSON.parse(out.text).repos, []);
});

test("/api/repos dedupes concurrent cold loads", async () => {
  let usageCalls = 0;
  const routes = createDashboardRoutes({
    loadModule: async (name) => {
      if (name === "./repos.mjs") return { getRepos: async ({ folders }) => ({ generatedAt: 1, repos: folders }) };
      if (name === "./usage.mjs") return { getUsage: async () => { usageCalls++; return { days: [{ day: "2026-01-01", byFolder: { "/b": {} } }] }; } };
      throw new Error(name);
    },
    setup: { get: () => ({ contentNames: {}, hiddenFolders: [], historySince: null }) },
    localName: () => "test",
  });
  const [a, b] = await Promise.all([call(routes, "/api/repos", ""), call(routes, "/api/repos", "")]);
  assert.deepEqual(JSON.parse(a.text), JSON.parse(b.text));
  assert.equal(usageCalls, 1);
});

test("an error that carries a status keeps it, others are 500", async () => {
  const routes = (err) => createDashboardRoutes({
    loadModule: async () => ({ getPulls: async () => { throw err; }, originRepo: async () => null }),
    localFolder: () => null,
    setup: { get: () => ({ contentNames: {}, hiddenFolders: [], historySince: null }) },
    localName: () => "test",
  });
  const bad = Object.assign(new Error("invalid branch"), { status: 400 });
  const out = await call(routes(bad), "/api/pulls", "branch=..");
  assert.equal(out.code, 400);
  assert.equal(JSON.parse(out.text).error, "invalid branch");
  assert.equal((await call(routes(new Error("boom")), "/api/pulls", "")).code, 500);
});
