import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { importChats } from "./monocodeImport.mjs";

// Assumed MonoCode schema for these tests (confirm on the Mac):
//   sessions(..., blocks_json, automation_id)
//   mono_transcripts(id, session_id), mono_turns(id, transcript_id),
//   mono_blocks(id, turn_id, seq, is_draft, block_json), automations(id, name).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mono-reimport-"));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const T = 1_700_000_000_000;
const opts = { host: "H", dailyDesk: "/desk", mavenAccount: "acct-1", projects: [] };
const row = (o = {}) => ({
  id: "s1", cwd: os.homedir(), harness: "claude", model: "claude:opus", runtime_mode: "auto", title: "claude · Hello",
  provider_session_id: "p1", provider_account_id: null, archived: 0, created_at: T, updated_at: T + 10_000, automation_id: null,
  blocks_json: JSON.stringify([{ role: "user", text: "legacy", startedAt: T + 1 }]), ...o,
});

function monoDb(name) {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const dbFile = path.join(tmp, name);
  const db = new DatabaseSync(dbFile);
  db.exec(`CREATE TABLE sessions (id, cwd, harness, model, runtime_mode, title, provider_session_id, blocks_json, created_at, updated_at, archived, provider_account_id, automation_id);
    CREATE TABLE mono_transcripts (id, session_id); CREATE TABLE mono_turns (id, transcript_id);
    CREATE TABLE mono_blocks (id, turn_id, seq, is_draft, block_json); CREATE TABLE automations (id, name);`);
  const addSession = (r) => db.prepare("INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(r.id, r.cwd, r.harness, r.model, r.runtime_mode, r.title, r.provider_session_id, r.blocks_json, r.created_at, r.updated_at, r.archived, r.provider_account_id, r.automation_id);
  return { db, dbFile, addSession };
}

const texts = (f) => fs.readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l).text).filter(Boolean);

test("sessions with a transcript read mono_blocks in turn then seq order and skip drafts", () => {
  const { db, dbFile, addSession } = monoDb("t.db");
  addSession(row({ id: "m1" }));
  addSession(row({ id: "m2" }));
  db.exec("INSERT INTO mono_transcripts VALUES ('t1','m1'); INSERT INTO mono_turns VALUES ('u1','t1'), ('u2','t1')");
  const blk = db.prepare("INSERT INTO mono_blocks VALUES (?,?,?,?,?)");
  blk.run("b3", "u2", 3, 0, JSON.stringify({ role: "assistant", text: "third" }));
  blk.run("b1", "u1", 1, 0, JSON.stringify({ role: "user", text: "first", startedAt: T + 1000 }));
  blk.run("bd", "u1", 2, 1, JSON.stringify({ role: "assistant", text: "DRAFT" }));
  blk.run("b4", "u1", 4, 0, JSON.stringify({ role: "assistant", text: "fourth" }));
  db.close();
  const sessionsDir = path.join(tmp, "chats-m");
  importChats({ dbFile, sessionsDir, ...opts });
  assert.deepEqual(texts(path.join(sessionsDir, "m1.jsonl")), ["first", "fourth", "third"]);
  assert.deepEqual(texts(path.join(sessionsDir, "m2.jsonl")), ["legacy"]);
});

test("reimport rewrites only named sessions, backs up, and groups habit runs under their Canopy", () => {
  const { db, dbFile, addSession } = monoDb("r.db");
  addSession(row({ id: "a1", automation_id: "h1" }));
  addSession(row({ id: "a2" }));
  addSession(row({ id: "a3", automation_id: "h-unknown" }));
  db.exec("INSERT INTO automations VALUES ('h1','Morning sweep')");
  db.exec("INSERT INTO mono_transcripts VALUES ('t1','a1'); INSERT INTO mono_turns VALUES ('u1','t1')");
  db.prepare("INSERT INTO mono_blocks VALUES ('b1','u1',1,0,?)").run(JSON.stringify({ role: "assistant", text: "from blocks" }));
  db.close();
  const sessionsDir = path.join(tmp, "chats-r");
  importChats({ dbFile, sessionsDir, ...opts });
  assert.equal(JSON.parse(fs.readFileSync(path.join(sessionsDir, "a1.json"), "utf8")).canopy, undefined);
  fs.writeFileSync(path.join(sessionsDir, "a2.jsonl"), "STALE\n");
  fs.writeFileSync(path.join(sessionsDir, "a1.jsonl"), '{"text":"old a1"}\n');

  const manifest = { habits: { "Morning sweep": "soul-1" }, agents: { "soul-1": "desk" } };
  const sum = importChats({ dbFile, sessionsDir, ...opts, reimport: ["a1", "a3"], manifest });
  assert.equal(sum.imported, 2);
  assert.equal(sum.skipped, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(sessionsDir, "a1.json"), "utf8")).canopy, "desk");
  assert.equal(JSON.parse(fs.readFileSync(path.join(sessionsDir, "a3.json"), "utf8")).canopy, undefined);
  assert.equal(fs.readFileSync(path.join(sessionsDir, "a2.jsonl"), "utf8"), "STALE\n");

  const files = fs.readdirSync(sessionsDir);
  assert.equal(files.filter((f) => /^a1\.jsonl\.bak-/.test(f)).length, 1);
  assert.equal(files.filter((f) => /^a1\.json\.bak-/.test(f)).length, 1);
  assert.equal(files.filter((f) => /^a2\.[a-z]+\.bak-/.test(f)).length, 0);
  assert.deepEqual(texts(path.join(sessionsDir, files.find((f) => /^a1\.jsonl\.bak-/.test(f)))), ["old a1"]);
  assert.deepEqual(texts(path.join(sessionsDir, "a1.jsonl")), ["from blocks"]);
});

