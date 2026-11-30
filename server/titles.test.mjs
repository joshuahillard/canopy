import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { asksOf, cleanTitle, createTitler, distinctTitle, fallbackTitle, fitTitle, intentOf, isFiller, isGenericTitle, needsTitle, promptFor, runClaude, TITLE_VERSION as V } from "./titles.mjs";

const session = (...asks) => ({ trail: asks.map((text) => ({ kind: "ask", text, ts: "", iteration: 0 })) });

test("asksOf skips task notifications and tool trail", () => {
  const s = session("fix codex", "<task-notification>x</task-notification>", "Continuing");
  s.trail.push({ kind: "tool", text: "Bash", ts: "", iteration: 1 });
  assert.deepEqual(asksOf(s), ["fix codex"]);
});

test("needsTitle titles a chat once and keeps that title as asks grow", () => {
  assert.equal(needsTitle(undefined, 0), false);
  assert.equal(needsTitle(undefined, 1), true);
  for (const n of [2, 3, 6, 9]) assert.equal(needsTitle({ title: "t", n: 1, v: V }, n), false);
});

test("a title without the current version is stale and waits for retryAt", () => {
  assert.equal(needsTitle({ title: "Old", n: 5 }, 5), true);
  assert.equal(needsTitle({ title: "Old", n: 5, retryAt: 2000 }, 5, 1000), false);
  assert.equal(needsTitle({ title: "Old", n: 5, v: V }, 5), false);
});

test("filler asks are recognised", () => {
  for (const f of ["stop", "Yes", "continue", "is that it?", "go ahead", "C:/Users/joshb/Documents/Handoff.md", "..."]) assert.equal(isFiller(f), true, f);
  for (const f of ["fix titles", "redesign the whole app", "stop the Dash process"]) assert.equal(isFiller(f), false, f);
});

test("the prompt has the first ask, the latest topical asks and the first reply sentence", () => {
  const s = session("build the Canopy sidebar", "redesign the app shell", "stop", "yes", "is that it?", "add dark mode", "tune search", "wire up folders");
  s.trail.push({ kind: "say", text: "Done with the shell. More detail follows.", ts: "", iteration: 0 });
  const p = promptFor(s);
  assert.match(p, /First message:\n- build the Canopy sidebar/);
  assert.match(p, /- add dark mode\n- tune search\n- wire up folders/);
  assert.doesNotMatch(p, /redesign the app shell|- stop|- yes|is that it/);
  assert.match(p, /Done with the shell\./);
  assert.doesNotMatch(p, /More detail/);
});

test("a chat whose title call failed retries after the wait, even with no new ask", () => {
  assert.equal(needsTitle({ title: "", n: 1 }, 1), true, "an old cache entry with no title retries");
  assert.equal(needsTitle({ title: "", n: 1, retryAt: 2000 }, 1, 1000), false);
  assert.equal(needsTitle({ title: "", n: 2, generic: 3, retryAt: 2000 }, 2, 1000), false, "a capped chat waits for a new ask");
  assert.equal(needsTitle({ title: "", n: 2, generic: 3, retryAt: 2000 }, 3, 1000), true, "a new ask skips the cooldown");
  assert.equal(needsTitle({ title: "", n: 1, retryAt: 2000 }, 1, 3000), true);
  assert.equal(needsTitle({ title: "Done", n: 1, v: V }, 1), false);
});

test("titles keep whole words within the 40 character cap so each fits one list line", () => {
  assert.equal(cleanTitle("Canopy Night Session Lead Lane Iteration"), "Canopy night session lead lane");
  assert.equal(cleanTitle("Run Canopy Night Session 9 Iteration"), "Canopy night session 9");
  assert.equal(fitTitle("Review the board, then the dashboard"), "Review the board, then the dashboard");
  assert.equal(fitTitle("Review nightly deploy logs now. Extra words"), "Review nightly deploy logs now");
  assert.equal(fitTitle("A".repeat(50)), "A".repeat(40));
  assert.equal(fitTitle("-".repeat(50)), "-".repeat(40), "a cut that strips to nothing keeps the raw cut");
  assert.equal(needsTitle({ title: "Canopy Night Session Lead Lane Iteration", n: 1, v: V }, 1), false, "a long stored title is kept");
});

test("cleanTitle strips leading articles and filler verbs and trailing joining or filler words", () => {
  assert.equal(cleanTitle("The Canopy sidebar iteration"), "Canopy sidebar");
  assert.equal(cleanTitle("Review the tab bar update task"), "Tab bar update");
  assert.equal(cleanTitle("Help with Canopy tab titles of"), "Canopy tab titles");
  assert.equal(cleanTitle("Working on a sidebar work"), "Sidebar work");
});

