import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createCloudFleet, parseCadence, nextFire, prevFire, expectedRuns, parseLog, reportSummary } from "./cloudFleet.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-fleet-"));
const vault = path.join(tmp, "Vault");
const cloud = path.join(vault, "20 Outputs", "Cloud");
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Sunday 2026-12-20 21:00 local.
const NOW = new Date(2026, 11, 20, 21, 0).getTime();
const iso = (d, h, m = 0) => new Date(2026, 11, d, h, m).toISOString();
const write = (rel, text) => { const f = path.join(cloud, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof text === "string" ? text : JSON.stringify(text)); };

write("morning-agenda/state.json", { last_completed_at: new Date(2026, 11, 20, 12, 45).toISOString() });
write("morning-agenda/2026-12-20.md", "---\ntitle: x\n---\n# Morning agenda\n\nAgenda written. 25 rows.\n\nHARNESS PROBLEM: Drive is not connected.\n");
write("morning-agenda/needs-josh.json", { items: [{ id: "n1", title: "Drive gap", kind: "harness" }] });
write("board-hygiene-audit/state.json", { last_completed_at: new Date(2026, 11, 20, 13, 57).toISOString() });
write("board-hygiene-audit/2026-12-20.md", "# Audit\n\nBoard accuracy 62 percent.\n");
write("cloud-health-check/state.json", { last_completed_at: new Date(2026, 11, 20, 19, 20).toISOString(), reported: [{ task: "fde-digest", date: "2026-12-15", kind: "gap" }] });
write("cloud-health-check/2026-12-20.md", "# Health\n\nAll fine.\n");
write("needs-josh.json", { items: [
  { id: "a1", task: "board-hygiene-audit", kind: "approval", title: "Approval batch 1", report: "20 Outputs/Cloud/board-hygiene-audit/2026-12-20.md" },
  { id: "n1", task: "morning-agenda", kind: "harness", title: "Drive gap" },
  { title: "no id" },
] });

const log = [
  `${iso(20, 13, 57)}\tboard-hygiene-audit 2026-12-20 rerun\n\n20 Outputs/Cloud/board-hygiene-audit/2026-12-20.md\n20 Outputs/Cloud/board-hygiene-audit/state.json\n`,
  `${iso(20, 13, 40)}\tboard-hygiene-audit 2026-12-20\n\n20 Outputs/Cloud/board-hygiene-audit/2026-12-20.md\n`,
  `${iso(20, 12, 45)}\tMorning agenda 2026-12-20\n\n20 Outputs/Cloud/morning-agenda/2026-12-20.md\n20 Outputs/Daily Agenda/Daily-Agenda-2026-12-20.md\n`,
  `${iso(20, 12, 50)}\tAuto-save vault changes\n\n20 Outputs/Cloud/morning-agenda/state.json\n`,
  `${iso(18, 7, 30)}\tMorning agenda 2026-12-18\n\n20 Outputs/Cloud/morning-agenda/2026-12-18.md\n`,
  `${iso(19, 9, 0)}\tnotes\n\n10 Hub/x.md\n`,
].map((r) => `\x1e${r}`).join("");
const refs = `origin/claude/cloud-health-check\t${new Date(2026, 11, 20, 20, 30).toISOString()}\norigin/claude/morning-agenda\t${new Date(2026, 11, 20, 12, 45).toISOString()}\n`;
const run = async (cwd, args) => { assert.equal(cwd, vault); return args[0] === "log" ? log : refs; };
const make = (o = {}) => createCloudFleet({ vaultPath: () => vault, run, now: () => NOW, ...o });

