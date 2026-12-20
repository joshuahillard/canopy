// Canopies: Canopy's standing agents. Each Canopy is a cloud agent (cloud-agents.json) plus
// optional extras in canopies.json beside it: { <id>: { color, job, monoSession, memory: [paths] } } or { canopies: [{ id, ... }] }.
// One ongoing chat per Canopy (stored as monoSession); habit runs show as cards. Starts go through remote-agents,
// so the login check and the cloud write guard apply to every message.
import fs from "node:fs";
import path from "node:path";
import { fail } from "./http.mjs";
import { readJson, writeAtomic } from "./jsonFile.mjs";
const lines = (file) => { try { return fs.readFileSync(file, "utf8").split("\n").flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } }); } catch { return []; } };
const REFRESH_MS = 3000;
// How much of the chat so far goes with a follow-up message, newest kept. A start passes the prompt on the command line.
const HISTORY_CHARS = 8000;
const LEGACY_MS = 60_000;
const SAFE_ID = /^[A-Za-z0-9._-]+$/;

export function createCanopies({ file, remote, automations, sessionsDir, now = Date.now } = {}) {
  const extraFile = path.join(path.dirname(file), "canopies.json");

  const agents = () => readJson(file, {}).agents ?? [];
  const extras = () => {
    const j = readJson(extraFile, {});
    const list = Array.isArray(j.canopies) ? j.canopies : Object.entries(j).map(([id, v]) => ({ id, ...v }));
    return new Map(list.filter((e) => e && typeof e.id === "string").map((e) => [e.id, e]));
  };
  // Writes one Canopy's entry back in the shape the file already has, after a timestamped .bak copy.
  const saveExtra = (id, patch) => {
    const exists = fs.existsSync(extraFile);
    const raw = readJson(extraFile, null);
    if (exists && raw === null) throw fail(500, "canopies.json could not be read, so nothing was saved.");
    const stamp = new Date(now()).toISOString().replace(/[:.]/g, "-");
    if (exists) fs.copyFileSync(extraFile, `${extraFile}.bak-${stamp}`);
    const j = raw ?? {};
    const next = { ...(extras().get(id) ?? { id }), ...patch };
    if (Array.isArray(j.canopies)) {
      const rest = j.canopies.filter((e) => e?.id !== id);
      writeAtomic(extraFile, JSON.stringify({ ...j, canopies: [...rest, next] }, null, 2));
    } else {
      const { id: _id, ...value } = next;
      writeAtomic(extraFile, JSON.stringify({ ...j, [id]: value }, null, 2));
    }
  };
  const canopy = (id) => {
    const a = agents().find((x) => x.id === id);
    if (!a) throw fail(404, "No such Canopy.");
    return { a, x: extras().get(id) ?? {} };
  };
  const chatFile = (sid) => (sid && SAFE_ID.test(sid) ? path.join(sessionsDir, `${sid}.jsonl`) : null);

  // Canopy id -> its session metas. Rebuilt only when the sessions folder changes (a file added or removed),
  // so the 5 s chat poll no longer reads every session file.
  let index = { stamp: null, by: new Map() };
  const sessionIndex = () => {
    let stamp = null;
    try { stamp = fs.statSync(sessionsDir).mtimeMs; } catch { return new Map(); }
    if (index.stamp === stamp) return index.by;
    const by = new Map();
    let names = [];
    try { names = fs.readdirSync(sessionsDir).filter((n) => n.endsWith(".json")); } catch { /* no chats yet */ }
    for (const n of names) {
      const meta = readJson(path.join(sessionsDir, n), null);
      if (typeof meta?.canopy === "string") by.set(meta.canopy, [...(by.get(meta.canopy) ?? []), meta]);
    }
    index = { stamp, by };
    return by;
  };

  const runCards = (id, chatEvents) => {
    const habits = (sessionIndex().get(id) ?? []).map((meta) => {
      const last = lines(path.join(sessionsDir, `${meta.id}.jsonl`)).reverse().find((e) => e.type === "assistant_text" && e.text?.trim());
      return { kind: "season", sessionId: meta.id, title: meta.title, startedAt: meta.created, resultLine: last?.text.trim().split("\n")[0] ?? "" };
    });
    const owned = new Set((automations?.list() ?? []).filter((u) => u.owner === id).map((u) => u.id));
    const known = new Set(habits.map((h) => h.sessionId));
    const seasons = [...owned].flatMap((aid) => automations.runs(aid)).filter((r) => !known.has(r.sessionId)).map((r) => ({
      kind: "season", sessionId: r.sessionId ?? r.id, title: r.automationName ?? "Season", startedAt: r.startedAt,
      resultLine: r.skipped ? "Nothing to report" : [r.summary, r.error].flatMap((t) => String(t ?? "").split("\n")).find((l) => l.trim())?.trim() ?? "",
      status: r.status, url: r.url ?? undefined,
    }));
    // Cloud runs started from the Canopy chat: the answer was copied into the chat by sync().
    const cloud = remote.runs().filter((r) => r.agentId === id && !r.automationId).map((r) => {
      const answer = [...chatEvents].reverse().find((e) => e.runId === r.id && e.type === "assistant_text");
      return { kind: "run", sessionId: r.id, title: `Run ${new Date(r.startedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`, startedAt: r.startedAt, resultLine: answer?.text?.split("\n")[0] ?? (r.state === "running" ? "Running" : ""), url: r.url ?? undefined };
    });
    return [...habits, ...seasons, ...cloud].sort((p, q) => String(q.startedAt).localeCompare(String(p.startedAt)));
  };

  // Reads the cloud runs once (throttled), then copies each finished run's answer and tool steps into the chat whose
  // message started it (its user event carries startsRun). Habit runs and runs from before a reset never land in the
  // current chat. Each run lands once: its events carry runId. A run decided once is not looked at again.
  let lastRefresh = -Infinity;
  const settled = new Set();
  // A run started before startsRun existed is found by its user message, written right after the start.
  const startedBy = (r) => (e) => e.startsRun === r.id
    || (e.type === "user" && !e.startsRun && e.ts >= r.startedAt && Date.parse(e.ts) - Date.parse(r.startedAt) < LEGACY_MS);
  async function sync({ force = false } = {}) {
    if (force || now() - lastRefresh >= REFRESH_MS) {
      lastRefresh = now();
      await remote.refresh().catch(() => {});
    }
    const ex = extras();
    const read = new Map();
    const chat = (sid) => {
      const f = chatFile(sid);
      if (!f) return null;
      if (!read.has(f)) read.set(f, fs.existsSync(f) ? { f, events: lines(f) } : null);
      return read.get(f);
    };
    for (const r of remote.runs()) {
      if (settled.has(r.id) || r.state === "running") continue;
      const x = ex.get(r.agentId);
      if (r.automationId || !x) { settled.add(r.id); continue; }
      if (!r.sessionId) continue;
      const home = [x.monoSession, ...(x.archive ?? [])].map(chat).find((c) => c?.events.some(startedBy(r)));
      if (!home || home.events.some((e) => e.runId === r.id)) { settled.add(r.id); continue; }
      const events = remote.events(r.id);
      if (!events.length) continue;
      let seq = home.events.at(-1)?.seq ?? 0;
      const ts = new Date(now()).toISOString();
      const added = events.map((e) => ({ seq: ++seq, ts, ...e, runId: r.id }));
      fs.appendFileSync(home.f, added.map((e) => JSON.stringify(e) + "\n").join(""));
      home.events.push(...added);
      settled.add(r.id);
    }
  }

  // Creates an empty chat for a Canopy and makes it the current one; the previous chat id goes to archive.
  function newChat(id, x) {
    const stamp = new Date(now()).toISOString();
    const chat = `chat-${id}-${stamp.replace(/[^0-9]/g, "")}`;
    fs.mkdirSync(sessionsDir, { recursive: true });
    fs.writeFileSync(path.join(sessionsDir, `${chat}.json`), JSON.stringify({ id: chat, title: `${api.detail(id).name} chat`, created: stamp }));
    fs.writeFileSync(path.join(sessionsDir, `${chat}.jsonl`), "");
    index.stamp = null;
    saveExtra(id, { monoSession: chat, archive: [...(x.archive ?? []), ...(x.monoSession ? [x.monoSession] : [])] });
    return chat;
  }

  // The chat so far as plain lines, newest kept within HISTORY_CHARS, so a follow-up carries the conversation.
  function history(events) {
    const out = [];
    let size = 0;
    for (const e of [...events].reverse()) {
      if (!(e.type === "user" || e.type === "assistant_text") || !e.text?.trim()) continue;
      const who = `${e.type === "user" ? "User" : "You"}: `;
      const body = e.text.trim();
      // A message longer than the room left keeps its end, the part nearest the new message.
      const room = HISTORY_CHARS - size - who.length - 3;
      if (room <= 0) break;
      const line = who + (body.length > room ? `...${body.slice(-room)}` : body);
      out.unshift(line);
      size += line.length;
      if (body.length > room) break;
    }
    return out.join("\n\n");
  }

  async function send(id, text, { from = null } = {}) {
    if (typeof text !== "string" || !text.trim()) throw fail(400, "text is required");
    const { x } = canopy(id);
    const f0 = chatFile(x.monoSession);
    const chatId = f0 && fs.existsSync(f0) ? x.monoSession : newChat(id, x);
    const f = chatFile(chatId);
    const prior = lines(f);
    const message = from ? `Task from ${from}: ${text.trim()}` : text.trim();
    const earlier = history(prior);
    const prompt = earlier ? `Earlier messages in this chat, oldest first:\n\n${earlier}\n\nNew message:\n${message}` : message;
    // The same start path as the remote-agents routes: login check, trust, write guard.
    const run = await remote.start(id, { prompt });
    // Read again after the start: another send or a sync may have added lines while it ran.
    const ev = { seq: (lines(f).at(-1)?.seq ?? 0) + 1, ts: new Date(now()).toISOString(), type: "user", text: text.trim(), startsRun: run.id, ...(from ? { from } : {}) };
    fs.appendFileSync(f, JSON.stringify(ev) + "\n");
    return { run, chatId };
  }

  const api = {
    list() {
      const running = new Set(remote.runs().filter((r) => r.state === "running").map((r) => r.agentId));
      const autos = automations?.list() ?? [];
      const extra = extras();
      return agents().map((a) => {
        const x = extra.get(a.id) ?? {};
        const due = autos.filter((u) => u.owner === a.id && u.enabled !== false && u.nextDue).map((u) => u.nextDue).sort()[0] ?? null;
        return {
          id: a.id, name: x.name ?? a.name, job: x.job ?? null, color: x.color ?? null,
          busy: running.has(a.id), nextRun: due, chatId: x.monoSession ?? null, cwd: a.cwd ?? "", projects: x.projects ?? [],
        };
      });
    },
    chat(id) {
      const { x } = canopy(id);
      const f = chatFile(x.monoSession);
      const events = f ? lines(f) : [];
      return { chatId: x.monoSession ?? null, events, runs: runCards(id, events) };
    },
    send,
    sync,
    detail(id) {
      const { a, x } = canopy(id);
      return { id, name: x.name ?? a.name, color: x.color ?? null, job: x.job ?? null, model: x.model ?? a.model ?? "", effort: x.effort ?? a.effort ?? "", chatId: x.monoSession ?? null, archived: x.archive ?? [], projects: x.projects ?? [], cwd: a.cwd ?? "" };
    },
    // The model and effort a start uses: canopies.json wins over cloud-agents.json.
    runSettings(id) {
      const a = agents().find((y) => y.id === id);
      const x = extras().get(id) ?? {};
      return { model: x.model || a?.model, effort: x.effort || a?.effort };
    },
    update(id, body) {
      canopy(id);
      const patch = {};
      for (const k of ["name", "model", "effort"]) {
        if (body?.[k] === undefined) continue;
        if (typeof body[k] !== "string" || !body[k].trim() || body[k].length > 80) throw fail(400, `${k} must be a short non-empty string`);
        patch[k] = body[k].trim();
      }
      if (body?.projects !== undefined) {
        if (!Array.isArray(body.projects) || body.projects.length > 50 || body.projects.some((p) => typeof p !== "string" || !p || p.length > 200)) throw fail(400, "projects must be a list of project ids");
        patch.projects = [...new Set(body.projects)];
      }
      if (body?.color !== undefined) {
        if (typeof body.color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(body.color)) throw fail(400, "color must be a #rrggbb value");
        patch.color = body.color;
      }
      if (Object.keys(patch).length === 0) throw fail(400, "nothing to update");
      saveExtra(id, patch);
      return api.detail(id);
    },
    // A fresh ongoing chat. The old one stays on disk and is listed under archived.
    reset(id) {
      const { x } = canopy(id);
      const chat = newChat(id, x);
      return { chatId: chat, archived: api.detail(id).archived };
    },
    async dispatch(from, { to, task } = {}) {
      const { a } = canopy(from);
      if (typeof to !== "string" || to === from) throw fail(400, "to must name another Canopy");
      canopy(to);
      return send(to, task, { from: a.name });
    },
    roots(id) {
      const { a } = canopy(id);
      try { return { text: fs.readFileSync(a.soul, "utf8") }; } catch { throw fail(404, "Roots could not be read."); }
    },
    writeRoots(id, text) {
      const { a } = canopy(id);
      if (typeof text !== "string") throw fail(400, "text is required");
      if (!a.soul) throw fail(404, "Roots could not be read.");
      if (fs.existsSync(a.soul)) fs.copyFileSync(a.soul, `${a.soul}.bak-${new Date(now()).toISOString().replace(/[:.]/g, "-")}`);
      fs.writeFileSync(a.soul, text);
      return { ok: true };
    },
    memory(id) {
      const { x } = canopy(id);
      return { files: (x.memory ?? []).map((p) => { try { return { path: p, text: fs.readFileSync(p, "utf8") }; } catch { return { path: p, text: null }; } }) };
    },
    // Edits one memory file the Canopy lists, after a .bak copy. Other paths are refused.
    writeMemory(id, file, text) {
      const { x } = canopy(id);
      if (typeof text !== "string" || !(x.memory ?? []).includes(file)) throw fail(400, "file is not one of this Canopy's memory files");
      if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak-${new Date(now()).toISOString().replace(/[:.]/g, "-")}`);
      fs.writeFileSync(file, text);
      return { ok: true };
    },
    handle(req, res, url, { json, readBody }) {
      const m = /^\/api\/canopies(?:\/([^/]+)(?:\/(chat|message|roots|memory|dispatch|reset))?)?$/.exec(url.pathname);
      if (!m) return false;
      const reply = (fn) => Promise.resolve().then(fn).then((v) => json(res, 200, v), (err) => json(res, err.status ?? 500, { error: err.message }));
      const [, id, what] = m;
      if (!id && req.method === "GET") reply(async () => { await sync(); return { canopies: api.list() }; });
      else if (id && !what && req.method === "GET") reply(() => api.detail(id));
      else if (id && !what && req.method === "PUT") readBody(req, res, (b) => reply(() => api.update(id, b)));
      else if (what === "reset" && req.method === "POST") reply(() => api.reset(id));
      else if (what === "chat" && req.method === "GET") reply(async () => { await sync(); return api.chat(id); });
      else if (what === "roots" && req.method === "GET") reply(() => api.roots(id));
      else if (what === "roots" && req.method === "PUT") readBody(req, res, (b) => reply(() => api.writeRoots(id, b?.text)));
      else if (what === "memory" && req.method === "PUT") readBody(req, res, (b) => reply(() => api.writeMemory(id, b?.path, b?.text)));
      else if (what === "memory" && req.method === "GET") reply(() => api.memory(id));
      else if (what === "message" && req.method === "POST") readBody(req, res, (b) => reply(() => send(id, b?.text)));
      else if (what === "dispatch" && req.method === "POST") readBody(req, res, (b) => reply(() => api.dispatch(id, b ?? {})));
      else return false;
      return true;
    },
  };
  return api;
}
