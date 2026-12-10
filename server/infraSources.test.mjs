import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseLaunchctl, parseSchtasksCsv, readSchtasks, cadenceOf, parseVercelLines, readLaunchd, readDashboards, pendingDashboards, readLake, readDatasets, readCloud } from "./infraSources.mjs";

// Synthetic data only. No test runs launchctl, vercel, the keychain or a database.
fs.mkdirSync("/tmp/agent-scratch", { recursive: true });
const tmp = fs.mkdtempSync("/tmp/agent-scratch/infra-sources-");
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));

const NOW = Date.parse("2026-12-09T12:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const logAt = (name, ageMs) => {
  const f = path.join(tmp, name);
  fs.writeFileSync(f, "x");
  const t = new Date(NOW - ageMs);
  fs.utimesSync(f, t, t);
  return f;
};

const launchd = (rows, plists) => readLaunchd({
  mac: true, now: () => NOW, list: () => Object.keys(plists).map((k) => `${k}.plist`),
  run: async () => `PID\tStatus\tLabel\n${rows.join("\n")}\n`,
  readPlist: async (f) => { const p = plists[path.basename(f, ".plist")]; if (!p) throw new Error("no plist"); return p; },
  stat: (p) => (fs.existsSync(p) ? fs.statSync(p) : null),
});
const byName = (cards, n) => cards.find((c) => c.name === n);

// Synthetic schtasks output: the header repeats per folder, Task To Run holds unescaped quotes, a two-trigger task has two rows.
const SCH_HEAD = '"HostName","TaskName","Next Run Time","Status","Last Run Time","Last Result","Task To Run","Schedule Type","Repeat: Every"';
const sch = (name, status, last, result, type, repeat) => `"PC","\\${name}","N/A","${status}","${last}","${result}","conhost.exe --headless pwsh -File "C:\\x\\run.ps1"","${type}","${repeat}"`;
const SCH = [
  SCH_HEAD,
  sch("Home Sync", "Ready", "12/9/2026 6:45:01 AM", "0", "One Time Only, Minute ", "0 Hour(s), 30 Minute(s)"),
  sch("Home Sync", "Ready", "12/9/2026 6:45:01 AM", "0", "Daily ", "Disabled"),
  sch("Home Daily", "Ready", "12/8/2026 6:18:35 PM", "1", "Daily ", "Disabled"),
  sch("Home Server", "Running", "12/9/2026 11:29:30 AM", "267009", "At logon time", "N/A"),
  sch("Home New", "Ready", "11/30/1999 12:00:00 AM", "267011", "On demand only", "N/A"),
  sch("Home Off", "Disabled", "10/7/2026 11:33:21 AM", "-1073741510", "At logon time", "N/A"),
  SCH_HEAD,
  sch("Microsoft\\Windows\\Defrag", "Ready", "12/9/2026 1:00:00 AM", "0", "Weekly", "Disabled"),
].join("\r\n");

test("parseLaunchctl reads pid, exit and label", () => {
  assert.deepEqual(parseLaunchctl("PID\tStatus\tLabel\n-\t1\tcom.josh.a\n123\t0\tcom.apple.b\n"), [
    { pid: null, exit: 1, label: "com.josh.a" }, { pid: 123, exit: 0, label: "com.apple.b" },
  ]);
});

test("cadenceOf: interval, one weekday, weekday list, daily, none", () => {
  assert.equal(cadenceOf({ StartInterval: 900 }).seconds, 900);
  assert.equal(cadenceOf({ StartCalendarInterval: { Weekday: 1, Hour: 6 } }).seconds, 7 * 86400);
  assert.equal(cadenceOf({ StartCalendarInterval: [1, 2, 3].map((Weekday) => ({ Weekday })) }).seconds, 3 * 86400);
  assert.equal(cadenceOf({ StartCalendarInterval: { Hour: 6 } }).seconds, 86400);
  assert.deepEqual(cadenceOf({ StartCalendarInterval: { Minute: 0 } }), { seconds: 3600, text: "hourly" });
  assert.deepEqual(cadenceOf({ StartCalendarInterval: { Weekday: 1, Minute: 0 } }), { seconds: 7 * 86400, text: "weekly" });
  assert.equal(cadenceOf({ KeepAlive: true, RunAtLoad: true }), null);
});