test("cadence parsing, next fire and expected runs", () => {
  const wk = parseCadence("weekdays 7:30");
  assert.equal(new Date(nextFire(wk, NOW)).toString(), new Date(2026, 11, 21, 7, 30).toString());
  assert.equal(expectedRuns(wk, NOW), 5);
  assert.equal(expectedRuns(parseCadence("fri 13:30"), NOW), 1);
  assert.equal(expectedRuns(parseCadence("hourly 8-18 weekdays"), NOW), 55);
  assert.equal(expectedRuns(parseCadence("every 2h 8-18 weekdays"), NOW), 30);
  assert.equal(nextFire(parseCadence("once"), NOW), null);
  assert.equal(expectedRuns(parseCadence("once"), NOW), 1);
  assert.equal(new Date(nextFire(parseCadence("tue,thu 8:00"), NOW)).getDay(), 2);
});

test("zero-hour cadence does not hang and future fires today are not expected", () => {
  const zero = parseCadence("every 0h 8-18");
  assert.equal(zero.every, 1);
  assert.ok(nextFire(zero, NOW) > NOW);
  assert.equal(expectedRuns(zero, NOW), 77);
  const monMorning = new Date(2026, 11, 21, 9, 30).getTime();
  assert.equal(expectedRuns(parseCadence("weekdays 7:30"), monMorning), 5);
  assert.equal(expectedRuns(parseCadence("weekdays 13:00"), monMorning), 4);
});

test("the previous fire walks local dates, so a DST change skips no day", () => {
  const afterSpring = new Date(2026, 2, 9, 0, 30).getTime();
  assert.equal(prevFire(parseCadence("daily 13:30"), afterSpring), new Date(2026, 2, 8, 13, 30).getTime());
});

test("git log parsing keeps cloud commits, drops autosaves, marks retries", () => {
  const runs = parseLog(log);
  assert.deepEqual(runs.map((r) => r.agent), ["board-hygiene-audit", "board-hygiene-audit", "morning-agenda", "morning-agenda"]);
  assert.equal(runs[0].retry, true);
  assert.equal(runs[1].retry, false);
  assert.deepEqual(runs[2].files, ["20 Outputs/Cloud/morning-agenda/2026-12-20.md", "20 Outputs/Daily Agenda/Daily-Agenda-2026-12-20.md"]);
});

test("report summary skips frontmatter, headings and harness lines", () => {
  assert.equal(reportSummary("---\na: 1\n---\n# T\n\nHARNESS PROBLEM: x\nBody line here.\n"), "Body line here.");
});

test("fleet payload from the vault folder and git history", async () => {
  const f = await make().list();
  assert.equal(f.ok, true);
  assert.equal(f.vault, vault);
  const by = Object.fromEntries(f.agents.map((a) => [a.id, a]));
  assert.equal(by["morning-agenda"].status, "wait");
  assert.equal(by["morning-agenda"].name, "Morning agenda");
  assert.equal(by["morning-agenda"].crew, "your-day");
  assert.equal(by["morning-agenda"].summary, "Agenda written. 25 rows.");
  assert.equal(by["morning-agenda"].report, "20 Outputs/Cloud/morning-agenda/2026-12-20.md");
  assert.equal(by["morning-agenda"].runs7, 2);
  assert.deepEqual(by["morning-agenda"].days, [0, 0, 0, 0, 1, 0, 1]);
  assert.equal(by["morning-agenda"].failures, 1);
  assert.equal(by["board-hygiene-audit"].status, "wait");
  assert.equal(by["board-hygiene-audit"].retries, 1);
  assert.equal(by["cloud-health-check"].status, "busy");
  assert.equal(by["one-on-one-owed"].status, "soon");
  assert.equal(by["one-on-one-owed"].lastAt, null);
  assert.equal(f.needs.length, 2);
  assert.equal(f.needs[0].severity, "high");
  assert.equal(f.needs[0].agent, "Board hygiene audit");
  assert.equal(f.needs[1].severity, "low");
  assert.deepEqual(f.outputs, [{ path: "20 Outputs/Daily Agenda/Daily-Agenda-2026-12-20.md", agent: "morning-agenda", at: Date.parse(iso(20, 12, 45)) }]);
  assert.deepEqual(f.problems.map((p) => [p.agent, p.kind]), [["morning-agenda", "harness"], ["fde-digest", "gap"]]);
  assert.deepEqual(f.crews.map((c) => c.id), ["your-day", "solutions-board", "support", "releases", "harness"]);
  assert.equal(f.runs.length, 4);
});

