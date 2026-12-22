import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { createAccounts } from "./accounts.mjs";
import { handoffBrief } from "./modelHandoff.mjs";
import { createSessionManager } from "./sessions.mjs";

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-claude.mjs");

function scratch() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-acct-"));
  const base = path.join(root, "claude");
  fs.mkdirSync(path.join(base, "skills"), { recursive: true });
  fs.writeFileSync(path.join(base, "settings.json"), "{}");
  fs.writeFileSync(path.join(base, ".credentials.json"), "secret");
  const old = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = base;
  return { root, base, done: () => { process.env.CLAUDE_CONFIG_DIR = old ?? ""; if (old === undefined) delete process.env.CLAUDE_CONFIG_DIR; fs.rmSync(root, { recursive: true, force: true }); } };
}

test("an extra account links shared items, keeps its own sign-in, and removal leaves the shared folder", () => {
  const t = scratch();
  try {
    const a = createAccounts({ file: path.join(t.root, "accounts.json") });
    const acct = a.add("claude", " Personal ");
    assert.equal(acct.name, "Personal");
    const home = a.env(acct.id).CLAUDE_CONFIG_DIR;
    assert.ok(fs.lstatSync(path.join(home, "skills")).isSymbolicLink());
    assert.ok(fs.existsSync(path.join(home, "settings.json")));
    assert.ok(!fs.existsSync(path.join(home, ".credentials.json")));
    // A shared file replaced in the default folder reaches the account, even where it is a hard link or copy.
    const tmp = path.join(t.base, "settings.tmp");
    fs.writeFileSync(tmp, '{"changed":true}');
    fs.utimesSync(tmp, new Date(), new Date(Date.now() + 5000));
    fs.renameSync(tmp, path.join(t.base, "settings.json"));
    a.env(acct.id);
    assert.equal(fs.readFileSync(path.join(home, "settings.json"), "utf8"), '{"changed":true}');
    a.rename("claude", "Work");
    assert.deepEqual(a.list("claude").map((x) => x.name), ["Work", "Personal"]);
    assert.deepEqual(createAccounts({ file: path.join(t.root, "accounts.json") }).list("claude").map((x) => x.name), ["Work", "Personal"]);
    assert.deepEqual(a.env("claude"), {});
    assert.equal(a.connectorOf(acct.id), "claude");
    assert.throws(() => a.add("cursor", "Second"), /one sign-in/);
    assert.throws(() => a.remove("claude"), /default/);
    a.remove(acct.id);
    assert.ok(!fs.existsSync(home));
    assert.ok(fs.existsSync(path.join(t.base, "skills")));
    assert.equal(a.list("claude").length, 1);
  } finally { t.done(); }
});

test("the handoff brief carries the conversation and edited files, newest kept", () => {
  const log = [
    { type: "user", text: "Fix the login bug" },
    { type: "tool_use", name: "Edit", input: { file_path: "/w/auth.ts" } },
    { type: "assistant_text", text: "Fixed the token check." },
  ];
  const b = handoffBrief({ cwd: "/w", title: "Login" }, log, "claude-opus-5-5");
  assert.match(b, /taking over a chat that claude-opus-5-5 was working on in \/w/);
  assert.match(b, /Files claude-opus-5-5 edited: \/w\/auth.ts/);
  assert.ok(b.indexOf("Fix the login bug") < b.indexOf("Fixed the token check."));
  const long = Array.from({ length: 30 }, (_, i) => ({ type: "user", text: `${i} ${"x".repeat(5000)}` }));
  const cut = handoffBrief({ cwd: "/w", title: "Long" }, long, "m");
  assert.match(cut, /older steps left out/);
  assert.match(cut, /29 x/);
});

test("the handoff brief stays inside the 60k budget and keeps the newest turns", () => {
  const long = Array.from({ length: 40 }, (_, i) => ({ type: "user", text: `turn${i} ${"y".repeat(5000)}` }));
  const b = handoffBrief({ cwd: "/w", title: "Long" }, long, "m");
  assert.ok(b.length < 61_000);
  assert.match(b, /turn39 /);
  assert.doesNotMatch(b, /turn0 /);
});