test("seq restarts in every turn, so blocks sort by turn first", () => {
  const { db, dbFile, addSession } = monoDb("turns.db");
  addSession(row({ id: "m1" }));
  db.exec("INSERT INTO mono_transcripts VALUES ('t1','m1'); INSERT INTO mono_turns VALUES ('u1','t1'), ('u2','t1')");
  const blk = db.prepare("INSERT INTO mono_blocks VALUES (?,?,?,?,?)");
  for (const turn of ["u2", "u1"]) for (const seq of [3, 2, 1, 0]) blk.run(`${turn}-${seq}`, turn, seq, 0, JSON.stringify({ role: "assistant", text: `${turn}.${seq}` }));
  db.close();
  const sessionsDir = path.join(tmp, "chats-turns");
  importChats({ dbFile, sessionsDir, ...opts });
  assert.deepEqual(texts(path.join(sessionsDir, "m1.jsonl")), ["u1.0", "u1.1", "u1.2", "u1.3", "u2.0", "u2.1", "u2.2", "u2.3"]);
});

test("one bad block is skipped and counted, and later sessions still import", () => {
  const { db, dbFile, addSession } = monoDb("bad.db");
  addSession(row({ id: "m1", created_at: T }));
  addSession(row({ id: "m2", created_at: T + 1 }));
  db.exec("INSERT INTO mono_transcripts VALUES ('t1','m1'), ('t2','m2'); INSERT INTO mono_turns VALUES ('u1','t1'), ('u2','t2')");
  const blk = db.prepare("INSERT INTO mono_blocks VALUES (?,?,?,?,?)");
  blk.run("a", "u1", 0, 0, JSON.stringify({ role: "assistant", text: "good one" }));
  blk.run("b", "u1", 1, 0, "{not json");
  blk.run("c", "u2", 0, 0, JSON.stringify({ role: "assistant", text: "later session" }));
  db.close();
  const sessionsDir = path.join(tmp, "chats-bad");
  const out = importChats({ dbFile, sessionsDir, ...opts });
  assert.equal(out.badBlocks, 1);
  assert.equal(out.imported, 2);
  assert.deepEqual(texts(path.join(sessionsDir, "m1.jsonl")), ["good one"]);
  assert.deepEqual(texts(path.join(sessionsDir, "m2.jsonl")), ["later session"]);
});

test("a database with no mono tables still imports from blocks_json", () => {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const dbFile = path.join(tmp, "plain.db");
  const db = new DatabaseSync(dbFile);
  db.exec("CREATE TABLE sessions (id, cwd, harness, model, runtime_mode, title, provider_session_id, blocks_json, created_at, updated_at, archived, provider_account_id, automation_id)");
  const r = row({ id: "p1" });
  db.prepare("INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").run(r.id, r.cwd, r.harness, r.model, r.runtime_mode, r.title, r.provider_session_id, r.blocks_json, r.created_at, r.updated_at, r.archived, r.provider_account_id, r.automation_id);
  db.close();
  const sessionsDir = path.join(tmp, "chats-plain");
  assert.equal(importChats({ dbFile, sessionsDir, ...opts }).imported, 1);
  assert.deepEqual(texts(path.join(sessionsDir, "p1.jsonl")), ["legacy"]);
});
