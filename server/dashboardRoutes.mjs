import { createHash } from "node:crypto";
import { json, cachedJson, pack } from "./http.mjs";

export function createDashboardRoutes({ loadModule, setup, titler, localFolder, settle, shownSessions, nextVersion, localName }) {
  let metricsMemo = null;
  let metricsPending = null;
  /** Cwds from the last usage answer, so /api/repos can return cached git counts without waiting for a full rescan. */
  let repoFolders = [];
  let reposCache = null;
  let reposScan = null;
  let reposLastRefresh = 0;
  let reposGen = 0;

  function reset() {
    metricsMemo = null;
    reposGen++;
    reposCache = null;
    repoFolders = [];
    reposLastRefresh = 0;
    reposScan = null;
  }

  async function refreshRepos() {
    const gen = reposGen;
    try {
      const usage = await (await loadModule("./usage.mjs")).getUsage({ hiddenFolders: setup.get().hiddenFolders, historySince: setup.get().historySince });
      if (gen !== reposGen) return;
      const folders = [...new Set(usage.days.flatMap((d) => Object.keys(d.byFolder)))];
      repoFolders = folders;
      const body = await (await loadModule("./repos.mjs")).getRepos({ folders });
      if (gen !== reposGen) return;
      reposCache = { at: Date.now(), body, folders };
      reposLastRefresh = reposCache.at;
    } catch (err) {
      if (gen !== reposGen) return;
      console.error(`canopy: repos refresh failed: ${err.message}`);
    }
  }

  function scheduleReposRefresh() {
    if (reposScan || Date.now() - reposLastRefresh < 60_000) return;
    reposLastRefresh = Date.now();
    const gen = reposGen;
    reposScan = refreshRepos().finally(() => { if (gen === reposGen) reposScan = null; });
  }

  async function dashboardRoute(req, res, pathname, url) {
    if (pathname !== "/api/metrics" && pathname !== "/api/pulls" && pathname !== "/api/usage" && pathname !== "/api/usage/facts" && pathname !== "/api/repos" && pathname !== "/api/repos/day") return false;
    try {
      // night-dash: usage and repo block graphs
      if (pathname === "/api/repos/day") {
        const out = await (await loadModule("./repos.mjs")).getRepoDay({ path: url.searchParams.get("path"), day: url.searchParams.get("day") });
        const code = { "day must be YYYY-MM-DD": 400, "no such day": 400, "unknown repo": 404, "git log failed": 500 }[out?.error] ?? 200;
        return json(res, code, out), true;
      }
      if (pathname === "/api/usage/facts") {
        const [from, to] = ["from", "to"].map((k) => url.searchParams.get(k));
        for (const d of [from, to]) if (d !== null && !(/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d)) return json(res, 400, { error: "from and to must be YYYY-MM-DD" }), true;
        const titles = Object.fromEntries(Object.entries(titler?.titles() ?? {}).map(([k, v]) => [k.slice(k.indexOf(":") + 1), v]));
        const { contentNames, hiddenFolders, historySince } = setup.get();
        const facts = await (await loadModule("./usage.mjs")).getFacts({ from: from ?? undefined, to: to ?? undefined, hiddenFolders, historySince, names: contentNames, titles, host: localName() });
        const body = pack(facts);
        cachedJson(req, res, body, `W/"facts-${createHash("sha1").update(JSON.stringify({ ...facts, generatedAt: 0 })).digest("base64url").slice(0, 16)}"`);
        return true;
      }
      if (pathname === "/api/usage" || pathname === "/api/repos") {
        if (pathname === "/api/repos") {
          const folders = reposCache?.folders ?? repoFolders;
          const body = reposCache?.body ?? await (await loadModule("./repos.mjs")).getRepos({ folders });
          json(res, 200, body);
          scheduleReposRefresh();
          return true;
        }
        const usage = await (await loadModule("./usage.mjs")).getUsage({ hiddenFolders: setup.get().hiddenFolders, historySince: setup.get().historySince });
        repoFolders = [...new Set(usage.days.flatMap((d) => Object.keys(d.byFolder)))];
        const body = pack(usage);
        // Weak validator: only generatedAt can differ between two answers with the same tag.
        cachedJson(req, res, body, `W/"usage-${createHash("sha1").update(JSON.stringify({ ...usage, generatedAt: 0 })).digest("base64url").slice(0, 16)}"`);
        return true;
      }
      if (pathname === "/api/metrics") {
        if (!metricsMemo || Date.now() - metricsMemo.at >= 10_000) {
          metricsPending ??= (async () => {
            const { computeMetrics } = await loadModule("./metrics.mjs");
            metricsMemo = { at: Date.now(), body: pack(computeMetrics(settle(), shownSessions(), Date.now(), { machines: setup.get().machines, correctionsQueue: setup.get().correctionsQueue })), version: nextVersion() };
          })().finally(() => { metricsPending = null; });
          await metricsPending;
        }
        cachedJson(req, res, metricsMemo.body, `"metrics-${metricsMemo.version}"`);
        return true;
      }
      const { getPulls, originRepo } = await loadModule("./pulls.mjs");
      // A chat's folder on this machine names its repo, so only that repo is searched.
      const folder = localFolder(url.searchParams.get("cwd") ?? "");
      const repo = folder ? await originRepo(folder) : null;
      json(res, 200, await getPulls({ branch: url.searchParams.get("branch") ?? undefined, ...(repo && { repo }) }));
      return true;
    } catch (err) {
      json(res, err.code === "ERR_MODULE_NOT_FOUND" ? 503 : err.status ?? 500, { error: err.code === "ERR_MODULE_NOT_FOUND" ? "dashboard module unavailable" : err.message });
      return true;
    }
  }

  return { dashboardRoute, reset };
}