test("launchd: non-mac with no task prefixes reads nothing, other labels are ignored", async () => {
  assert.deepEqual(await readLaunchd({ mac: false, run: async () => { throw new Error("must not run"); } }), []);
  const cards = await launchd(["-\t0\tcom.apple.x", "-\t0\tcom.josh.keep"], { "com.josh.keep": { StandardOutPath: logAt("keep.log", HOUR) } });
  assert.deepEqual(cards.map((c) => c.name), ["keep"]);
});

test("parseSchtasksCsv: one row per task, repeated header skipped, quotes inside a field kept", () => {
  const rows = parseSchtasksCsv(SCH);
  assert.deepEqual(rows.map((r) => r.TaskName), ["Home Sync", "Home Daily", "Home Server", "Home New", "Home Off", "Microsoft\\Windows\\Defrag"]);
  assert.equal(rows[0]["Task To Run"], 'conhost.exe --headless pwsh -File "C:\\x\\run.ps1"');
  assert.equal(rows[0]["Repeat: Every"], "0 Hour(s), 30 Minute(s)");
  assert.deepEqual(parseSchtasksCsv(""), []);
});

test("schtasks: prefixes filter, result 0 ok, other result failed, Running running, never run and disabled unknown", async () => {
  let argv;
  const cards = await readSchtasks({ prefixes: ["Home "], now: () => Date.parse("12/9/2026 12:00:00 PM"), run: async (cmd, args) => { argv = [cmd, ...args]; return SCH; } });
  assert.deepEqual(argv, ["schtasks", "/query", "/fo", "csv", "/v"]);
  assert.deepEqual(cards.map((c) => [c.name, c.status]), [["Home Sync", "ok"], ["Home Daily", "failed"], ["Home Server", "running"], ["Home New", "unknown"], ["Home Off", "unknown"]]);
  const sync = byName(cards, "Home Sync");
  assert.equal(sync.id, "task:Home Sync");
  assert.equal(sync.kind, "job");
  assert.equal(sync.source, "Task Scheduler");
  assert.equal(sync.lastRunAt, Date.parse("12/9/2026 6:45:01 AM"));
  assert.equal(sync.cadence, "every 30 min");
  assert.equal(sync.cadenceSec, 1800);
  assert.equal(byName(cards, "Home Daily").detail, "Last result 0x1");
  assert.equal(byName(cards, "Home Daily").red, true);
  assert.equal(byName(cards, "Home Daily").cadence, "Daily");
  assert.equal(byName(cards, "Home Server").cadence, "At logon time");
  assert.equal(byName(cards, "Home New").detail, "Never run");
  assert.equal(byName(cards, "Home New").lastRunAt, null);
  assert.equal(byName(cards, "Home Off").detail, "Disabled");
  assert.equal(byName(cards, "Home Off").paused, true);
});

test("schtasks: no prefixes reads nothing; launchd on Windows reads the configured prefixes", async () => {
  assert.deepEqual(await readSchtasks({ run: async () => { throw new Error("must not run"); } }), []);
  const cards = await readLaunchd({ mac: false, windowsTasks: { prefixes: ["Home Server"] }, run: async () => SCH });
  assert.deepEqual(cards.map((c) => c.id), ["task:Home Server"]);
});

test("launchd: exit 1 is failed and red; pid is running; no log is unknown Never run", async () => {
  const cards = await launchd(["-\t1\tcom.josh.bad", "77\t0\tcom.josh.live", "-\t0\tcom.josh.new"], {
    "com.josh.bad": { StandardOutPath: logAt("bad.log", HOUR) },
    "com.josh.live": { StandardOutPath: logAt("live.log", HOUR) },
    "com.josh.new": { StandardOutPath: path.join(tmp, "absent.log") },
  });
  assert.equal(byName(cards, "bad").status, "failed");
  assert.equal(byName(cards, "bad").red, true);
  assert.equal(byName(cards, "live").status, "running");
  assert.equal(byName(cards, "live").red, false);
  assert.equal(byName(cards, "new").status, "unknown");
  assert.equal(byName(cards, "new").detail, "Never run");
  assert.equal(byName(cards, "new").lastRunAt, null);
});

