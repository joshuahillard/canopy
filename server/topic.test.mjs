import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectProject, knownProjects, createOverrides, _resetKnown } from "./topic.mjs";
import { _resetRoots } from "./contentProject.mjs";

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "topic-test-"));
const previousCwd = process.cwd();
process.chdir(fixture);
// Keep scratch ancestors out of project paths while all fixture I/O stays in temp.
const root = "fixtures";
const mk = (...p) => { const d = path.join(root, ...p); fs.mkdirSync(d, { recursive: true }); return d.replaceAll("\\", "/"); };
const home = mk("home");
const canopy = mk("home", "Documents", "Personal", "canopy");
mk("home", "Documents", "Personal", "canopy", ".git");
const other = mk("home", "Documents", "Personal", "other");
mk("home", "Documents", "Personal", "other", ".git");
const vault = mk("home", "Documents", "Library Nook");
mk("home", "Documents", "Library Nook", ".git");
mk("home", "Documents", "Library Nook", "10 Hub");
mk("home", "Documents", "Library Nook", "_System", "Memory");
const sub = mk("home", "Documents", "Library Nook", "Operations", "Handoff");
fs.writeFileSync(`${vault}/10 Hub/Moss Lane.md`, "x");
fs.writeFileSync(`${vault}/_System/Memory/project_ceal.md`, "---\ntitle: Ceal\naliases:\n  - Career Signal\n---\nbody");

test.after(() => { process.chdir(previousCwd); fs.rmSync(fixture, { recursive: true, force: true }); });
test.beforeEach(() => { _resetRoots(); _resetKnown(); });

const known = () => knownProjects({ projects: [{ name: "Main-pc", folder: canopy, host: "MAIN-PC" }], vaultRoot: vault, names: {}, home, scratch: [`${root}/scratchy`] });
const ctx = (extra = {}) => ({ names: {}, known: known(), vaultRoot: vault, overrides: {}, cached: () => null, home, scratch: [`${root}/scratchy`], ...extra });
const chat = (extra = {}) => ({ key: "k1", cwd: vault, git_branch: null, ask: "do the thing", title: "Something", touch: {}, ...extra });

test("permission-mode cwd drops", () => {
  const r = detectProject(chat({ cwd: `${home}/Documents/Personal/default` }), ctx());
  assert.equal(r.drop, true);
  assert.equal(r.why, "test or trivial chat");
});

test("scratch cwd, empty ask and greeting drop", () => {
  assert.equal(detectProject(chat({ cwd: `${root}/x-scratch/a` }), ctx()).drop, true);
  assert.equal(detectProject(chat({ cwd: vault, ask: "", title: "" }), ctx()).drop, true);
  assert.equal(detectProject(chat({ ask: "ping" }), ctx()).drop, true);
  assert.equal(detectProject(chat({ title: "Reply test" }), ctx()).drop, true);
});

test("a real ask that starts with a greeting word, or a chat that edited files, is not trivial", () => {
  for (const ask of ["Test the login flow on the canopy board", "Hey, the canopy board is broken", "hi can you fix canopy"]) {
    assert.equal(detectProject(chat({ ask }), ctx()).drop, false, ask);
  }
  assert.equal(detectProject(chat({ ask: "Hello!" }), ctx()).drop, true);
  assert.equal(detectProject(chat({ ask: "ping", touch: { [`${canopy}/server`]: 2 } }), ctx()).drop, false);
});

test("a chat that edits a repo and tests in a scratch folder belongs to the repo", () => {
  const r = detectProject(chat({ cwd: other, touch: { [`${canopy}/server`]: 2, [`${root}/scratchy/t1`]: 5 } }), ctx());
  assert.equal(r.drop, false);
  assert.equal(r.name, "canopy");
  assert.equal(detectProject(chat({ cwd: other, touch: { [`${root}/scratchy/t1`]: 5 } }), ctx()).name, "Scratch");
});

test("vault subfolder cwd gives the vault name, not the subfolder", () => {
  const r = detectProject(chat({ cwd: sub }), ctx());
  assert.equal(r.name, "Library Nook");
  assert.equal(r.root, vault);
  assert.equal(r.why, "ran in Library Nook folder");
});

test("vault cwd with a Canopy title belongs to Canopy", () => {
  const r = detectProject(chat({ title: "Canopy board fix" }), ctx());
  assert.equal(r.name, "canopy");
  assert.equal(r.why, "title mentions canopy");
});

test("known notes come from the hub and project memory", () => {
  const names = known().map((k) => k.name);
  assert.ok(names.includes("Moss Lane") && names.includes("Ceal"));
  assert.ok(known().find((k) => k.name === "Ceal").words.includes("Career Signal"));
  assert.equal(detectProject(chat({ ask: "tune the Career Signal scorer" }), ctx()).name, "Ceal");
});