test("cleanTitle strips a leading verb while two words remain and capitalizes the first letter", () => {
  assert.equal(cleanTitle("fix the tab titles"), "Tab titles");
  assert.equal(cleanTitle("investigate release build failure"), "Release build failure");
  assert.equal(cleanTitle("draft Q3 pricing brief"), "Q3 pricing brief");
  assert.equal(cleanTitle("Help with Canopy sidebar"), "Canopy sidebar");
  assert.equal(cleanTitle("Fix titles"), "Fix titles", "two words keep their verb");
  assert.equal(cleanTitle("sidebar working bubbles"), "Sidebar working bubbles");
  assert.equal(cleanTitle("Tab bar redesign for the new theme"), "Tab bar redesign");
});

test("cleanTitle keeps the first line without quotes or period", () => {
  assert.equal(cleanTitle('\n"Fix Codex process startup."\nextra'), "Codex process startup");
});

test("titler writes titles once per change and persists them", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "titles-"));
  const file = path.join(dir, "titles.json");
  const prompts = [];
  const t = createTitler({ file, run: async (p) => { prompts.push(p); return "Canopy sidebar folders"; } });
  const state = { sessions: { a: session("add folders"), b: session() } };
  t.scan(state);
  t.scan(state);
  while (!t.idle()) await new Promise((r) => setTimeout(r, 5));
  assert.equal(prompts.length, 1);
  assert.deepEqual(t.titles(), { a: "Canopy sidebar folders" });
  assert.deepEqual(createTitler({ file, run: async () => "x" }).titles(), { a: "Canopy sidebar folders" });
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).a.v, V);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a failed title call is saved and tried again after the wait without a new prompt", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "titles-"));
  const file = path.join(dir, "titles.json");
  let calls = 0;
  const t = createTitler({ file, retryMs: 500, run: async () => { if (++calls === 1) throw new Error("title timeout"); return "Folder support"; } });
  const state = { sessions: { a: session("add folders") } };
  t.scan(state);
  while (!t.idle()) await new Promise((r) => setTimeout(r, 5));
  t.scan(state);
  assert.equal(calls, 1, "no retry before the wait");
  assert.ok(JSON.parse(fs.readFileSync(file, "utf8")).a.retryAt, "the retry time survives a restart");
  await new Promise((r) => setTimeout(r, 700));
  while (!t.idle()) await new Promise((r) => setTimeout(r, 5));
  assert.equal(calls, 2);
  assert.deepEqual(t.titles(), { a: "Folder support" });
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a vague reply keeps the previous title, or the first ask cut at a word", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "titles-"));
  const file = path.join(dir, "titles.json");
  fs.writeFileSync(file, JSON.stringify({ a: { title: "Canopy sidebar", n: 1, v: V } }));
  const t = createTitler({ file, run: async () => "Continuing chat with no clear topic" });
  t.scan({ sessions: { a: session("x", "y"), b: session("rework the whole Canopy sidebar and search panel") } });
  while (!t.idle()) await new Promise((r) => setTimeout(r, 5));
  assert.equal(t.titles().a, "Canopy sidebar");
  assert.equal(t.titles().b, "Canopy sidebar and search panel");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("old-version titles are retitled once, two calls at a time", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "titles-"));
  const file = path.join(dir, "titles.json");
  const old = {};
  const sessions = {};
  for (let i = 0; i < 6; i++) { old[`s${i}`] = { title: "Old", n: 1 }; sessions[`s${i}`] = session("ask " + i); }
  fs.writeFileSync(file, JSON.stringify(old));
  let live = 0, peak = 0, calls = 0;
  const t = createTitler({ file, run: async () => { calls++; peak = Math.max(peak, ++live); await new Promise((r) => setTimeout(r, 10)); live--; return "New title"; } });
  t.scan({ sessions });
  while (!t.idle()) await new Promise((r) => setTimeout(r, 5));
  assert.equal(calls, 6);
  assert.equal(peak, 2);
  t.scan({ sessions });
  assert.equal(calls, 6, "no second pass");
  assert.equal(Object.values(t.titles()).filter((x) => x === "New title").length, 1, "duplicates get a counter suffix");
  assert.equal(Object.values(t.titles()).every((x) => x.startsWith("New title")), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("fitTitle never leaves a joining word at the cut", async () => {
  const { fitTitle } = await import("./titles.mjs");
  assert.equal(fitTitle("Building agents pilot: steps 1-2 of the plan for today"), "Building agents pilot: steps 1-2");
  assert.equal(fitTitle("Running the FLOW-BRIEF night crew on overnight builds"), "Running the FLOW-BRIEF night crew");
});

test("title cache saves whole with no tmp file left behind", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "titles-atomic-"));
  const file = path.join(dir, "titles.json");
  const t = createTitler({ file, run: async () => "Canopy sidebar folders" });
  t.scan({ sessions: { a: session("add folders") } });
  while (!t.idle()) await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(fs.readdirSync(dir), ["titles.json"]);
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).a.title, "Canopy sidebar folders");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("cleanTitle drops a Title: prefix, trailing filler words and anything past six words", () => {
  assert.equal(cleanTitle("Title: Session history inquiry"), "Session history");
  assert.equal(cleanTitle("Kanban board auto-creation request"), "Kanban board auto-creation");
  assert.equal(cleanTitle("Fix the failing release build on the Mac"), "Failing release build on the Mac");
});