test("launchd: late by cadence, using the newest of the two logs", async () => {
  const cards = await launchd(["-\t0\tcom.josh.slow", "-\t0\tcom.josh.fine", "-\t0\tcom.josh.weekly", "-\t0\tcom.josh.daemon"], {
    "com.josh.slow": { StartInterval: 3600, StandardOutPath: logAt("slow.log", 3 * HOUR) },
    "com.josh.fine": { StartInterval: 3600, StandardOutPath: logAt("fine-old.log", 9 * HOUR), StandardErrorPath: logAt("fine-new.log", HOUR) },
    "com.josh.weekly": { StartCalendarInterval: { Weekday: 1 }, StandardOutPath: logAt("weekly.log", 10 * DAY) },
    "com.josh.daemon": { KeepAlive: true, StandardOutPath: logAt("daemon.log", 30 * DAY) },
  });
  assert.equal(byName(cards, "slow").status, "late");
  assert.equal(byName(cards, "fine").status, "ok");
  assert.equal(byName(cards, "fine").lastRunAt, NOW - HOUR);
  assert.equal(byName(cards, "weekly").status, "ok");
  assert.equal(byName(cards, "daemon").status, "ok");
  assert.equal(byName(cards, "daemon").cadence, null);
});

const inner = (event, o) => JSON.stringify({ event, actorId: "secret-actor", requestId: "secret-req", ...o });
const line = (event, o) => JSON.stringify({ timestamp: 1, message: inner(event, o), logs: [{ message: inner(event, o) }] });
const iso = (h) => new Date(NOW - h * HOUR).toISOString();
const DASH = { scope: "acme", project: "web", link: "https://example.com/acme/web/logs", events: [{ event: "ce_ops_snapshot", name: "CE Ops" }, { event: "fde_calendar_snapshot", name: "FDE Calendar" }, { event: "delivery_horizon_snapshot", name: "Delivery Horizon" }] };
const DS = { label: "Acme datasets", keychainService: "svc", keychainAccount: "acct-url", table: "acme_records" };
const dash = (outFor) => readDashboards({ config: DASH, run: async (cmd, args) => outFor(args[args.indexOf("--query") + 1]) });

test("dashboards: UPDATED ok, FAILED red, MI_UNAVAILABLE red, nothing in 24 h late", async () => {
  const cards = await dash((event) => ({
    ce_ops_snapshot: `Fetching logs...\n${line(event, { at: iso(2), phase: "complete", outcomeCode: "UPDATED", durationMs: 900 })}\n`,
    fde_calendar_snapshot: `${line(event, { at: iso(1), phase: "complete", outcomeCode: "FAILED" })}\n`,
    delivery_horizon_snapshot: "",
  }[event]));
  assert.deepEqual(cards.map((c) => c.name), ["CE Ops", "FDE Calendar", "Delivery Horizon"]);
  assert.equal(cards[0].status, "ok");
  assert.equal(cards[1].status, "failed");
  assert.equal(cards[1].red, true);
  assert.equal(cards[2].status, "late");
  assert.equal(cards[2].lastRunAt, null);
  const mi = await dash((e) => `${line(e, { at: iso(1), phase: "complete", outcomeCode: "MI_UNAVAILABLE" })}\n`);
  assert.equal(mi[0].status, "failed");
  assert.equal(mi[0].red, true);
  assert.equal(mi[0].link, "https://example.com/acme/web/logs");
});

test("vercel lines: skip start phase and noise, dedupe, cap 14, newest first, drop actor and request ids", () => {
  const rows = [
    "Fetching logs for web",
    line("ce_ops_snapshot", { at: iso(30), phase: "start", outcomeCode: "STARTED" }),
    line("other_event", { at: iso(0.5), phase: "complete", outcomeCode: "OK" }),
    ...Array.from({ length: 20 }, (_, i) => line("ce_ops_snapshot", { at: iso(i + 1), phase: "complete", outcomeCode: "OK", durationMs: 5 })),
    line("ce_ops_snapshot", { at: iso(1), phase: "complete", outcomeCode: "OK", durationMs: 5 }),
  ].join("\n");
  const runs = parseVercelLines(rows, "ce_ops_snapshot");
  assert.equal(runs.length, 14);
  assert.ok(runs.every((r, i) => i === 0 || runs[i - 1].at > r.at));
  assert.equal(runs[0].at, NOW - HOUR);
  assert.doesNotMatch(JSON.stringify(runs), /secret-actor|secret-req/);
});

