// POST /api/infra/action: run, pause, resume, refresh, snooze, unsnooze. Process work goes through the injected argv-only runner.
import fs from "node:fs";
import path from "node:path";
import { readJson, writeAtomic } from "./jsonFile.mjs";

export const JOB_LABEL = /^com\.josh(hillard)?\.[\w.-]+$/;
const ACTIONS = new Set(["run", "pause", "resume", "refresh", "snooze", "unsnooze"]);
const LAUNCHCTL = new Set(["run", "pause", "resume"]);
const REFRESH_MS = 600_000;

/** Fake runner for UI tests: records calls, answers ok, fails the action named in env.CANOPY_INFRA_FAKE_FAIL, waits env.CANOPY_INFRA_FAKE_DELAY_MS. */
export function fakeRunner(env = process.env) {
  const run = async (cmd, args, opts = {}) => {
    run.calls.push({ cmd, args, cwd: opts.cwd ?? null, action: opts.action ?? null });
    const delay = Number(env.CANOPY_INFRA_FAKE_DELAY_MS);
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    if (env.CANOPY_INFRA_FAKE_FAIL && env.CANOPY_INFRA_FAKE_FAIL === opts.action) throw new Error(`fake ${opts.action} failure`);
    return "";
  };
  run.calls = [];
  return run;
}

const today = (t) => new Date(t).toLocaleDateString("en-CA");

export function createInfraActions({ runner, snoozeFile, jobExtra, getConfig, lastRunOf, now = Date.now, mac, uid = process.getuid?.() }) {
  const fail = (code, error, action) => ({ code, body: { ok: false, action, error } });

  async function perform({ id, action, hours } = {}) {
    if (!ACTIONS.has(action)) return fail(400, "bad action", action);
    if (typeof id !== "string" || !id || id.length > 200) return fail(400, "bad id", action);
    const exec = (cmd, args, extra = {}) => runner(cmd, args, { action, ...extra });
    try {
      if (action === "snooze" || action === "unsnooze") {
        const h = Number(hours);
        if (action === "snooze" && !(Number.isFinite(h) && h >= 1 && h <= 72)) return fail(400, "hours must be 1 to 72", action);
        const all = readJson(snoozeFile, {});
        const snoozedUntil = action === "snooze" ? now() + h * 3_600_000 : null;
        if (snoozedUntil) all[id] = { until: snoozedUntil, atRunAt: lastRunOf(id) ?? null }; else delete all[id];
        fs.mkdirSync(path.dirname(snoozeFile), { recursive: true });
        writeAtomic(snoozeFile, JSON.stringify(all));
        return { code: 200, body: { ok: true, action, snoozedUntil } };
      }
      if (action === "refresh") {
        if (!id.startsWith("lake:")) return fail(400, "refresh is for lake sources", action);
        const lakeDir = (await getConfig()).lakeDir;
        if (!lakeDir) return fail(400, "no lakeDir in the infra config", action);
        await exec("python3", ["scripts/refresh_local.py"], { cwd: lakeDir, timeout: REFRESH_MS });
        await exec("python3", ["scripts/trends.py", today(now())], { cwd: lakeDir, timeout: REFRESH_MS });
        return { code: 200, body: { ok: true, action }, bust: true };
      }
      const label = id.startsWith("job:") ? id.slice(4) : "";
      if (!JOB_LABEL.test(label)) return fail(400, "bad job label", action);
      if (!mac) return fail(400, "launchctl actions need macOS", action);
      const plistPath = (await jobExtra(label))?.plistPath;
      if (!plistPath) return fail(404, "no plist for that job", action);
      const domain = `gui/${uid}`, target = `${domain}/${label}`;
      if (action === "run") await exec("launchctl", ["kickstart", "-k", target]);
      else if (action === "pause") { await exec("launchctl", ["disable", target]); await exec("launchctl", ["bootout", domain, plistPath]); }
      else { await exec("launchctl", ["enable", target]); await exec("launchctl", ["bootstrap", domain, plistPath]); }
      return { code: 200, body: { ok: true, action }, bust: true };
    } catch (err) {
      return { code: 200, body: { ok: false, action, error: String(err?.message ?? err).slice(0, 200) }, bust: LAUNCHCTL.has(action) || action === "refresh" };
    }
  }
  return perform;
}