test("cleanTitle uses sentence case only for a Title Case reply and keeps acronyms and names", () => {
  assert.equal(cleanTitle("Scheduled Daily Run on Main-PC"), "Scheduled daily run on Main-PC");
  assert.equal(cleanTitle("Fix PDF export for iOS"), "PDF export for iOS");
});

test("generic model titles fall back to the first ask instead of being stored", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "titles-"));
  const file = path.join(dir, "titles.json");
  for (const bad of ["Greeting Chat Start", "Help", "App Progress Check-In", "Question"]) {
    const t = createTitler({ file, run: async () => bad });
    t.scan({ sessions: { b: session("please rework the sidebar search panel today") } });
    while (!t.idle()) await new Promise((r) => setTimeout(r, 5));
    assert.equal(t.titles().b, "Sidebar search panel today", bad);
    fs.rmSync(file, { force: true });
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test("intentOf drops slash command names, image placeholders and fenced code", () => {
  assert.equal(intentOf("/review the titles module"), "the titles module");
  assert.equal(intentOf("[Image #1] why is the header cut off"), "why is the header cut off");
  assert.equal(intentOf("fix this\n```js\nconst a = 1;\n```\nplease"), "fix this please");
});

test("intentOf picks the user's sentence out of a pasted log or stack trace", () => {
  const blob = "2026-11-04 10:00:01 ERROR boom\n    at run (C:/x/a.js:1:1)\nTypeError: x is not a function\nwhy does the updater crash on launch";
  assert.equal(intentOf(blob), "TypeError: x is not a function why does the updater crash on launch");
  assert.equal(intentOf("2026-11-04 ERROR boom\n    at run (a.js:1:1)"), "2026-11-04 ERROR boom at run (a.js:1:1)");
});

test("asksOf drops asks that are only an image or a bare slash command", () => {
  assert.deepEqual(asksOf(session("[Image #2]", "/clear", "fix tray icon")), ["fix tray icon"]);
});

test("fallbackTitle is the first ask without politeness, cut to six words", () => {
  assert.equal(fallbackTitle("can you please make the duck bigger on the composer"), "Duck bigger on the composer");
  assert.equal(fallbackTitle("rework the whole Canopy sidebar and search panel"), "Canopy sidebar and search panel"); // five words
  assert.equal(fallbackTitle("I want to fix the tab titles issue in Canopy"), "Tab titles issue in Canopy");
  assert.equal(fallbackTitle("/init"), "");
});

test("a chat whose asks scrolled out of its trail keeps its saved title", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-titles-"));
  const file = path.join(dir, "titles.json");
  try {
    const t = createTitler({ file, run: async () => "Canopy sidebar folders" });
    t.scan({ sessions: { a: session("add folders to the sidebar") } });
    for (let i = 0; i < 50 && !t.idle(); i++) await new Promise((r) => setTimeout(r, 10));
    t.scan({ sessions: { a: { trail: [{ kind: "tool", text: "Bash", ts: "", iteration: 9 }] } } });
    assert.equal(t.titles().a, "Canopy sidebar folders");
    assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).a.title, "Canopy sidebar folders");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("titles run when Claude is an npm .cmd shim on Windows", { skip: process.platform !== "win32" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-titles-"));
  const cli = path.join(dir, "node_modules", "@anthropic-ai", "claude-code", "cli.js");
  fs.mkdirSync(path.dirname(cli), { recursive: true });
  fs.writeFileSync(cli, 'process.stdin.resume(); process.stdin.on("end", () => console.log("Fixed title"));');
  const shim = path.join(dir, "claude.cmd");
  fs.writeFileSync(shim, '"%_prog%"  "%dp0%' + String.fromCharCode(92) + 'node_modules' + String.fromCharCode(92) + '@anthropic-ai' + String.fromCharCode(92) + 'claude-code' + String.fromCharCode(92) + 'cli.js" %*\r\n');
  const before = process.env.CANOPY_CLAUDE;
  process.env.CANOPY_CLAUDE = shim;
  try {
    assert.equal((await runClaude("prompt")).trim(), "Fixed title");
  } finally {
    if (before === undefined) delete process.env.CANOPY_CLAUDE; else process.env.CANOPY_CLAUDE = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("titles run when Claude is a .cmd launcher that is not an npm shim", { skip: process.platform !== "win32" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-titles-"));
  const script = path.join(dir, "fake.cjs");
  fs.writeFileSync(script, 'const a = process.argv; const s = a[a.indexOf("--settings") + 1]; process.stdin.resume(); process.stdin.on("end", () => console.log(JSON.parse(require("node:fs").readFileSync(s, "utf8")).disableAllHooks ? "Hooks off" : "Hooks on"));');
  const launcher = path.join(dir, "claude.cmd");
  fs.writeFileSync(launcher, `@"${process.execPath}" "${script}" %*\r\n`);
  try {
    assert.equal((await runClaude("prompt", { command: [launcher] })).trim(), "Hooks off");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("run titles and one-word titles are generic", () => {
  for (const g of ["Scheduled daily run", "Scheduled daily run on Main-PC", "Nightly run", "Run", "Inbox", "Help me"]) assert.equal(isGenericTitle(g), true, g);
  for (const g of ["Daily inbox summary", "Sidebar working bubbles", "Run history page"]) assert.equal(isGenericTitle(g), false, g);
});

test("a generic run title falls back to the first ask, and stays out of the cache when that is generic too", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "titles-"));
  const file = path.join(dir, "titles.json");
  const t = createTitler({ file, run: async () => "Scheduled daily run on Main-PC" });
  t.scan({ sessions: { a: session("rework the sidebar search panel today"), b: session("Scheduled daily run on Main-PC: check the inbox") } });
  while (!t.idle()) await new Promise((r) => setTimeout(r, 5));
  assert.equal(t.titles().a, "Sidebar search panel today");
  assert.equal(t.titles().b, undefined);
  fs.rmSync(dir, { recursive: true, force: true });
});

const dated = (ts, text) => ({ trail: [{ kind: "ask", text, ts, iteration: 0 }] });

test("chats with the same model title get distinct titles with the start date, within the cap", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "titles-"));
  const file = path.join(dir, "titles.json");
  const t = createTitler({ file, run: async () => "Daily inbox summary" });
  t.scan({ sessions: {
    a: dated("2026-11-20T12:00:00Z", "inbox one"), b: dated("2026-11-21T12:00:00Z", "inbox two"), c: dated("2026-11-21T13:00:00Z", "inbox three"),
  } });
  while (!t.idle()) await new Promise((r) => setTimeout(r, 5));
  const got = Object.values(t.titles());
  assert.equal(new Set(got.map((x) => x.toLowerCase())).size, 3, got.join(" | "));
  assert.ok(got.includes("Daily inbox summary"));
  assert.ok(got.some((x) => /^Daily inbox summary, Nov 21$/.test(x)));
  assert.ok(got.every((x) => x.length <= 40));
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the date suffix shortens a long title to stay within the cap", () => {
  const long = "Canopy sidebar working bubbles redesign";
  const out = distinctTitle(long, new Set([long.toLowerCase()]), "2026-11-22T12:00:00Z");
  assert.ok(out.length <= 40 && out.endsWith(", Nov 22"), out);
  assert.equal(distinctTitle("Fresh title", new Set(), "2026-11-22T12:00:00Z"), "Fresh title");
});

test("the date suffix uses UTC, and a chat with only generic titles stops retrying", async () => {
  assert.equal(distinctTitle("Inbox summary", new Set(["inbox summary"]), "2026-11-21T23:30:00Z"), "Inbox summary, Nov 21");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "titles-"));
  const file = path.join(dir, "titles.json");
  const t = createTitler({ file, retryMs: 1, run: async () => "Scheduled daily run" });
  const s = { sessions: { b: session("Scheduled daily run on Main-PC: check the inbox") } };
  for (let i = 0; i < 6; i++) { t.scan(s); while (!t.idle()) await new Promise((r) => setTimeout(r, 5)); await new Promise((r) => setTimeout(r, 5)); }
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).b.generic, 3);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the date suffix cuts the title at a word boundary", () => {
  const long = "Canopy sidebar working bubbles redesign";
  assert.equal(distinctTitle(long, new Set([long.toLowerCase()]), "2026-11-22T12:00:00Z"), "Canopy sidebar working bubbles, Nov 22");
});