const freshness = (sources) => {
  const file = path.join(tmp, "freshness.json");
  fs.writeFileSync(file, JSON.stringify({ sources }));
  return readLake({ file });
};

test("lake: HEALTHY ok, PARTIAL late, STALE red, other unknown", async () => {
  const src = (state) => ({ label: `L ${state}`, state, reason: `why ${state}`, last_evidence_at: "2026-12-09T10:00:00Z", target: "8 hours", target_seconds: 28800 });
  const cards = await freshness({ a: src("HEALTHY"), b: src("PARTIAL"), c: src("STALE"), d: src("WHATEVER") });
  assert.deepEqual(cards.map((c) => c.status), ["ok", "late", "failed", "unknown"]);
  assert.equal(cards[2].red, true);
  assert.equal(cards[0].detail, "why HEALTHY");
  assert.equal(cards[0].lastRunAt, Date.parse("2026-12-09T10:00:00Z"));
  assert.equal(cards[0].kind, "lake");
});

const URL_SECRET = "postgres://user:hunter2@db.example.com:5432/mi";
const fakePg = (rows, { fail } = {}) => {
  const log = { ended: 0 };
  return { log, connect: async () => ({ query: async () => { if (fail) throw new Error(fail); return { rows }; }, end: async () => { log.ended++; } }) };
};

test("datasets: no URL gives a not-connected card with the exact fix", async () => {
  const cards = await readDatasets({ config: DS, keychain: { get: async () => null }, connect: async () => { throw new Error("must not connect"); }, now: () => NOW });
  assert.equal(cards.length, 1);
  assert.equal(cards[0].status, "not-connected");
  assert.equal(cards[0].detail, "Not connected");
  assert.equal(cards[0].fix, "security add-generic-password -U -s svc -a acct-url -w");
});

test("datasets: fresh is ok, stale is red, runs newest first", async () => {
  const snaps = (name, ages) => ages.map((d) => ({ dataset: name, as_of: new Date(NOW - d * DAY), rows: 10 }));
  const pg = fakePg([...snaps("fresh", [0.5, 1.5, 2.5]), ...snaps("old", [9, 10, 11])]);
  const cards = await readDatasets({ config: DS, keychain: { get: async () => URL_SECRET }, connect: pg.connect, now: () => NOW });
  assert.equal(byName(cards, "fresh").status, "ok");
  assert.equal(byName(cards, "old").status, "failed");
  assert.equal(byName(cards, "old").red, true);
  assert.equal(byName(cards, "fresh").runs.length, 3);
  assert.equal(byName(cards, "fresh").runs[0].at, NOW - 0.5 * DAY);
  assert.equal(pg.log.ended, 1);
});

