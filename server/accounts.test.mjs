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

test("transfer starts a new chat on the target account seeded with the old one, and stops the old one", async () => {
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
    const { id } = m.create({ cwd, prompt: "Build the report" });
    const until = async (fn) => { for (let i = 0; i < 200; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 25)); } throw new Error("timeout"); };
    await until(() => m.get(id).session.status === "idle");
    assert.throws(() => m.transfer(id, { model: "gpt-6-astra", account: acct.id }), /another engine/);
    const next = m.transfer(id, { model: "claude-sonnet-5-5", account: acct.id });
    assert.equal(next.account, acct.id);
    assert.equal(next.handoffFrom, id);
    assert.equal(m.get(id).session.handoffTo, next.id);
    const first = m.get(next.id).transcript.find((e) => e.type === "user");
    assert.match(first.text, /Build the report/);
    assert.equal(envs.at(-1), a.env(acct.id).CLAUDE_CONFIG_DIR);
  } finally { await m.shutdown(); t.done(); }
});