test("a later detailed ask is titled after earlier generic asks hit the cap", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "titles-"));
  const file = path.join(dir, "titles.json");
  const t = createTitler({ file, retryMs: 1, run: async (p) => (p.includes("Summarize") ? "Priority message summary" : "Inbox") });
  const settle = async () => { while (!t.idle()) await new Promise((r) => setTimeout(r, 5)); await new Promise((r) => setTimeout(r, 5)); };
  for (let i = 0; i < 5; i++) { t.scan({ sessions: { a: session("Inbox") } }); await settle(); }
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).a.generic, 3);
  t.scan({ sessions: { a: session("Inbox", "Summarize priority messages for today") } });
  await settle();
  assert.deepEqual(t.titles(), { a: "Priority message summary" });
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a chat skipped while the retry timer was pending still gets retried", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "titles-"));
  const file = path.join(dir, "titles.json");
  const calls = {};
  const t = createTitler({ file, retryMs: 100, run: async (p) => {
    const k = p.includes("alpha") ? "a" : "b";
    calls[k] = (calls[k] ?? 0) + 1;
    return k === "a" || calls[k] < 2 ? "Inbox" : "Beta report summary";
  } });
  const settle = async () => { while (!t.idle()) await new Promise((r) => setTimeout(r, 5)); };
  const state = { sessions: { a: session("alpha") } };
  t.scan(state);
  await settle();
  await new Promise((r) => setTimeout(r, 40));
  state.sessions.b = session("beta");
  t.scan(state);
  await settle();
  await new Promise((r) => setTimeout(r, 600));
  await settle();
  assert.equal(t.titles().b, "Beta report summary");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a chat still waiting is retried after the timer's chat gets its title", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "titles-"));
  const file = path.join(dir, "titles.json");
  const calls = {};
  const t = createTitler({ file, retryMs: 100, run: async (p) => {
    const k = p.includes("alpha") ? "a" : "b";
    calls[k] = (calls[k] ?? 0) + 1;
    return calls[k] < 2 ? "Inbox" : k === "a" ? "Alpha report summary" : "Beta report summary";
  } });
  const settle = async () => { while (!t.idle()) await new Promise((r) => setTimeout(r, 5)); };
  const state = { sessions: { a: session("alpha") } };
  t.scan(state);
  await settle();
  await new Promise((r) => setTimeout(r, 60));
  state.sessions.b = session("beta");
  t.scan(state);
  await settle();
  await new Promise((r) => setTimeout(r, 600));
  await settle();
  assert.deepEqual(t.titles(), { a: "Alpha report summary", b: "Beta report summary" });
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the retry timer re-aims when its chat left the trail and the scan starts no work", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "titles-"));
  const file = path.join(dir, "titles.json");
  const calls = {};
  const t = createTitler({ file, retryMs: 100, run: async (p) => {
    const k = p.includes("alpha") ? "a" : "b";
    calls[k] = (calls[k] ?? 0) + 1;
    return calls[k] < 2 ? "Inbox" : "Beta report summary";
  } });
  const settle = async () => { while (!t.idle()) await new Promise((r) => setTimeout(r, 5)); };
  const state = { sessions: { a: session("alpha") } };
  t.scan(state);
  await settle();
  await new Promise((r) => setTimeout(r, 60));
  state.sessions.b = session("beta");
  t.scan(state);
  await settle();
  delete state.sessions.a;
  await new Promise((r) => setTimeout(r, 600));
  await settle();
  assert.equal(t.titles().b, "Beta report summary");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a generic model title counts toward the cap even when the fallback is empty", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "titles-"));
  const file = path.join(dir, "titles.json");
  const t = createTitler({ file, retryMs: 1, run: async () => "Inbox" });
  for (let i = 0; i < 6; i++) { t.scan({ sessions: { c: session("###") } }); while (!t.idle()) await new Promise((r) => setTimeout(r, 5)); await new Promise((r) => setTimeout(r, 5)); }
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).c.generic, 3);
  fs.rmSync(dir, { recursive: true, force: true });
});
