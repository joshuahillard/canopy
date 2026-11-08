import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { convertSession, importChats } from "./monocodeImport.mjs";
import { validModel } from "./claudeAdapter.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mono-import-"));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const H = os.homedir();
const opts = { host: "H", dailyDesk: "/desk", mavenAccount: "acct-1", projects: [{ folder: `${H}/Developer/maven` }, { folder: `${H}/Developer/maven/MavenOS` }] };
const T = 1_700_000_000_000;
const row = (o = {}) => ({
  id: "s1", cwd: `${H}`, harness: "claude", model: "claude:opus", runtime_mode: "auto", title: "claude · Hello",
  provider_session_id: "p1", provider_account_id: null, archived: 0, created_at: T, updated_at: T + 10_000,
  blocks_json: JSON.stringify([
    { role: "user", text: "hi", startedAt: T + 2000 },
    { role: "reasoning", text: "x" },
    { role: "assistant", text: "yo" },
    { role: "tool", tool: { kind: "execute", title: "ls", status: "failed", callId: "c1", detail: "boom" } },
    { role: "user", text: "internal", internal: true },
    { role: "user", text: "late", startedAt: T + 99_000 },
    { role: "user", text: "back", startedAt: T + 1 },
  ]), ...o,
});

test("model, mode, account, title", () => {
  for (const [m, want] of [["claude:opus", "claude-opus-5-5"], ["claude:opus-5", "claude-opus-5-5"], ["claude:sonnet", "claude-sonnet-5-5"], ["claude:fable", "claude-fable-5-1"], ["claude:fable-5-1", "claude-fable-5-1"], ["codex:gpt-6-sol", "gpt-6-sol"], ["cursor:claude-opus-5-5", "composer-2.5"]]) {
    const { meta } = convertSession(row({ model: m }), opts);
    assert.equal(meta.model, want);
    assert.ok(validModel(meta.model));
  }
  assert.equal(convertSession(row(), opts).meta.mode, "acceptEdits");
  assert.equal(convertSession(row({ runtime_mode: "full-access" }), opts).meta.mode, "bypassPermissions");
  assert.equal(convertSession(row({ runtime_mode: "supervised" }), opts).meta.mode, "default");
  assert.equal(convertSession(row({ provider_account_id: "account-e72e1995-87fc-4c2d-99ad-feace4856234" }), opts).meta.account, "acct-1");
  assert.equal(convertSession(row({ provider_account_id: "default" }), opts).meta.account, null);
  const { meta } = convertSession(row({ title: "codex · Hi" }), opts);
  assert.equal(meta.title, "Hi");
  assert.equal(meta.claudeSessionId, "p1");
  assert.equal(meta.status, "stopped");
});

test("root rules", () => {
  const root = (cwd) => convertSession(row({ cwd }), opts).meta.root;
  assert.equal(root(`${H}/Work/Vault`), "/desk");
  assert.equal(root(`${H}/Work`), "/desk");
  assert.equal(root(`${H}/Desktop/Josh H Vault/x`), "/desk");
  assert.equal(root(`${H}/Developer/maven/MavenOS/sub`), `${H}/Developer/maven/MavenOS`);
  assert.equal(root(`${H}/Developer/mavenX`), null);
  assert.equal(root(`${H}`), null);
  assert.equal(convertSession(row({ cwd: `${H}/Work/Vault` }), opts).meta.cwd, `${H}/Work/Vault`);
});