test("touches in a repo give that repo", () => {
  const r = detectProject(chat({ touch: { [`${canopy}/server`]: 5, [`${other}/src`]: 1 } }), ctx());
  assert.equal(r.name, "canopy");
  assert.equal(r.why, "edits in canopy repo");
  assert.equal(r.root, canopy);
});

test("override wins", () => {
  const r = detectProject(chat({ ask: "ping", touch: { [`${canopy}/server`]: 5 } }), ctx({ overrides: { k1: { name: "Ceal", root: null } } }));
  assert.deepEqual([r.name, r.why, r.drop], ["Ceal", "moved by you", false]);
});

test("model answer is used only at the fallback", () => {
  const cached = () => ({ project: "Moss Lane", feature: "alerts", drop: false });
  const r = detectProject(chat(), ctx({ cached }));
  assert.deepEqual([r.name, r.why, r.feature], ["Moss Lane", "model: Moss Lane", "alerts"]);
  const repo = detectProject(chat({ cwd: other }), ctx({ cached }));
  assert.equal(repo.name, "other");
  assert.equal(repo.why, "ran in other folder");
  const keyword = detectProject(chat({ title: "Canopy board fix" }), ctx({ cached }));
  assert.equal(keyword.name, "canopy");
});

test("a sidebar project Josh named keeps his label; host-named ones use the repo name", () => {
  _resetKnown();
  const named = knownProjects({ projects: [{ name: "My Canopy", folder: canopy, host: "MAIN-PC" }], vaultRoot: null, names: {}, home, scratch: [`${root}/scratchy`] });
  assert.equal(named.find((k) => k.root === canopy).name, "My Canopy");
  _resetKnown();
  const auto = knownProjects({ projects: [{ name: "Main-PC", folder: canopy, host: "MAIN-PC" }], vaultRoot: null, names: {}, home, scratch: [`${root}/scratchy`] });
  assert.equal(auto.find((k) => k.root === canopy).name, "canopy");
});

test("detected repo shows the label of the known project with that root", () => {
  _resetKnown();
  const k = knownProjects({ projects: [{ name: "Canopy", folder: canopy, host: "MAIN-PC" }], vaultRoot: vault, names: {}, home, scratch: [`${root}/scratchy`] });
  const r = detectProject(chat({ touch: { [`${canopy}/server`]: 5 } }), ctx({ known: k }));
  assert.equal(r.name, "Canopy");
  assert.equal(r.root, canopy);
});

test("createOverrides sets, clears and validates", () => {
  const f = path.join(root, "ov", "o.json");
  const writes = [];
  const o = createOverrides({ file: f, writeAtomic: (p, t) => { writes.push(p); fs.writeFileSync(p, t); } });
  o.set({ key: "a:1", name: " Zed ", root: null });
  assert.deepEqual(o.get()["a:1"], { name: "Zed", root: null });
  assert.equal(detectProject(chat({ key: "a:1" }), ctx({ overrides: o.get() })).why, "moved by you");
  assert.equal(o.version(), 1);
  o.set({ key: "a:1", name: null });
  assert.deepEqual(JSON.parse(fs.readFileSync(f, "utf8")), {});
  assert.equal(o.version(), 2);
  for (const bad of [{}, { key: "a", name: 5 }, { key: "a", name: " " }, { key: "a", name: "x", root: 3 }]) assert.throws(() => o.set(bad), { status: 400 });
  assert.equal(o.version(), 2);
});

test("empty ask with canopy touches gives canopy", () => {
  const r = detectProject(chat({ ask: "", title: "", iterations: 35, touch: { [`${canopy}/server`]: 9 } }), ctx());
  assert.deepEqual([r.name, r.drop], ["canopy", false]);
});

test("empty ask, titled, no touches gives Unsorted and is kept", () => {
  const r = detectProject(chat({ cwd: `${root}/misc`, ask: "", title: "Windows Activation Reappears" }), ctx());
  assert.deepEqual([r.name, r.why, r.drop], ["Unsorted", "no clear project", false]);
});

test("empty ask in a vault subfolder resolves to the vault", () => {
  const r = detectProject(chat({ cwd: sub, ask: "", title: "Kanban Board Auto-Creation" }), ctx());
  assert.deepEqual([r.name, r.drop], ["Library Nook", false]);
});

test("mode-folder probe with empty ask still drops", () => {
  const r = detectProject(chat({ cwd: `${home}/Documents/Personal/plan`, ask: "" }), ctx());
  assert.equal(r.drop, true);
});

