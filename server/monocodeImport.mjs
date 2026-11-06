// Replays MonoCode sessions into Canopy's chat store so they list with their original times and resume by provider id.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const defaultFile = () => process.env.CANOPY_MONOCODE_DB ?? (process.platform === "win32"
  ? path.join(process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"), "com.monocode.desktop", "monocode.db")
  : process.platform === "darwin"
    ? path.join(os.homedir(), "Library", "Application Support", "com.monocode.desktop", "monocode.db")
    : path.join(os.homedir(), ".local", "share", "com.monocode.desktop", "monocode.db"));

const MAVEN_ACCOUNT = "account-e72e1995-87fc-4c2d-99ad-feace4856234";
const MODES = { auto: "acceptEdits", "full-access": "bypassPermissions", supervised: "default" };
const WORK = [`${os.homedir()}/Work`, `${os.homedir()}/Desktop/Josh H Vault`];
const under = (dir, cwd) => cwd === dir || cwd.startsWith(dir.replace(/\/+$/, "") + "/");

const CLAUDE = { opus: "claude-opus-5-5", sonnet: "claude-sonnet-5-5", haiku: "claude-haiku-5-5", fable: "claude-fable-5-1" };

function modelOf(m = "") {
  const [harness, name = ""] = m.split(":");
  if (harness === "cursor") return "composer-2.5";
  if (harness === "codex") return name;
  if (name.startsWith("claude-")) return name;
  return CLAUDE[/^(opus|sonnet|haiku|fable)/.exec(name)?.[1]] ?? CLAUDE.opus;
}

function rootOf(cwd, { projects = [], dailyDesk }) {
  if (WORK.some((w) => under(w, cwd))) return dailyDesk ?? null;
  let best = null;
  for (const { folder } of projects) if (folder && under(folder, cwd) && folder.length > (best?.length ?? -1)) best = folder;
  return best;
}

// MonoCode keeps a one-line summary per tool call ("Read /tmp/a.md", "Find ceops"), not the raw input.
function toolEvents(t, id) {
  const name = { execute: "Bash", read: "Read", edit: "Edit", search: "Grep" }[t.kind] ?? t.kind ?? "tool";
  const input = t.kind === "read" || t.kind === "edit" ? { file_path: t.paths?.[0] ?? t.title.replace(/^(Read|Write|Edit) /, "") } : { description: t.title };
  return [
    { type: "tool_use", id, name, input },
    { type: "tool_result", toolUseId: id, content: String(t.detail ?? t.preview ?? ""), isError: t.status === "failed" || t.status === "error" },
  ];
}

export function convertSession(row, { projects, dailyDesk, mavenAccount, host } = {}) {
  const model = modelOf(row.model);
  const meta = {
    id: row.id, host, cwd: row.cwd, model, mode: MODES[row.runtime_mode] ?? "default",
    account: row.provider_account_id === MAVEN_ACCOUNT ? mavenAccount ?? null : null, device: "local",
    title: String(row.title ?? "").replace(/^(claude|codex|cursor) · /, ""),
    claudeSessionId: row.provider_session_id ?? null, status: "stopped",
    created: new Date(row.created_at).toISOString(), last: new Date(row.updated_at).toISOString(),
    archived: !!row.archived, note: null, root: rootOf(row.cwd, { projects, dailyDesk }), imported: "monocode", queue: [],
  };
  let at = row.created_at;
  const events = [{ type: "init", model, claudeSessionId: meta.claudeSessionId, ts: at }];
  const add = (type, fields, ts = at) => events.push({ type, ...fields, ts: (at = Math.min(Math.max(ts, at), row.updated_at)) });
  JSON.parse(row.blocks_json || "[]").forEach((b, i) => {
    if (b.role === "user") {
      if (!b.internal) add("user", { text: b.text }, b.startedAt ?? b.sentAt ?? at);
    } else if (b.role === "plan") add("assistant_text", { text: b.plan?.originalText ?? b.text });
    else if (["assistant", "system", "handoff"].includes(b.role)) add("assistant_text", { text: b.text });
    else if (b.role === "tool" && b.tool) for (const e of toolEvents(b.tool, b.tool.callId ?? `tool-${i}`)) add(e.type, e);
  });
  return {
    meta,
    events: events.map(({ ts, ...e }, i) => ({ seq: i + 1, ts: new Date(ts).toISOString(), ...e })),
  };
}