test("datasets: a query error that quotes the URL is not echoed", async () => {
  const pg = fakePg([], { fail: `connect failed for ${URL_SECRET} refused` });
  const cards = await readDatasets({ config: DS, keychain: { get: async () => URL_SECRET }, connect: pg.connect, now: () => NOW });
  assert.equal(cards[0].status, "failed");
  const text = JSON.stringify(cards);
  assert.doesNotMatch(text, /hunter2|db\.example\.com|postgres:\/\//);
  assert.equal(pg.log.ended, 1);
});

test("cloud: runs group per source and repo, latest first, capped, plus the routines gap card", async () => {
  const runs = [
    ...Array.from({ length: 16 }, (_, i) => ({ id: `a${i}`, name: "nightly", source: "github", status: i === 0 ? "failed" : "success", startedAt: NOW - i * HOUR, url: `u${i}`, repo: "acme/tools" })),
    { id: "b", name: "codex job", source: "codex", status: "running", startedAt: NOW - 5 * HOUR, url: null },
  ];
  const cards = await readCloud({ cloudAgents: { list: async () => ({ runs, sources: [{ source: "github", label: "GitHub Actions" }] }) } });
  const nightly = byName(cards, "GitHub Actions · tools");
  assert.equal(nightly.runs.length, 14);
  assert.equal(nightly.status, "failed");
  assert.equal(nightly.red, true);
  assert.equal(nightly.link, "u0");
  assert.equal(byName(cards, "codex").status, "running");
  assert.equal(nightly.detail, "Latest run failed: nightly");
  const gap = cards.at(-1);
  assert.equal(gap.kind, "gap");
  const down = await readCloud({ cloudAgents: { list: async () => ({ runs: [], sources: [{ source: "codex", label: "Codex cloud", reachable: false, note: "signed out" }, { source: "github", label: "GitHub Actions", reachable: true, note: "0 runs" }] }) } });
  assert.deepEqual(down.filter((c) => c.kind === "cloud").map((c) => [c.name, c.status, c.detail]), [["Codex cloud", "failed", "Could not read Codex cloud: signed out"]]);
  assert.equal(gap.name, "claude.ai routines");
  assert.equal(gap.status, "unknown");
  assert.equal(gap.detail, "No local read path; routines that push no commits do not show here.");
});

test("no config: dashboards, lake and datasets return nothing", async () => {
  assert.deepEqual(await readDashboards({ run: async () => { throw new Error("must not run"); } }), []);
  assert.deepEqual(await readLake({}), []);
  assert.deepEqual(await readDatasets({ keychain: { get: async () => { throw new Error("must not read"); } } }), []);
});

test("dashboards: the vercel call uses the configured scope and project and a limit of 20", async () => {
  let seen;
  await readDashboards({ config: DASH, run: async (cmd, args) => { seen = args; return ""; } });
  assert.deepEqual(seen.slice(seen.indexOf("--scope"), seen.indexOf("--scope") + 4), ["--scope", "acme", "--project", "web"]);
  assert.equal(seen[seen.indexOf("--limit") + 1], "20");
});

test("dashboards: one event that times out gets an unknown card and the others still show", async () => {
  const cards = await dash((event) => {
    if (event === "fde_calendar_snapshot") throw new Error("Command timed out after 60000 ms");
    return `${line(event, { at: iso(1), phase: "complete", outcomeCode: "OK" })}
`;
  });
  assert.deepEqual(cards.map((c) => c.status), ["ok", "unknown", "ok"]);
  assert.equal(cards[1].id, "dashboard:fde_calendar_snapshot");
  assert.equal(cards[1].name, "FDE Calendar");
  assert.equal(cards[1].detail, "Vercel read failed: Command timed out after 60000 ms");
  assert.equal(cards[1].red, false);
  assert.equal(cards[1].link, "https://example.com/acme/web/logs");
});

test("dashboards: pending placeholders give one unknown Loading card per configured event", () => {
  const cards = pendingDashboards(DASH);
  assert.deepEqual(cards.map((c) => c.id), DASH.events.map((e) => `dashboard:${e.event}`));
  assert.ok(cards.every((c) => c.status === "unknown" && c.detail === "Loading from Vercel" && c.kind === "dashboard"));
  assert.deepEqual(pendingDashboards(undefined), []);
});

test("datasets: a table name that is not an identifier gives a failed card and no query", async () => {
  const pg = fakePg([]);
  const cards = await readDatasets({ config: { ...DS, table: "t; drop table x" }, keychain: { get: async () => URL_SECRET }, connect: pg.connect, now: () => NOW });
  assert.equal(cards[0].status, "failed");
  assert.equal(cards[0].name, "Acme datasets");
  assert.equal(pg.log.ended, 0);
});

// Piece S: schedule text, next run, log tails, job extra.
import { describeSchedule, nextRun, readLogTail, readJobExtra } from "./infraSources.mjs";

test("describeSchedule reads interval and calendar plists", () => {
  assert.equal(describeSchedule({ StartInterval: 900 }), "Every 15 min");
  assert.equal(describeSchedule({ StartCalendarInterval: [1, 2, 3, 4, 5].map((Weekday) => ({ Weekday, Hour: 8, Minute: 30 })) }), "Weekdays at 8:30");
  assert.equal(describeSchedule({ StartCalendarInterval: { Hour: 6 } }), "Daily at 6:00");
  assert.equal(describeSchedule({ StartCalendarInterval: { Weekday: 1, Hour: 9, Minute: 5 } }), "Monday at 9:05");
  assert.equal(describeSchedule({}), null);
});

test("nextRun: interval never before now; calendar finds earliest match; none is null", () => {
  assert.equal(nextRun({ StartInterval: 900 }, NOW - HOUR, NOW), NOW);
  assert.equal(nextRun({ StartInterval: 900 }, NOW - 60_000, NOW), NOW - 60_000 + 900_000);
  const t = nextRun({ StartCalendarInterval: { Hour: 8, Minute: 30 } }, null, NOW);
  const d = new Date(t);
  assert.deepEqual([d.getHours(), d.getMinutes()], [8, 30]);
  assert.ok(t > NOW && t - NOW <= DAY);
  const wk = new Date(nextRun({ StartCalendarInterval: { Weekday: 3, Hour: 1, Minute: 0 } }, null, NOW));
  assert.equal(wk.getDay(), 3);
  assert.equal(nextRun({}, null, NOW), null);
});

test("readLogTail returns the last 60 lines of 64 KB, and nothing outside home", () => {
  const home = fs.mkdtempSync(path.join(tmp, "home-"));
  const f = path.join(home, "big.log");
  fs.writeFileSync(f, Array.from({ length: 20_000 }, (_, i) => `line ${i}`).join("\n") + "\n");
  const t = readLogTail(f, home);
  assert.equal(t.exists, true);
  assert.equal(t.lines.length, 60);
  assert.equal(t.lines.at(-1), "line 19999");
  const outside = fs.mkdtempSync(path.join(tmp, "out-"));
  fs.writeFileSync(path.join(outside, "x.log"), "secret\n");
  assert.deepEqual(readLogTail(path.join(outside, "x.log"), home).lines, []);
  assert.equal(readLogTail(path.join(home, "none.log"), home).exists, false);
});

test("readJobExtra assembles a job, and null for a missing plist", async () => {
  const home = fs.mkdtempSync(path.join(tmp, "home2-"));
  const out = path.join(home, "o.log");
  fs.writeFileSync(out, "a\nb\n");
  const readPlist = async (f) => { if (!f.endsWith("com.josh.a.plist")) throw new Error("no"); return { StartInterval: 900, StandardOutPath: out, StandardErrorPath: path.join(home, "e.log") }; };
  const x = await readJobExtra("com.josh.a", { agentsDir: "/agents", readPlist, now: () => NOW, home });
  assert.equal(x.schedule, "Every 15 min");
  assert.equal(x.plistPath, path.join("/agents", "com.josh.a.plist"));
  assert.deepEqual(x.stdout.lines, ["a", "b"]);
  assert.deepEqual(x.stderr, { path: path.join(home, "e.log"), exists: false, lines: [] });
  assert.ok(x.nextRunAt >= NOW);
  assert.equal(await readJobExtra("com.josh.zz", { agentsDir: "/agents", readPlist, now: () => NOW, home }), null);
});

test("launchd: paused when the plist exists but launchctl does not list it; cadenceSec from the plist", async () => {
  const plists = {
    "com.josh.live": { StartInterval: 900 },
    "com.josh.off": { StartCalendarInterval: { Weekday: 1, Hour: 6 } },
    "com.josh.hourly": { StartCalendarInterval: { Minute: 5 } },
    "com.josh.daily": { StartCalendarInterval: { Hour: 6 } },
    "com.josh.keep": {},
  };
  const cards = await launchd(["-\t0\tcom.josh.live", "-\t0\tcom.josh.hourly", "-\t0\tcom.josh.daily", "-\t0\tcom.josh.keep"], plists);
  assert.equal(byName(cards, "off").paused, true);
  assert.equal(byName(cards, "off").status, "unknown");
  assert.equal(byName(cards, "live").paused, false);
  assert.deepEqual(["live", "off", "hourly", "daily", "keep"].map((n) => byName(cards, n).cadenceSec), [900, 604800, 3600, 86400, null]);
});