test("a stale agent, a custom crews file, and a missing vault", async () => {
  write("env-check/env-check.md", "# Env\n\nVerified.\n");
  const crewsFile = path.join(tmp, "cloud-crews.json");
  fs.writeFileSync(crewsFile, JSON.stringify({ crews: [{ id: "ops", name: "Ops", color: "var(--cc-2)", agents: { "morning-agenda": "daily 7:30" } }] }));
  const f = await make({ crewsFile }).list();
  assert.deepEqual(f.crews.map((c) => c.id), ["ops", "other"]);
  const by = Object.fromEntries(f.agents.map((a) => [a.id, a]));
  assert.equal(by["env-check"].crew, "other");
  assert.equal(by["env-check"].report, "20 Outputs/Cloud/env-check/env-check.md");
  write("old-task/state.json", { last_completed_at: new Date(2026, 11, 10, 7, 0).toISOString() });
  const g = await make({ crewsFile: path.join(tmp, "none.json"), now: () => NOW + 1 }).list();
  assert.equal(g.agents.find((a) => a.id === "old-task").status, "stale");
  const none = await createCloudFleet({ vaultPath: () => path.join(tmp, "missing"), run, now: () => NOW }).list();
  assert.equal(none.ok, false);
  assert.match(none.note, /20 Outputs\/Cloud/);
});

test("git failing still lists the agents with a note", async () => {
  const f = await make({ run: async () => { throw new Error("not a git repository"); }, now: () => NOW + 2 }).list();
  assert.equal(f.ok, true);
  assert.equal(f.note, "not a git repository");
  assert.ok(f.agents.length >= 3);
  assert.equal(f.runs.length, 0);
});

test("stale means a scheduled fire was missed, so a Friday task stays ok all weekend", async () => {
  const fri = new Date(2026, 11, 18, 13, 45).toISOString();
  write("eow-release-notes/state.json", { last_completed_at: fri });
  write("dell-alignment/state.json", { last_completed_at: new Date(2026, 11, 17, 8, 5).toISOString() });
  write("only-local/needs-josh.json", { items: [{ id: "L1", title: "Local approval", kind: "approval" }, { id: "n1", title: "dup of root" }] });
  const crewsFile = path.join(tmp, "crews.json");
  fs.writeFileSync(crewsFile, JSON.stringify({ crews: [{ id: "c", name: "C", color: "x", agents: { "eow-release-notes": "fri 13:30", "dell-alignment": "weekdays 8:00", "only-local": "daily 9:00" } }] }));
  const out = await make({ crewsFile }).list();
  const by = Object.fromEntries(out.agents.map((a) => [a.id, a]));
  assert.equal(by["eow-release-notes"].status, "ok");
  assert.equal(by["dell-alignment"].status, "stale");
  assert.equal(by["only-local"].status, "wait");
  assert.equal(by["only-local"].needs, 1);
  assert.deepEqual(out.needs.filter((n) => n.id === "L1").map((n) => n.agent), ["Only local"]);
  assert.equal(out.needs.filter((n) => n.id === "n1").length, 1);
});

test("failures count only problems from the last seven days", async () => {
  write("problem-finder/state.json", { reported: [{ task: "noisy", kind: "gap", date: "2026-11-01" }, { task: "noisy", kind: "gap", date: "2026-12-19" }] });
  const crewsFile = path.join(tmp, "crews-failures.json");
  fs.writeFileSync(crewsFile, JSON.stringify({ crews: [{ id: "c", name: "C", color: "x", agents: { "problem-finder": "daily 9:00", noisy: "daily 9:00" } }] }));
  const out = await make({ crewsFile }).list();
  assert.equal(out.agents.find((a) => a.id === "noisy").failures, 1);
});