test("events, archived, ts ordering", () => {
  const { meta, events } = convertSession(row({ archived: 1 }), opts);
  assert.equal(meta.archived, true);
  assert.deepEqual(events.map((e) => e.type), ["init", "user", "assistant_text", "tool_use", "tool_result", "user", "user"]);
  assert.deepEqual(events.map((e) => e.seq), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(events[3].name, "Bash");
  assert.deepEqual(events[3].input, { description: "ls" });
  assert.equal(events[4].isError, true);
  assert.equal(events[4].content, "boom");
  const ts = events.map((e) => Date.parse(e.ts));
  assert.deepEqual([...ts].sort((a, b) => a - b), ts);
  assert.equal(ts[0], T);
  assert.equal(ts[2], T + 2000);
  assert.equal(ts.at(-1), T + 10_000);
});

test("import is idempotent and leaves the source db untouched", () => {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const dbFile = path.join(tmp, "m.db");
  const db = new DatabaseSync(dbFile);
  db.exec("CREATE TABLE sessions (id, cwd, harness, model, runtime_mode, title, provider_session_id, blocks_json, created_at, updated_at, archived, provider_account_id)");
  const ins = db.prepare("INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?,?)");
  for (const r of [row(), row({ id: "s2", harness: "codex", model: "codex:gpt-6-sol", cwd: `${H}/Work`, provider_session_id: null })])
    ins.run(r.id, r.cwd, r.harness, r.model, r.runtime_mode, r.title, r.provider_session_id, r.blocks_json, r.created_at, r.updated_at, r.archived, r.provider_account_id);
  db.close();
  const before = [fs.statSync(dbFile).mtimeMs, fs.readFileSync(dbFile)];
  const sessionsDir = path.join(tmp, "chats");
  const sum = importChats({ dbFile, sessionsDir, ...opts });
  assert.deepEqual(sum, { imported: 2, skipped: 0, byHarness: { claude: 1, codex: 1 }, byRoot: { none: 1, "/desk": 1 }, resumable: 1, badBlocks: 0 });
  const meta = JSON.parse(fs.readFileSync(path.join(sessionsDir, "s1.json"), "utf8"));
  assert.equal(meta.imported, "monocode");
  assert.equal(fs.readFileSync(path.join(sessionsDir, "s1.jsonl"), "utf8").trim().split("\n").length, 7);
  const again = importChats({ dbFile, sessionsDir, ...opts });
  assert.equal(again.imported, 0);
  assert.equal(again.skipped, 2);
  assert.equal(fs.statSync(dbFile).mtimeMs, before[0]);
  assert.ok(fs.readFileSync(dbFile).equals(before[1]));
});

test("Haiku, Sonnet and full Claude model ids keep their model", () => {
  for (const [m, want] of [["claude:haiku", "claude-haiku-5-5"], ["claude:sonnet-5-5", "claude-sonnet-5-5"], ["claude:claude-sonnet-4-6", "claude-sonnet-4-6"], ["claude:", "claude-opus-5-5"]]) {
    const { meta } = convertSession(row({ model: m }), opts);
    assert.equal(meta.model, want, m);
    assert.ok(validModel(meta.model), m);
  }
});

test("a project with no folder does not stop the import", () => {
  const { meta } = convertSession(row({ cwd: `${H}/Developer/maven/x` }), { ...opts, projects: [{ folder: null }, ...opts.projects] });
  assert.equal(meta.root, `${H}/Developer/maven`);
});

test("the CLI leaves optional settings unset when their flags are missing", async () => {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const { execFileSync } = await import("node:child_process");
  const dbFile = path.join(tmp, "cli.db");
  const db = new DatabaseSync(dbFile);
  db.exec("CREATE TABLE sessions (id, cwd, harness, model, runtime_mode, title, provider_session_id, blocks_json, created_at, updated_at, archived, provider_account_id)");
  const r = row({ id: "w1", cwd: `${H}/Work` });
  db.prepare("INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(r.id, r.cwd, r.harness, r.model, r.runtime_mode, r.title, r.provider_session_id, r.blocks_json, r.created_at, r.updated_at, r.archived, r.provider_account_id);
  db.close();
  const script = path.join(import.meta.dirname, "monocodeImport.mjs");
  const out = JSON.parse(execFileSync(process.execPath, [script, "--db", dbFile, "--sessions", path.join(tmp, "cli-chats"), "--host", "H", "--dry-run"], { encoding: "utf8" }));
  assert.deepEqual(out.byRoot, { none: 1 });
});

test("a corrupt blocks_json is counted and does not stop the import", () => {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const dbFile = path.join(tmp, "bad.db");
  const db = new DatabaseSync(dbFile);
  db.exec("CREATE TABLE sessions (id, cwd, harness, model, runtime_mode, title, provider_session_id, blocks_json, created_at, updated_at, archived, provider_account_id)");
  const ins = db.prepare("INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?,?)");
  for (const r of [row({ id: "bad", blocks_json: "{not json" }), row({ id: "good" })])
    ins.run(r.id, r.cwd, r.harness, r.model, r.runtime_mode, r.title, r.provider_session_id, r.blocks_json, r.created_at, r.updated_at, r.archived, r.provider_account_id);
  db.close();
  const sessionsDir = path.join(tmp, "bad-chats");
  const sum = importChats({ dbFile, sessionsDir, ...opts });
  assert.equal(sum.imported, 2);
  assert.equal(sum.badBlocks, 1);
  assert.equal(fs.readFileSync(path.join(sessionsDir, "bad.jsonl"), "utf8").trim().split("\n").length, 1);
  assert.equal(fs.readFileSync(path.join(sessionsDir, "good.jsonl"), "utf8").trim().split("\n").length, 7);
});

test("a blocks_json that parses to a non-array is counted and does not stop the import", () => {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const dbFile = path.join(tmp, "nonarray.db");
  const db = new DatabaseSync(dbFile);
  db.exec("CREATE TABLE sessions (id, cwd, harness, model, runtime_mode, title, provider_session_id, blocks_json, created_at, updated_at, archived, provider_account_id)");
  const ins = db.prepare("INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?,?)");
  for (const r of [row({ id: "nul", blocks_json: "null" }), row({ id: "obj", blocks_json: "{}" }), row({ id: "good" })])
    ins.run(r.id, r.cwd, r.harness, r.model, r.runtime_mode, r.title, r.provider_session_id, r.blocks_json, r.created_at, r.updated_at, r.archived, r.provider_account_id);
  db.close();
  const sum = importChats({ dbFile, sessionsDir: path.join(tmp, "nonarray-chats"), ...opts });
  assert.equal(sum.imported, 3);
  assert.equal(sum.badBlocks, 2);
});