test("transfer hands the same chat to another account in place and sends the brief with the next message", async () => {
  const t = scratch();
  const cwd = path.join(t.root, "work");
  fs.mkdirSync(cwd);
  const a = createAccounts({ file: path.join(t.root, "accounts.json") });
  const acct = a.add("claude", "Second");
  const envs = [];
  const m = createSessionManager({
    dir: path.join(t.root, "sessions"), command: [process.execPath, FAKE], accounts: a,
    spawnFn: (file, args, opts) => { envs.push(opts.env.CLAUDE_CONFIG_DIR); return spawn(file, args, opts); },
  });
  try {
    const { id } = m.create({ cwd, prompt: "Build the report slow" });
    const until = async (fn) => { for (let i = 0; i < 400; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 25)); } throw new Error("timeout"); };
    await until(() => m.get(id).session.busy);
    assert.throws(() => m.transfer(id, { model: "claude-sonnet-5-5", account: acct.id }), (e) => e.status === 409);
    await until(() => m.get(id).session.status === "idle");
    assert.throws(() => m.transfer(id, { model: "gpt-6-astra", account: acct.id }), /another engine/);
    const view = m.transfer(id, { model: "claude-sonnet-5-5", account: acct.id });
    assert.equal(view.id, id);
    assert.equal(view.account, acct.id);
    assert.equal(view.claudeSessionId, null);
    const log = m.get(id).transcript;
    const hand = log.filter((e) => e.type === "handoff");
    assert.equal(hand.length, 1);
    assert.equal(hand[0].to.model, "claude-sonnet-5-5");
    assert.match(hand[0].brief, /Build the report/);
    assert.ok(!log.some((e) => e.type === "user" && e.text.includes("You are taking over")));
    m.send(id, "Now add a chart");
    await until(() => m.get(id).transcript.filter((e) => e.type === "assistant_text").length >= 2);
    const after = m.get(id).transcript;
    const users = after.filter((e) => e.type === "user");
    assert.equal(users.at(-1).text, "Now add a chart");
    assert.match(after.filter((e) => e.type === "assistant_text").at(-1).text, /^Echo: You are taking over[\s\S]*Now add a chart$/);
    assert.equal(envs.at(-1), a.env(acct.id).CLAUDE_CONFIG_DIR);
    assert.equal(m.get(id).session.pendingBrief, undefined);
    m.stop(id);
    await until(() => !m.get(id).session.busy);
    assert.ok(m.transfer(id, { model: "claude-opus-5-5" }));
    assert.equal(m.get(id).transcript.filter((e) => e.type === "handoff").length, 2);
  } finally { await m.shutdown(); t.done(); }
});

test("an extra Claude account picks up MCP servers and folder trust added later, and keeps its own sign-in fields", () => {
  const t = scratch();
  try {
    const main = path.join(t.base, ".claude.json");
    fs.writeFileSync(main, JSON.stringify({ oauthAccount: { emailAddress: "main@x" }, mcpServers: { a: { command: "a" } }, projects: {} }));
    const a = createAccounts({ file: path.join(t.root, "accounts.json") });
    const acct = a.add("claude", "Second");
    const home = a.env(acct.id).CLAUDE_CONFIG_DIR;
    const own = path.join(home, ".claude.json");
    const signedIn = { ...JSON.parse(fs.readFileSync(own, "utf8")), oauthAccount: { emailAddress: "second@x" }, projects: { "C:/mine": { hasTrustDialogAccepted: true, lastCost: 3 } } };
    fs.writeFileSync(own, JSON.stringify(signedIn));
    fs.writeFileSync(main, JSON.stringify({ oauthAccount: { emailAddress: "main@x" }, mcpServers: { a: { command: "a" }, b: { url: "http://b" } }, projects: { "C:/repo": { hasTrustDialogAccepted: true, lastCost: 9 } } }));
    a.env(acct.id);
    const after = JSON.parse(fs.readFileSync(own, "utf8"));
    assert.deepEqual(Object.keys(after.mcpServers), ["a", "b"]);
    assert.equal(after.projects["C:/repo"].hasTrustDialogAccepted, true);
    assert.equal(after.projects["C:/repo"].lastCost, undefined, "per account stats stay out");
    assert.equal(after.projects["C:/mine"].lastCost, 3);
    assert.equal(after.oauthAccount.emailAddress, "second@x");
  } finally { t.done(); }
});