// Assumed MonoCode schema (confirm on the Mac): mono_transcripts(id, session_id), mono_turns(id, transcript_id),
// mono_blocks(id, turn_id, seq, is_draft, block_json). A session with a transcript row reads its blocks from there.
// Blocks sort by turn (mono_turns.id) first, because seq restarts at 0 in every turn.
const TRANSCRIPT_BLOCKS = `SELECT b.block_json FROM mono_blocks b JOIN mono_turns t ON t.id = b.turn_id
  JOIN mono_transcripts r ON r.id = t.transcript_id WHERE r.session_id = ? AND NOT COALESCE(b.is_draft, 0) ORDER BY t.id, b.seq`;
const HAS_TRANSCRIPT = "SELECT 1 FROM mono_transcripts WHERE session_id = ? LIMIT 1";

// Habit-run chats (automation_id set) belong to the Canopy whose soul folder owns the habit.
// manifest: { habits: { <automation id or habit name>: <soul folder> }, agents: { <soul folder>: <agent id> } }
function canopyOf(row, manifest, habitName) {
  if (!row.automation_id || !manifest) return null;
  const soul = manifest.habits?.[row.automation_id] ?? manifest.habits?.[habitName(row.automation_id)];
  return (soul && manifest.agents?.[soul]) || null;
}

export function importChats({ dbFile = defaultFile(), sessionsDir, host, projects, dailyDesk, mavenAccount, dryRun = false, reimport = null, manifest = null } = {}) {
  const db = new (process.getBuiltinModule("node:sqlite").DatabaseSync)(dbFile, { readOnly: true });
  let rows;
  const out = { imported: 0, skipped: 0, byHarness: {}, byRoot: {}, resumable: 0, badBlocks: 0 };
  const blocksOf = new Map();
  const names = new Map();
  try {
    rows = db.prepare("SELECT * FROM sessions").all();
    let has, blocks;
    try {
      has = db.prepare(HAS_TRANSCRIPT);
      blocks = db.prepare(TRANSCRIPT_BLOCKS);
    } catch (err) {
      if (!/no such (table|column)/i.test(String(err?.message))) throw err; // no mono_* tables: blocks_json only
    }
    if (has) for (const r of rows) {
      if (!has.get(r.id)) continue;
      const parsed = [];
      for (const b of blocks.all(r.id)) {
        try { parsed.push(JSON.parse(b.block_json)); } catch { out.badBlocks++; }
      }
      blocksOf.set(r.id, JSON.stringify(parsed));
    }
    try { for (const a of db.prepare("SELECT id, name FROM automations").all()) names.set(a.id, a.name); } catch { /* no automations table */ }
  } finally { db.close(); }
  const only = reimport ? new Set(reimport) : null;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  if (!dryRun) fs.mkdirSync(sessionsDir, { recursive: true });
  for (const src of rows) {
    const metaFile = path.join(sessionsDir, `${src.id}.json`);
    const exists = fs.existsSync(metaFile);
    if (only ? !only.has(src.id) : exists) { out.skipped++; continue; }
    const row = blocksOf.has(src.id) ? { ...src, blocks_json: blocksOf.get(src.id) } : src;
    const { meta, events } = convertSession(row, { projects, dailyDesk, mavenAccount, host });
    const canopy = canopyOf(row, manifest, (id) => names.get(id));
    if (canopy) meta.canopy = canopy;
    out.imported++;
    out.byHarness[row.harness] = (out.byHarness[row.harness] ?? 0) + 1;
    out.byRoot[meta.root ?? "none"] = (out.byRoot[meta.root ?? "none"] ?? 0) + 1;
    if (row.provider_session_id) out.resumable++;
    if (dryRun) continue;
    for (const f of [metaFile, path.join(sessionsDir, `${src.id}.jsonl`)]) if (fs.existsSync(f)) fs.copyFileSync(f, `${f}.bak-${stamp}`);
    fs.writeFileSync(path.join(sessionsDir, `${row.id}.jsonl`), events.map((e) => JSON.stringify(e) + "\n").join(""));
    fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2));
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const get = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
  const projects = a.includes("--projects") ? JSON.parse(fs.readFileSync(get("--projects"), "utf8")) : [];
  console.log(JSON.stringify(importChats({
    dbFile: a.includes("--db") ? get("--db") : defaultFile(), sessionsDir: get("--sessions"), host: get("--host"),
    projects, dailyDesk: get("--daily-desk"), mavenAccount: get("--maven-account"), dryRun: a.includes("--dry-run"), reimport: a.includes("--reimport") ? get("--reimport").split(",") : null,
    manifest: a.includes("--manifest") ? JSON.parse(fs.readFileSync(get("--manifest"), "utf8")) : null,
  }), null, 2));
}