test("edits in an Obsidian vault that is not the linked one are weak; a named repo in the prompt wins", () => {
  const other = `${root}/OtherVault`;
  fs.mkdirSync(`${other}/.obsidian`, { recursive: true });
  fs.mkdirSync(`${other}/.git`, { recursive: true });
  fs.mkdirSync(`${other}/Notes`, { recursive: true });
  const known = [{ name: "Canopy", root: `${root}/canopy`, words: ["Canopy"] }];
  const r = detectProject({ key: "v", cwd: other, ask: "as I work on canopy, sum up the day", touch: { [`${other}/Notes`]: 3 }, iterations: 4 }, { known, vaultRoot: `${root}/vault`, scratch: [] });
  assert.equal(r.name, "Canopy");
});

test("a bare folder outside repos and Documents is not a project", () => {
  const vm = `${root}/VMs/iso`;
  fs.mkdirSync(vm, { recursive: true });
  const r = detectProject({ key: "i", cwd: vm, ask: "set up test VMs", title: "VM setup", touch: { [vm]: 4 }, iterations: 3 }, { known: [], scratch: [], home: `${root}/home` });
  assert.equal(r.name, "Unsorted");
});

test("createOverrides refuses to overwrite an unreadable file and recovers when fixed", () => {
  const f = path.join(root, "ov-bad", "o.json");
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, "{ not json");
  const o = createOverrides({ file: f, writeAtomic: (p, t) => fs.writeFileSync(p, t) });
  assert.deepEqual(o.get(), {});
  assert.throws(() => o.set({ key: "a", name: "Z" }), { status: 409 });
  assert.equal(fs.readFileSync(f, "utf8"), "{ not json");
  fs.writeFileSync(f, '{"k":{"name":"Q","root":null}}');
  assert.equal(o.get().k.name, "Q");
  o.set({ key: "a", name: "Z" });
  assert.equal(JSON.parse(fs.readFileSync(f, "utf8")).k.name, "Q");
  const g = createOverrides({ file: path.join(root, "ov-none", "o.json"), writeAtomic: (p, t) => fs.writeFileSync(p, t) });
  g.set({ key: "a", name: "Z" });
  assert.equal(g.get().a.name, "Z");
});

const topicKnown = (extra = []) => knownProjects({ projects: [{ name: "Main-pc", folder: canopy, host: "MAIN-PC" }, { name: "Zendesk Self-Service", folder: null, host: "MAIN-PC", topic: { keywords: ["zendesk"] } }, ...extra], vaultRoot: vault, names: {}, home, scratch: [`${root}/scratchy`] });

test("a topic keyword puts the chat in the topic project, below moved by you and above repo and cwd", () => {
  const c = ctx({ known: topicKnown() });
  const hit = detectProject(chat({ title: "Zendesk ticket 4411", touch: { [`${canopy}/server`]: 5 } }), c);
  assert.deepEqual([hit.name, hit.why, hit.root, hit.drop], ["Zendesk Self-Service", "about zendesk", null, false]);
  assert.equal(detectProject(chat({ title: "x", ask: "fix the Zendesk macro", cwd: canopy }), c).name, "Zendesk Self-Service");
  assert.equal(detectProject(chat({ title: "x", ask: "something about zendesk" + " ".repeat(300) + "zendesk", touch: { [`${canopy}/server`]: 5 } }), c).name, "Zendesk Self-Service");
  assert.equal(detectProject(chat({ title: "Zendesk", ask: "ping", key: "k1" }), ctx({ known: topicKnown(), overrides: { k1: { name: "Ceal", root: null } } })).why, "moved by you");
  const repo = detectProject(chat({ title: "other", ask: "edit server", touch: { [`${canopy}/server`]: 5 } }), c);
  assert.equal(repo.why, "edits in canopy repo");
});

test("topic keywords match whole words and the first 300 chars of the ask", () => {
  const c = ctx({ known: topicKnown() });
  assert.equal(detectProject(chat({ title: "zendesky stuff", ask: "zendesky" }), c).name !== "Zendesk Self-Service", true);
  assert.equal(detectProject(chat({ title: "Zendesk ticket" }), c).name, "Zendesk Self-Service");
  assert.equal(detectProject(chat({ title: "t", ask: `${"a ".repeat(160)}zendesk` }), c).name !== "Zendesk Self-Service", true);
  assert.equal(detectProject(chat({ title: "t", ask: "a", cwd: canopy }), ctx({ known: topicKnown(), cached: () => ({ feature: "Zendesk macros" }) })).name, "Zendesk Self-Service");
});