test("a damaged accounts file is never overwritten by the next account edit", () => {
  const t = scratch();
  try {
    const file = path.join(t.root, "accounts.json");
    const damaged = '{"names":{},"extra":[{"id":"claude-abcdef","connector":"claude","name":"Work"}';
    fs.writeFileSync(file, damaged);
    const a = createAccounts({ file });
    assert.throws(() => a.add("claude", "New"), { status: 409 });
    assert.throws(() => a.rename("claude", "Main"), { status: 409 });
    assert.equal(fs.readFileSync(file, "utf8"), damaged);
    const fresh = createAccounts({ file: path.join(t.root, "none.json") });
    assert.equal(fresh.add("claude", "First").name, "First", "a missing file is a fresh start");
  } finally { t.done(); }
});

test("MCP servers and folder trust removed from the default Claude account leave the extra account too", () => {
  const t = scratch();
  try {
    const main = path.join(t.base, ".claude.json");
    const repo = { hasTrustDialogAccepted: true, mcpServers: { db: { command: "db" } }, lastCost: 9 };
    fs.writeFileSync(main, JSON.stringify({ projects: { "C:/repo": repo, "C:/old": { hasTrustDialogAccepted: true } } }));
    const a = createAccounts({ file: path.join(t.root, "accounts.json") });
    const acct = a.add("claude", "Second");
    const own = path.join(a.env(acct.id).CLAUDE_CONFIG_DIR, ".claude.json");
    const mine = JSON.parse(fs.readFileSync(own, "utf8"));
    mine.projects["C:/mine"] = { hasTrustDialogAccepted: true };
    fs.writeFileSync(own, JSON.stringify(mine));
    fs.writeFileSync(main, JSON.stringify({ projects: { "C:/repo": { lastCost: 9 } } }));
    a.env(acct.id);
    const after = JSON.parse(fs.readFileSync(own, "utf8")).projects;
    assert.equal(after["C:/repo"].hasTrustDialogAccepted, undefined);
    assert.equal(after["C:/repo"].mcpServers, undefined);
    assert.equal(after["C:/old"].hasTrustDialogAccepted, undefined, "a folder the default file dropped loses its trust");
    assert.equal(after["C:/mine"].hasTrustDialogAccepted, true, "a folder only this account used keeps its trust");
  } finally { t.done(); }
});

test("syncClaudeJson leaves a cut-off .claude.json alone", () => {
  const t = scratch();
  try {
    fs.writeFileSync(path.join(t.base, ".claude.json"), JSON.stringify({ mcpServers: { a: {} } }));
    const a = createAccounts({ file: path.join(t.root, "accounts.json") });
    const acct = a.add("claude", "Cut");
    const mine = path.join(a.env(acct.id).CLAUDE_CONFIG_DIR, ".claude.json");
    const cut = '{"oauthAccount":{"emailAddr';
    fs.writeFileSync(mine, cut);
    a.env(acct.id);
    assert.equal(fs.readFileSync(mine, "utf8"), cut);
  } finally { t.done(); }
});

test("syncClaudeJson rebuilds an empty .claude.json from the shared one", () => {
  const t = scratch();
  try {
    fs.writeFileSync(path.join(t.base, ".claude.json"), JSON.stringify({ mcpServers: { a: {} } }));
    const a = createAccounts({ file: path.join(t.root, "accounts.json") });
    const acct = a.add("claude", "Empty");
    const mine = path.join(a.env(acct.id).CLAUDE_CONFIG_DIR, ".claude.json");
    fs.writeFileSync(mine, "");
    a.env(acct.id);
    assert.deepEqual(JSON.parse(fs.readFileSync(mine, "utf8")).mcpServers, { a: {} });
  } finally { t.done(); }
});

test("syncClaudeJson writes through a temp file so a failed write keeps the old one", () => {
  const t = scratch();
  const real = fs.writeFileSync;
  try {
    fs.writeFileSync(path.join(t.base, ".claude.json"), JSON.stringify({ mcpServers: { a: {} } }));
    const a = createAccounts({ file: path.join(t.root, "accounts.json") });
    const acct = a.add("claude", "Atomic");
    const mine = path.join(a.env(acct.id).CLAUDE_CONFIG_DIR, ".claude.json");
    const old = fs.readFileSync(mine, "utf8");
    fs.writeFileSync(path.join(t.base, ".claude.json"), JSON.stringify({ mcpServers: { b: {} } }));
    fs.writeFileSync = (f, ...rest) => {
      if (path.resolve(String(f)).startsWith(path.resolve(mine))) { real(f, "{", ...rest.slice(1)); throw new Error("disk full"); }
      return real(f, ...rest);
    };
    try { a.env(acct.id); } catch {}
    fs.writeFileSync = real;
    assert.equal(fs.readFileSync(mine, "utf8"), old);
  } finally { fs.writeFileSync = real; t.done(); }
});

test("a directory junction in the default folder is shared as a directory", () => {
  const t = scratch();
  try {
    const target = path.join(t.root, "elsewhere");
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, "note.txt"), "hi");
    fs.symlinkSync(target, path.join(t.base, "linked"), "junction");
    const a = createAccounts({ file: path.join(t.root, "accounts.json") });
    const acct = a.add("claude", "Junction");
    const home = a.env(acct.id).CLAUDE_CONFIG_DIR;
    assert.equal(fs.readFileSync(path.join(home, "linked", "note.txt"), "utf8"), "hi");
  } finally { t.done(); }
});

test("the default account's home has no trailing separator", () => {
  const s = scratch();
  const old = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = s.base + path.sep;
  try {
    const a = createAccounts({ file: path.join(s.root, "accounts.json") });
    assert.equal(a.list("claude")[0].home, s.base);
  } finally { process.env.CLAUDE_CONFIG_DIR = old; s.done(); }
});

test("accountOfTranscript maps a transcript to the account whose config folder holds it", () => {
  const t = scratch();
  try {
    const a = createAccounts({ file: path.join(t.root, "accounts.json") });
    const acct = a.add("claude", "Second");
    const own = path.join(t.root, "accounts", acct.id, "projects", "-tmp-x", "s1.jsonl");
    assert.equal(a.accountOfTranscript(own), acct.id);
    assert.equal(a.accountOfTranscript(path.join(t.base, "projects", "-tmp-x", "s2.jsonl")), "claude");
    assert.equal(a.accountOfTranscript(path.join(t.root, "elsewhere", "s3.jsonl")), null);
    assert.equal(a.accountOfTranscript(path.join(t.base, "..", "claude-other", "s4.jsonl")), null);
    assert.equal(a.accountOfTranscript(undefined), null);
  } finally { t.done(); }
});

test("a failed atomic replace never truncates the live .claude.json", () => {
  const t = scratch();
  const real = fs.renameSync;
  try {
    fs.writeFileSync(path.join(t.base, ".claude.json"), JSON.stringify({ mcpServers: { a: {} } }));
    const a = createAccounts({ file: path.join(t.root, "accounts.json") });
    const acct = a.add("claude", "Rename");
    const mine = path.join(a.env(acct.id).CLAUDE_CONFIG_DIR, ".claude.json");
    const old = fs.readFileSync(mine, "utf8");
    fs.writeFileSync(path.join(t.base, ".claude.json"), JSON.stringify({ mcpServers: { b: {} } }));
    fs.renameSync = (from, to) => { if (path.resolve(String(to)) === path.resolve(mine)) throw Object.assign(new Error("busy"), { code: "EXDEV" }); return real(from, to); };
    a.env(acct.id);
    fs.renameSync = real;
    assert.equal(fs.readFileSync(mine, "utf8"), old);
    assert.deepEqual(fs.readdirSync(path.dirname(mine)).filter((f) => f.endsWith(".tmp")), []);
  } finally { fs.renameSync = real; t.done(); }
});
