import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { createGzip, gzipSync, constants as zlibConstants } from "node:zlib";
import { emptyState, reduceAll, markStale, MAX_TRAIL } from "../shared/reduce.mjs";
import { createSessionManager } from "./sessions.mjs";
import { createAutomations } from "./automations.mjs";
import { createHandoff } from "./handoff.mjs";
import { createHeadless } from "./headless.mjs";
import { createMonocodeChats } from "./monocodeChats.mjs";
import { acceptWebSocket } from "./ws.mjs";
import { createLimits } from "./limits.mjs";
import { createCloudAgents } from "./cloudAgents.mjs";
import { createRemoteAgents } from "./remoteAgents.mjs";
import { createCanopies } from "./canopies.mjs";
import { createBreeze } from "./breeze.mjs";
import { upgradeTerminal } from "./terminal.mjs";
import { createTitler, runClaude } from "./titles.mjs";
import { createTopicClassifier } from "./topicClassifier.mjs";
import { knownProjects, createOverrides, detectProject } from "./topic.mjs";
import { runSessions } from "./autoBoards.mjs";
import { createEngines, hostsFrom } from "./engines.mjs";
import { findProblems } from "./healthChecks.mjs";
import { createShellUpdate } from "./shellUpdate.mjs";
import { createClaudeConfig } from "./claudeConfig.mjs";
import { searchEvents } from "./search.mjs";
import { createHistory } from "./history.mjs";
import { slimState } from "./slim.mjs";
import { createFileLister, rankFiles } from "./files.mjs";
import { MODELS, engineOf } from "./claudeAdapter.mjs";
import { createAgentUsage } from "./agentUsage.mjs";
import { createAuth, isLoopback } from "./auth.mjs";
import { createPhone, tailscaleName } from "./phone.mjs";
import { pairPage, unlockPage, phoneManifest } from "./phonePages.mjs";
import { pickFolder } from "./folderPicker.mjs";
import { createFsBrowse } from "./fsBrowse.mjs";
import { createVault, scaffoldPlan, writeAtomic, writeScaffold } from "./vault.mjs";
import { createProjects, importMonocode } from "./projects.mjs";
import { createThemes } from "./themes.mjs";
import { configPathFor, createSetup, detect, detectHooks, fillRemoteHomes, hooksRepair, localName } from "./setup.mjs";
import { createHarnessUpdates } from "./harnessUpdates.mjs";
import { deleteChat, sameHost } from "./chatDelete.mjs";
import { handleConnectors, sharedConnectors } from "./connectors/index.mjs";
import { platform, envVar } from "./platform.mjs";
import { dayFile, parseLine, readLines, readLinesSync, clipJson, clipStrings, unseen, endLine } from "./eventLog.mjs";
import { createExplorer } from "./explorer.mjs";
import { createForestLink } from "./forestLink.mjs";
const explorer = createExplorer();
import { normIp, crossSite, proxied, hostOf, fromBrowserElsewhere, cspFor } from "./httpGuard.mjs";

export { cspFor };

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(HERE, "..", "web", "dist");
const LESSONS = path.join(HERE, "..", "lessons.md");
const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".ico": "image/x-icon", ".woff2": "font/woff2", ".map": "application/json",
};

// Files a phone may load before Face ID: the pages' font, icon and stylesheet.
const PHONE_PUBLIC = new Set(["/fonts/ibm-plex-sans.woff2", "/phone-icon.png", "/app.css"]);

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "cross-origin-resource-policy": "same-origin",
};

/** Process-level safety net: log what would kill the server, and stop the chats cleanly on SIGINT/SIGTERM. */
export function installProcessHandlers(server, { proc = process, exit = (code) => process.exit(code), log = console.error } = {}) {
  proc.on("uncaughtException", (err) => log("uncaughtException:", err?.stack ?? err));
  proc.on("unhandledRejection", (err) => log("unhandledRejection:", err?.stack ?? err));
  let closing = false;
  for (const sig of ["SIGINT", "SIGTERM"]) {
    proc.on(sig, async () => {
      if (closing) return;
      closing = true;
      try { await server.sessions.shutdown(); } catch (err) { log("shutdown:", err?.message ?? err); }
      exit(0);
    });
  }
}

function parseLessons(text) {
  const lessons = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith("- ")) continue;
    const m = /^(\d{4}-\d{2}-\d{2}):\s*(.*)$/.exec(line.slice(2).trim());
    lessons.push(m ? { date: m[1], text: m[2] } : { date: "", text: line.slice(2).trim() });
  }
  return lessons;
}

// stage-bundle.mjs writes version.json next to the bundled server; a checkout has none and reports "dev".
const APP_VERSION = (() => { try { return JSON.parse(fs.readFileSync(new URL("./version.json", import.meta.url), "utf8")).version || "dev"; } catch { return "dev"; } })();

<<<<<<< HEAD
export function createServer({ dataDir, lessonsFile = LESSONS, allow, staleEveryMs = 60_000, staleAfterMs, distDir = DIST, sessionsDir = path.join(dataDir, "sessions"), claudeCommand, claudeEnv, titler, engines, claudeConfig, vault, loadModule = (specifier) => import(specifier), setup = createSetup({ file: configPathFor(dataDir) }), claudeSettings, agentUsage = createAgentUsage(), limits = createLimits(), cloudAgents = createCloudAgents(), spawnPty, shellUpdate = createShellUpdate(), projects = createProjects({ file: path.join(dataDir, "..", "projects.json"), setup }), themes = createThemes({ dir: path.join(dataDir, "..", "themes") }), isLocal = isLoopback, secretsDir, auth = createAuth(secretsDir), topicClassifier = { get: () => null, queue() {}, version: () => 0 }, breeze = createBreeze(), forestLink = createForestLink({ file: path.join(dataDir, "..", "forest.json") }) } = {}) {
=======
export function createServer({ dataDir, lessonsFile = LESSONS, allow, staleEveryMs = 60_000, staleAfterMs, distDir = DIST, sessionsDir = path.join(dataDir, "sessions"), claudeCommand, claudeEnv, titler, engines, claudeConfig, vault, loadModule = (specifier) => import(specifier), setup = createSetup({ file: configPathFor(dataDir) }), claudeSettings, agentUsage = createAgentUsage(), limits = createLimits(), cloudAgents = createCloudAgents(), spawnPty, shellUpdate = createShellUpdate(), projects = createProjects({ file: path.join(dataDir, "..", "projects.json"), setup }), themes = createThemes({ dir: path.join(dataDir, "..", "themes") }), isLocal = isLoopback, secretsDir, auth = createAuth(secretsDir), phone = createPhone({ dir: secretsDir ?? dataDir }), lookupTailscale = async () => "", topicClassifier = { get: () => null, queue() {}, version: () => 0 }, breeze = createBreeze() } = {}) {
>>>>>>> origin/main
  fs.mkdirSync(dataDir, { recursive: true });
  // loopback plus the ip of each configured machine, read live so setup edits apply.
  allow ??= (addr) => {
    const ip = normIp(addr);
    return ip === "127.0.0.1" || ip === "::1" || setup.get().machines.some((m) => m.ip && normIp(m.ip) === ip);
  };
  // DNS rebinding defense: answer only to names that mean this computer or a configured machine.
  let ownAddrs = { at: 0, set: new Set() };
  // Phone access through Tailscale Serve: tailscaled proxies from loopback and names the signed-in Tailscale user.
  let tsHost = "";
  // A failed lookup keeps the last good name. Until one is found, retry each minute only if a phone is paired (Tailscale may start after Canopy).
  const refreshTailscale = () => lookupTailscale().then((h) => { if (h) tsHost = h; return tsHost; }, () => tsHost);
  void refreshTailscale();
  const tsTimer = setInterval(() => { if (!tsHost && phone.list().length) void refreshTailscale(); }, 60_000);
  tsTimer.unref();
  const viaTailnet = (req) => !!tsHost && hostOf(req.headers.host) === tsHost && isLocal(req.socket.remoteAddress ?? "") && proxied(req);
  const tsLogin = (req) => String(req.headers["tailscale-user-login"] ?? "");
  const phoneToken = (req) => /(?:^|;\s*)canopy_phone=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie ?? "")?.[1];
  const phoneOf = (req) => (viaTailnet(req) ? phone.session(phoneToken(req), tsLogin(req)) : null);
  // The device at the keyboard: "local" on this PC, else a random id this server gives each other browser in an HttpOnly cookie.
  const deviceOf = (req, res) => {
    if (isLocal(req.socket.remoteAddress ?? "") && !proxied(req)) return "local";
    let id = /(?:^|;\s*)canopy_device=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie ?? "")?.[1];
    if (!id) { id = randomBytes(32).toString("base64url"); res.setHeader("set-cookie", `canopy_device=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=315360000`); }
    return createHash("sha256").update(id).digest("hex").slice(0, 24);
  };
  const knownHost = (req) => {
    const h = hostOf(req.headers.host);
    if (!h) return false;
    const me = localName().toLowerCase();
    // A Mac is reached as name.local; its full host name can carry a domain.
    if (tsHost && h === tsHost) return true;
    if (h === "localhost" || h.endsWith(".localhost") || h === "127.0.0.1" || h === "::1" || h === me || h === `${me}.local` || h === os.hostname().toLowerCase()) return true;
    if (setup.get().machines.some((m) => m.name.toLowerCase() === h || (m.ip && normIp(m.ip).toLowerCase() === h))) return true;
    if (Date.now() - ownAddrs.at > 30_000) {
      ownAddrs = { at: Date.now(), set: new Set(Object.values(os.networkInterfaces()).flat().map((a) => a.address.toLowerCase())) };
    }
    return ownAddrs.set.has(h);
  };
  const started = Date.now();
  let state = emptyState();
  // last event per host, and [host, ts] for the last 24 h, for /api/health
  const lastByHost = new Map();
  const recent = [];
  let notes = 0;
  const prune = () => {
    const cut = new Date(Date.now() - 86_400_000).toISOString();
    const i = recent.findIndex(([, ts]) => ts >= cut);
    recent.splice(0, i < 0 ? recent.length : i);
    return cut;
  };
  const note = (ev) => {
    lastByHost.set(ev.host, { ts: ev.ts, event: ev.event });
    recent.push([ev.host, ev.ts]);
    if (++notes % 1000 === 0) prune();
  };
  // Day files are UTC, so an evening restart in Boston starts a new file; replay yesterday's too.
  // The full event list is built for /api/events and /api/search, and dropped again after a quiet spell.
  let eventIndex = null;
  let indexing = null;
  let late = null;
  let indexTimer = null;
  const INDEX_IDLE_MS = 5 * 60_000;
  // /api/trail's uncut worker trails, per reduced session object.
  const fullTrails = new WeakMap();
  const deletedFile = path.join(dataDir, "deleted.json");
  let deletedKeys = [];
  try { deletedKeys = JSON.parse(fs.readFileSync(deletedFile, "utf8")); } catch {}
  const history = createHistory({ since: () => setup.get().historySince, deleted: Array.isArray(deletedKeys) ? deletedKeys : [] });
  let historyLoaded = false;
  // First event time of every saved chat, so a chat from before the cutoff stays hidden when a late event arrives.
  const loadHistorySync = () => {
    if (historyLoaded || history.cutoff() === null) return;
    historyLoaded = true;
    for (const f of fs.readdirSync(dataDir)) if (f.endsWith(".jsonl")) for (const e of readLinesSync(path.join(dataDir, f))) history.note(e);
  };
  const loadHistory = async () => {
    if (historyLoaded || history.cutoff() === null) return;
    historyLoaded = true;
    for (const f of await fs.promises.readdir(dataDir)) if (f.endsWith(".jsonl")) for (const e of await readLines(path.join(dataDir, f))) history.note(e);
  };
  loadHistorySync();
  const recentDayFiles = () => [dayFile(dataDir, new Date(Date.now() - 86_400_000)), dayFile(dataDir)];
  const replay = recentDayFiles().flatMap(readLinesSync);
  state = reduceAll(state, replay.filter(history.visibleEvent));
  replay.forEach(note);
  prune();
  titler?.scan(state);
  // Day files are UTC; /api/stats needs the last 24 h across both, whatever the local clock says.
  const DAY_MS = 86_400_000;
  const today = replay.filter((ev) => Date.parse(ev.ts) >= Date.now() - DAY_MS);
  const pruneToday = () => {
    const cut = new Date(Date.now() - DAY_MS).toISOString();
    const i = today.findIndex((ev) => ev.ts >= cut);
    today.splice(0, i < 0 ? today.length : i);
  };
  // Live hook events wait here and are folded into the state once per tick; a copy of the state per event is too costly.
  let pending = [];
  let flushScheduled = false;
  const settle = () => {
    if (pending.length) {
      const batch = pending;
      pending = [];
      state = reduceAll(state, batch);
      if (batch.some((ev) => ev.event === "UserPromptSubmit")) titler?.scan(state);
      forestLink.noteEvent(null, state.sessions);
    }
    return state;
  };
  const clients = new Set();
  const wsClients = new Set();
  const listFiles = createFileLister();
  const sessions = createSessionManager({ dir: sessionsDir, command: claudeCommand, env: claudeEnv, machines: () => setup.get().machines,
    connectorEnv: (device) => sharedConnectors({ extraDir: setup.get().connectorsDir }).env(device) });
  const remoteAgents = createRemoteAgents({ file: path.join(dataDir, "..", "cloud-agents.json"), overrides: (id) => canopies.runSettings(id) });
  const automations = createAutomations({ file: path.join(dataDir, "..", "automations.json"), sessions, remote: remoteAgents,
    connectors: { action: (...a) => sharedConnectors({ extraDir: setup.get().connectorsDir }).action(...a) } });
  const canopies = createCanopies({ file: path.join(dataDir, "..", "cloud-agents.json"), remote: remoteAgents, automations, sessionsDir });
  const handoff = createHandoff({ sessions, machines: () => setup.get().machines, projects });
  const localEngines = () => engines?.get().hosts[setup.view().localMachine]?.engines ?? {};
  const harnessUpdates = createHarnessUpdates({
    installed: async () => Object.fromEntries(Object.entries(localEngines()).map(([k, v]) => [k, v?.version])),
    claudePath: async () => localEngines().claude?.path || "claude",
    refresh: async () => engines?.refresh(),
  });
  let writeChain = Promise.resolve();
  // Day files whose last line was checked for a crash-torn record since this server started.
  const checkedTails = new Set();
  let stateMemo = null;
  let projMemo = null;
  let projCtx = null;
  let usageMod = null;
  let eventVersion = 0;
  let queryVersion = 0;
  const eventQueries = new Map();
  let metricsMemo = null;
  let metricsPending = null;

  const pack = (value) => ({ text: JSON.stringify(value), gzip: null });
  const headless = createHeadless({ typedIn: createMonocodeChats() });
  const overridesFile = path.join(dataDir, "..", "project-overrides.json");
  const ovStore = createOverrides({ file: overridesFile, writeAtomic });
  const overrides = ovStore.get;
  const setOverride = (body) => { ovStore.set(body ?? {}); stateMemo = null; };
  const stateBody = () => {
    settle();
    const runs = automations.runSessions();
    const own = sessions.list().filter((s) => !runs.has(s.id)).map((s) => s.claudeSessionId).filter(Boolean);
    const hidden = automations.hiddenSessions();
    // Sessions a Canopy started (its chat messages and season runs) belong on that Canopy, not in the chat lists.
    const runIds = remoteAgents.runs().map((r) => r.sessionId).filter(Boolean);
    // A season run sends its prompt, a blank line, then Canopy's own lines.
    const seasonHeads = automations.list().map((a) => a.prompt).filter(Boolean).map((p) => `${p}\n\n`);
    const ownKey = `${own.join(",")}|${hidden.claudeIds.join(",")}|${runIds.join(",")}|${seasonHeads.join("\u0000")}`;
    const projVersion = usageMod?.usageVersion?.() ?? 0;
    if (stateMemo?.state !== state || stateMemo.usage !== agentUsage.version || stateMemo.own !== ownKey || stateMemo.proj !== projVersion || stateMemo.ov !== ovStore.version() || stateMemo.tc !== topicClassifier.version?.()) {
      let next = agentUsage.apply(state);
      // Touched folders walk every transcript; read them again only when a usage scan or the names change. Detection is cached per chat.
      const names = setup.get().contentNames;
      if (projMemo?.version !== projVersion || projMemo.names !== names) projMemo = { version: projVersion, names, facts: usageMod?.sessionFacts?.(names) ?? {}, det: new Map() };
      const vaultView = vault?.view?.();
      const vaultRoot = vaultView?.ok ? vaultView.path : null;
      const known = knownProjects({ projects: projects.view().projects.map((p) => ({ name: p.name, folder: p.folder, host: p.host })), vaultRoot, names });
      const titles = titler?.titles() ?? {};
      const ctx = projCtx = { names, known, vaultRoot, overrides: overrides(), cached: (k, t, a) => topicClassifier.get(k, t, a) };
      const proj = {};
      // Projects are worked out once the usage module has loaded (it holds the touched folders).
      if (usageMod) for (const s of Object.values(next.sessions)) {
        if (!s.session_id) continue;
        const f = projMemo.facts[s.session_id];
        const title = titles[s.key] ?? "";
        const sig = `${title}|${(s.ask ?? "").slice(0, 300)}|${(s.iterations ?? 0) > 1}|${ovStore.version()}|${topicClassifier.version?.()}|${vaultRoot}`;
        let hit = projMemo.det.get(s.session_id);
        if (hit?.sig !== sig) projMemo.det.set(s.session_id, hit = { sig, r: detectProject({ key: s.key, cwd: f?.cwd ?? s.cwd, git_branch: s.git_branch, ask: s.ask, iterations: s.iterations, title, touch: f?.touch ?? {} }, ctx) });
        proj[s.session_id] = hit.r;
      }
      if (Object.keys(proj).length) {
        const toQueue = [];
        next = { ...next, sessions: Object.fromEntries(Object.entries(next.sessions).map(([k, s]) => {
          const r = proj[s.session_id];
          if (!r) return [k, s];
          if (typeof r === "string") return [k, { ...s, content_project: r }];
          if (!r.drop && !/^(moved|title mentions|model)/.test(r.why ?? "") && (r.name === "Unsorted" || r.why?.startsWith("ran in") || !r.root || (vaultRoot && r.root.replace(/\\/g, "/").toLowerCase() === vaultRoot.replace(/\\/g, "/").toLowerCase())) && !ctx.cached(s.key, titles[s.key] ?? "", s.ask ?? "")) toQueue.push({ key: s.key, title: titles[s.key] ?? "", ask: s.ask ?? "" });
          return [k, { ...s, content_project: r.name, content_root: r.root, project_why: r.why, topic_drop: r.drop, topic_feature: r.feature }];
        })) };
        if (toQueue.length) topicClassifier.queue(toQueue, known.map((x) => x.name));
      }
      // A season prompt started by hand, or a run older than the run record, is still that season's run.
      // `ask` is clipped to 300 characters, so a long season prompt matches on that clip.
      const isSeason = (ask) => !!ask && seasonHeads.some((h) => ask.startsWith(h) || (ask.length >= 300 && h.startsWith(ask)));
      const seasonRuns = Object.values(next.sessions).filter((s) => isSeason(s.ask)).map((s) => s.session_id);
      stateMemo = { state, usage: agentUsage.version, own: ownKey, proj: projVersion, ov: ovStore.version(), tc: topicClassifier.version?.(), next, body: pack(headless.apply(slimState(next), own, [...hidden.claudeIds, ...runIds, ...seasonRuns])), version: ++queryVersion };
    }
    return stateMemo;
  };
  // Subagent model and tokens come from their transcripts; any transcript change is pushed to open streams.
  let usageScan = null;
  // Kept loaded so chat rows get their content project; the usage module rescans at most every 60 s.
  const kickUsage = async () => {
    try {
      usageMod ??= await loadModule("./usage.mjs");
      await usageMod.getUsage({ hiddenFolders: setup.get().hiddenFolders, historySince: setup.get().historySince });
    } catch {}
  };
  const scanAgentUsage = () => {
    kickUsage();
    usageScan ??= agentUsage.refresh(settle())
      .then((changed) => { if (changed) for (const c of clients) send(c, "state", settle()); })
      .catch(() => {})
      .finally(() => { usageScan = null; });
    return usageScan;
  };
  const cachedJson = (req, res, body, etag, headers = {}) => {
    const common = { "content-type": "application/json", "cache-control": "private, no-cache", vary: "Accept-Encoding", etag, ...headers };
    if (req.headers["if-none-match"] === etag) { res.writeHead(304, common); return res.end(); }
    if (/\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) {
      body.gzip ??= gzipSync(body.text);
      res.writeHead(200, { ...common, "content-encoding": "gzip", "content-length": body.gzip.length });
      return res.end(body.gzip);
    }
    res.writeHead(200, common);
    res.end(body.text);
  };

  // The state is megabytes; encode its frame once per version, not once per open stream.
  const send = (res, type, data) => {
    if (type !== "state" || data !== state) return res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    const body = stateBody().body;
    return res.write(body.frame ??= Buffer.from(`event: state\ndata: ${body.text}\n\n`));
  };
  const json = (res, code, obj, headers) => {
    res.writeHead(code, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify(obj));
  };

  const shownTitles = () => Object.fromEntries(Object.entries(titler?.titles() ?? {}).filter(([k]) => history.visibleKey(k)));
  const shownSessions = () => { const hide = new Set(automations.hiddenSessions().ids); return sessions.list().filter((x) => history.visibleCreated(x.created) && !hide.has(x.id)); };
  const shownEvents = async () => (history.filters() ? (await allEvents()).filter(history.visibleEvent) : allEvents());
  // A deleted chat is kept as a tombstone in deleted.json: it leaves the state now, and replays and searches skip it.
  const forgetChat = (key) => {
    history.forget(key);
    writeAtomic(deletedFile, JSON.stringify(history.deleted()));
    if (state.sessions[key]) {
      const { [key]: _gone, ...rest } = state.sessions;
      state = { ...state, sessions: rest };
    }
    eventQueries.clear();
    eventVersion++;
    for (const c of clients) send(c, "state", state);
  };
  // Codex and Cursor chats hosted here have no hook events; their transcripts are searched under the chat's live key.
  // Each chat's searchable lines are read once and again only when the chat moves on; the cache drops after a quiet spell.
  let hostedIndex = new Map();
  let hostedTimer = null;
  const hostedSearch = () => {
    const events = [];
    const titles = {};
    const next = new Map();
    for (const s of shownSessions()) {
      if (engineOf(s.model) === "claude") continue;
      const key = `live:${s.id}`;
      titles[key] = s.title;
      let entry = hostedIndex.get(s.id);
      if (entry?.last !== s.last) {
        const rows = [];
        for (const e of sessions.transcript(s.id)) {
          if (e.type === "user") rows.push({ key, host: s.host, session_id: s.id, cwd: s.cwd, ts: e.ts, event: "UserPromptSubmit", prompt: e.text });
          else if (e.type === "assistant_text") rows.push({ key, host: s.host, session_id: s.id, cwd: s.cwd, ts: e.ts, event: "AssistantText", text: e.text });
        }
        entry = { last: s.last, rows };
      }
      next.set(s.id, entry);
      for (const r of entry.rows) events.push(r);
    }
    hostedIndex = next;
    hostedTimer ??= setTimeout(() => { hostedIndex = new Map(); }, INDEX_IDLE_MS).unref();
    hostedTimer.refresh();
    return { events, titles };
  };
  // A folder a chat or project on this machine uses, spelled as it was recorded. Chats on other machines name their own disks.
  const localFolder = (c) => {
    if (typeof c !== "string" || !c || c.includes("\0") || !path.isAbsolute(c)) return null;
    const here = setup.view().localMachine;
    const norm = (p) => path.resolve(p).toLowerCase();
    const mine = (h) => !h || sameHost(h, here);
    return [
      ...Object.values(settle().sessions).filter((s) => mine(s.host)).map((s) => s.cwd),
      ...sessions.list().filter((s) => mine(s.host)).map((s) => s.cwd),
      ...projects.view().projects.filter((p) => p.isLocal).map((p) => p.folder),
    ].find((f) => typeof f === "string" && f && norm(f) === norm(c)) ?? null;
  };

  function allEvents() {
    if (eventIndex) {
      indexTimer.refresh();
      return Promise.resolve(eventIndex);
    }
    return indexing ??= buildIndex().finally(() => { indexing = null; });
  }

  async function buildIndex() {
    await writeChain;
    late = [];
    const rows = [];
    for (const f of (await fs.promises.readdir(dataDir)).filter((n) => n.endsWith(".jsonl")).sort()) {
      for (const e of await readLines(path.join(dataDir, f))) rows.push(e);
    }
    rows.sort((a, b) => a.ts.localeCompare(b.ts));
    const extra = unseen(rows, late);
    late = null;
    for (const e of extra) rows.push(e);
    eventIndex = rows;
    indexTimer ??= setTimeout(() => { eventIndex = null; }, INDEX_IDLE_MS).unref();
    indexTimer.refresh();
    return rows;
  }

  // The cutoff moved: rebuild the live state from saved events without the hidden chats and push it to open streams.
  // Rebuilds run one at a time: two quick cutoff changes would otherwise share and clear the same held list.
  let rebuilding = null;
  let historyChain = Promise.resolve();
  const applyHistory = () => (historyChain = historyChain.then(rebuildHistory, rebuildHistory));
  async function rebuildHistory() {
    rebuilding = [];
    await loadHistory();
    await writeChain;
    const rebuilt = [];
    for (const f of recentDayFiles()) for (const e of await readLines(f)) rebuilt.push(e);
    const held = rebuilding;
    rebuilding = null;
    pending = [];
    state = reduceAll(emptyState(), [...rebuilt, ...unseen(rebuilt, held)].filter(history.visibleEvent));
    titler?.scan(state);
    stateMemo = null;
    metricsMemo = null;
    eventQueries.clear();
    eventVersion++;
    for (const c of clients) send(c, "state", state);
  }

  async function listEvents({ since, limit, host, sessionId, agentId, offset }) {
    let skipped = 0;
    const out = [];
    for (const event of await allEvents()) {
      if (!history.visibleEvent(event)) continue;
      if (host && event.host !== host || sessionId && event.session_id !== sessionId) continue;
      if (agentId !== null && (event.agent_id ?? "") !== agentId) continue;
      if (since && (event.ts < since || event.ts === since && (offset === null || skipped++ < offset))) continue;
      out.push(event);
      if (since && out.length === limit) break;
    }
    return since ? out : out.slice(-limit);
  }
  async function health() {
    const cut = prune();
    const counts = {};
    for (const [h] of recent) counts[h] = (counts[h] ?? 0) + 1;
    const { machines } = setup.get();
    const hooks = detectHooks(claudeSettings);
    const port = server.address()?.port ?? null;
    const body = {
      now: new Date().toISOString(),
      server: { uptime: Math.round((Date.now() - started) / 1000), port: server.address()?.port ?? null, dataDir, configPath: setup.file },
      hooks: { installed: hooks.installed, url: hooks.url },
      machines: machines.map(({ name, label, local }) => ({
        name, label, local, lastEvent: lastByHost.get(name)?.ts ?? null, lastEventName: lastByHost.get(name)?.event ?? null, events24h: counts[name] ?? 0,
      })),
      unknownHosts: [...lastByHost].filter(([h, l]) => l.ts >= cut && !machines.some((m) => m.name === h)).map(([name, l]) => ({ name, lastEvent: l.ts })),
    };
    let connectors = null;
    try { connectors = await Promise.race([sharedConnectors({ extraDir: setup.get().connectorsDir }).list(false), new Promise((r) => setTimeout(r, 4000))]); } catch {}
    let vaultCfg = null;
    try { vaultCfg = JSON.parse(fs.readFileSync(path.join(dataDir, "..", "vault.json"), "utf8")); } catch {}
    const hosts = engines?.get().hosts ?? {};
    const { problems, ok } = findProblems({
      port, hooks: { installed: hooks.installed, url: hooks.url }, settingsPath: hooks.settingsPath, machines: body.machines, unknownHosts: body.unknownHosts,
      engines: { local: engines && Object.keys(hosts).length ? localEngines() : null, hosts: Object.fromEntries(Object.entries(hosts).map(([n, h]) => [n, { ok: h.ok, error: h.error, ssh: machines.find((m) => m.name === n)?.ssh }])) },
      connectors: connectors?.map((c) => ({ id: c.id, name: c.name, auth: c.auth, status: c.status })) ?? null,
      vault: vaultCfg?.path ? { path: vaultCfg.path, ok: fs.existsSync(vaultCfg.path) } : null,
    });
    return { ...body, problems, ok };
  }

  function serveStatic(req, res, pathname) {
    if (!fs.existsSync(distDir)) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end("<!doctype html><title>Canopy</title><p>Canopy server is running. Build the web app to see the board.</p>");
    }
    let file;
    try { file = path.join(distDir, decodeURIComponent(pathname)); } catch { res.writeHead(400); return res.end(); }
    const rel = path.relative(distDir, file);
    if (rel.startsWith("..") || path.isAbsolute(rel)) { res.writeHead(403); return res.end(); }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(distDir, "index.html");
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end(); }
      const ext = path.extname(file);
      const hashed = /-[A-Z0-9]{8}\.js$/.test(file);
      const headers = { "content-type": MIME[ext] ?? "application/octet-stream", "cache-control": hashed ? "public, max-age=31536000, immutable" : "no-cache", vary: "Accept-Encoding" };
      if (ext === ".html") headers["content-security-policy"] = cspFor(buf.toString("utf8"));
      if (/^\.(js|css|html|svg|json)$/.test(ext) && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) {
        const stat = fs.statSync(file);
        let hit = gzipCache.get(file);
        if (!hit || hit.mtime !== stat.mtimeMs || hit.size !== buf.length) {
          hit = { mtime: stat.mtimeMs, size: buf.length, body: gzipSync(buf) };
          if (stat.size === buf.length) gzipCache.set(file, hit);
          for (const f of gzipCache.keys()) if (!fs.existsSync(f)) gzipCache.delete(f);
        }
        res.writeHead(200, { ...headers, "content-encoding": "gzip", "content-length": hit.body.length });
        return res.end(hit.body);
      }
      res.writeHead(200, headers);
      res.end(buf);
    });
  }
  const gzipCache = new Map();

  // The pages and calls a phone uses before it is signed in. Returns true when it answered.
  function phoneRoute(req, res, pathname, url) {
    const m = req.method;
    if (m === "GET" && PHONE_PUBLIC.has(pathname)) { serveStatic(req, res, pathname); return true; }
    if (pathname !== "/pair" && pathname !== "/unlock" && !pathname.startsWith("/phone/")) return false;
    if (fromBrowserElsewhere(req) || (m !== "GET" && crossSite(req))) { res.writeHead(403); res.end(); return true; }
    const ctx = { origin: `https://${tsHost}`, rpId: tsHost, login: tsLogin(req) };
    const page = (html) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": cspFor(html) }); res.end(html); };
    const answer = (fn) => { try { json(res, 200, fn(), { "cache-control": "no-store" }); } catch (err) { json(res, err.status ?? 500, { error: err.message }); } };
    const signIn = ({ token, remember }) => { res.setHeader("set-cookie", [`canopy_phone=${token}; HttpOnly; Secure; SameSite=Strict; Path=/`, `canopy_phone_ui=${remember ? "1" : "s"}; Secure; SameSite=Strict; Path=/`]); return { ok: true }; };
    if (m === "GET" && pathname === "/pair") page(pairPage(localName()));
    else if (m === "GET" && pathname === "/unlock") page(unlockPage(localName()));
    else if (m === "GET" && pathname === "/phone/manifest.webmanifest") { res.writeHead(200, { "content-type": "application/manifest+json" }); res.end(phoneManifest(localName())); }
    else if (m === "GET" && pathname === "/phone/status") answer(() => phone.status(url.searchParams.get("ticket") ?? ""));
    else if (m === "POST" && pathname === "/phone/claim") readBody(req, res, (b) => answer(() => phone.claim(String(b.code ?? ""), ctx.login)));
    else if (m === "POST" && pathname === "/phone/register") readBody(req, res, (b) => answer(() => signIn(phone.register(String(b.ticket ?? ""), b, ctx))));
    else if (m === "POST" && pathname === "/phone/challenge") answer(() => phone.challenge(ctx.login));
    else if (m === "POST" && pathname === "/phone/unlock") readBody(req, res, (b) => answer(() => signIn(phone.unlock(b, ctx))));
    else if (m === "POST" && pathname === "/phone/lock") answer(() => { phone.lock(phoneToken(req)); res.setHeader("set-cookie", "canopy_phone=; Secure; SameSite=Strict; Path=/; Max-Age=0"); return { ok: true }; });
    else { res.writeHead(404); res.end(); }
    return true;
  }

  // Settings > Phone access. Pairing starts only from a Canopy window on this PC, never over the network.
  function phoneAdmin(req, res, pathname) {
    const m = req.method;
    if (pathname !== "/api/phones" && !pathname.startsWith("/api/phone/") && !pathname.startsWith("/api/phones/")) return false;
    if (!isLocal(req.socket.remoteAddress ?? "") || proxied(req) || crossSite(req)) { json(res, 403, { error: "Phones are paired from Canopy on this PC." }); return true; }
    const answer = (fn) => Promise.resolve().then(fn).then((v) => json(res, 200, v, { "cache-control": "no-store" }), (err) => json(res, err.status ?? 500, { error: err.message }));
    if (m === "GET" && pathname === "/api/phones") answer(async () => ({ host: tsHost || await refreshTailscale(), phones: phone.list() }));
    else if (m === "POST" && pathname === "/api/phone/pair") answer(async () => {
      const host = tsHost || await refreshTailscale();
      if (!host) throw Object.assign(new Error("Tailscale is not running or not signed in on this PC."), { status: 409 });
      const p = phone.start();
      return { url: `https://${host}/pair#${p.code}`, expires: p.expires };
    });
    else if (m === "GET" && pathname === "/api/phone/pair") answer(() => phone.pending());
    else if (m === "DELETE" && pathname === "/api/phone/pair") answer(() => { phone.cancel(); return { ok: true }; });
    else if (m === "POST" && pathname === "/api/phone/pair/decide") readBody(req, res, (b) => answer(() => phone.decide(b.approve === true)));
    else if (m === "POST" && pathname === "/api/phones/signout") answer(() => { phone.signOutAll(); return { ok: true }; });
    else if (m === "GET" && pathname === "/api/phones/log") answer(() => ({ entries: phone.log() }));
    else if (m === "DELETE" && /^\/api\/phones\/[\w-]+$/.test(pathname)) answer(() => { phone.remove(pathname.slice(12)); return { ok: true }; });
    else json(res, 404, { error: "not found" });
    return true;
  }

  function readBody(req, res, cb) {
    const chunks = [];
    let size = 0;
    let over = false;
    req.on("data", (c) => {
      if (over) return;
      size += c.length;
      if (size > 1_000_000) { over = true; json(res, 413, { error: "body too large" }); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      if (over) return;
      let body = {};
      const text = Buffer.concat(chunks).toString("utf8");
      if (text.trim()) {
        try { body = JSON.parse(text); } catch { return json(res, 400, { error: "bad JSON" }); }
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) return json(res, 400, { error: "bad JSON" });
      cb(body);
    });
  }

  function configRoute(req, res, pathname) {
    if (!claudeConfig) return false;
    const reply = (p) => p.then((v) => json(res, 200, v), (err) => json(res, err.status ?? 500, { error: err.message }));
    const { method } = req;
    let m;
    if (pathname === "/api/config/plugins" && method === "GET") { reply(claudeConfig.plugins()); return true; }
    if ((m = /^\/api\/config\/plugins\/([^/]+)\/([^/]+)$/.exec(pathname)) && method === "POST") {
      try { reply(claudeConfig.pluginAction(decodeURIComponent(m[1]), m[2])); } catch { json(res, 400, { error: "bad id" }); }
      return true;
    }
    if (pathname === "/api/config/mcp" && method === "GET") { reply(Promise.resolve().then(() => claudeConfig.mcp())); return true; }
    if (pathname === "/api/config/mcp" && method === "POST") {
      readBody(req, res, (b) => reply(claudeConfig.mcpAdd(b.name, b.config)));
      return true;
    }
    if ((m = /^\/api\/config\/mcp\/([^/]+)$/.exec(pathname)) && method === "DELETE") {
      try { reply(claudeConfig.mcpRemove(decodeURIComponent(m[1]))); } catch { json(res, 400, { error: "bad name" }); }
      return true;
    }
    return false;
  }

  function sessionRoute(req, res, pathname) {
    const m = /^\/api\/sessions(?:\/([^/]+)(?:\/(send|permission|stop|archive|unarchive|transfer))?)?$/.exec(pathname);
    if (!m) return false;
    let id = m[1];
    if (id !== undefined) { try { id = decodeURIComponent(id); } catch { json(res, 400, { error: "bad id" }); return true; } }
    const action = m[2];
    const run = (code, fn) => {
      try { json(res, code, fn()); } catch (err) { json(res, err.status ?? 500, { error: err.message }); }
    };
    // Another device's connector keys load on demand; a chat it starts waits for them so the child gets them.
    const warm = (device) => (device && device !== "local" ? sharedConnectors({ extraDir: setup.get().connectorsDir }).ready(device).catch(() => {}) : Promise.resolve());
    const deviceOfChat = () => { try { return sessions.info(id).device; } catch { return null; } };
    const { method } = req;
    if (id === "handoff" && !action && method === "POST") {
      readBody(req, res, (b) => handoff(b).then((v) => json(res, 200, v), (err) => json(res, err.status ?? 500, { error: err.message, code: err.code })));
      return true;
    }
    if (id === undefined) {
      if (method === "POST") { const device = deviceOf(req, res); readBody(req, res, (b) => warm(device).then(() => run(201, () => sessions.create({ ...b, device })))); }
      else if (method === "GET") run(200, () => ({ sessions: shownSessions() }));
      else return false;
    } else if (!action) {
      if (method === "GET") run(200, () => sessions.get(id));
      else if (method === "DELETE") {
        try { sessions.remove(id); res.writeHead(204); res.end(); } catch (err) { json(res, err.status ?? 500, { error: err.message }); }
      } else if (method === "PATCH") readBody(req, res, (b) => run(200, () => sessions.update(id, b)));
      else return false;
    } else if (method !== "POST") return false;
    else if (action === "send") readBody(req, res, (b) => warm(deviceOfChat()).then(() => run(202, () => sessions.send(id, b.text, { steer: b.steer === true }))));
    else if (action === "transfer") readBody(req, res, (b) => warm(deviceOfChat()).then(() => run(201, () => sessions.transfer(id, b))));
    else if (action === "permission") readBody(req, res, (b) => run(200, () => { sessions.permission(id, b.requestId, !!b.allow, b.message); return { ok: true }; }));
    else run(200, () => (action === "stop" ? sessions.stop(id) : action === "unarchive" ? sessions.unarchive(id) : sessions.archive(id)));
    return true;
  }

  const server = http.createServer(async (req, res) => {
    try { await handleRequest(req, res); } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });

  const fsBrowse = createFsBrowse();

  async function handleRequest(req, res) {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    const remote = req.socket.remoteAddress ?? "";
    if (!allow(remote) || !knownHost(req)) { res.writeHead(403, { "content-type": "text/plain; charset=utf-8" }); return res.end("Forbidden"); }
    const url = new URL(req.url, "http://x");
    const { pathname } = url;
    if (viaTailnet(req)) {
      if (phoneRoute(req, res, pathname, url)) return;
      if (!phoneOf(req)) {
        if (req.method === "GET" && /text\/html/.test(req.headers.accept ?? "")) { res.writeHead(303, { location: `/unlock?next=${encodeURIComponent(pathname + url.search)}` }); return res.end(); }
        return json(res, 401, { error: "Unlock Canopy with Face ID." });
      }
    } else if (!isLocal(remote) || proxied(req)) {
      const hook = req.method === "POST" && pathname.startsWith("/hooks/");
      const tokenParam = url.searchParams.get("token");
      if (!hook && req.method === "GET" && tokenParam !== null && !req.headers.origin) {
        if (!auth.isAccess(tokenParam)) { res.writeHead(401); return res.end(); }
        url.searchParams.delete("token");
        res.writeHead(303, { location: url.pathname + url.search, "set-cookie": `canopy_access=${tokenParam}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000` });
        return res.end();
      }
      if (pathname === "/healthz" && req.method === "GET" && !auth.hasAccess(req)) {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end('{"ok":true}');
      }
      if (!(hook ? auth.hasHook(req) : auth.hasAccess(req))) {
        if (hook) { res.writeHead(401); return res.end(); }
        res.writeHead(401, { "content-type": "text/html; charset=utf-8" });
        return res.end("<!doctype html><title>Canopy</title><p>Canopy needs its access link. On the machine running Canopy, run: <code>node server/auth.mjs link</code>");
      }
    }
    // Another site may link to the app, but may not call the API, hooks or sockets from its pages.
    if (fromBrowserElsewhere(req) && (req.headers["sec-fetch-mode"] !== "navigate" || /^\/(api|hooks|ws)\//.test(pathname))) { res.writeHead(403); return res.end(); }
    if (req.method !== "GET" && req.method !== "HEAD" && crossSite(req)) { res.writeHead(403); return res.end(); }

    if (req.method === "POST" && pathname.startsWith("/hooks/")) {
      // Hooks come from curl on a configured machine; a browser always adds Origin or Sec-Fetch-Site.
      if (req.headers.origin || req.headers["sec-fetch-site"]) { res.writeHead(403); return res.end(); }
      let event;
      try { event = decodeURIComponent(pathname.slice(7)); } catch { res.writeHead(400); return res.end(); }
      const chunks = [];
      let size = 0;
      req.on("data", (c) => {
        if ((size += c.length) > 16_000_000) { res.writeHead(413); res.end(); req.destroy(); return; }
        chunks.push(c);
      });
      req.on("end", () => {
        const reply = (code) => { res.writeHead(code, { "content-length": "0" }); res.end(); };
        let body;
        try { body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch { return reply(200); }
        if (!body || typeof body !== "object") return reply(200);
        const ip = normIp(remote);
        const ev = {
          ...body,
          ts: new Date().toISOString(),
          host: req.headers["x-agent-host"] || setup.get().machines.find((m) => m.ip === ip)?.name || ip,
          event,
        };
        if (ev.tool_input !== undefined) ev.tool_input = clipJson(ev.tool_input, 4096);
        if (ev.tool_response !== undefined) ev.tool_response = clipJson(ev.tool_response, 2048);
        clipStrings(ev);
        const line = JSON.stringify(ev) + "\n";
        const file = dayFile(dataDir);
        const written = writeChain.then(async () => {
          if (!checkedTails.has(file)) { checkedTails.add(file); await endLine(file); }
          await fs.promises.appendFile(file, line);
        });
        writeChain = written.catch(() => {});
        // Only a saved event is shown and acknowledged; a restart replays the day files, so an unsaved one would vanish.
        written.then(() => accept(ev), (err) => {
          console.error(`canopy: could not save a hook event: ${err.message}`);
          reply(500);
        });
      });
      const accept = (ev) => {
        if (today.push(ev) % 1000 === 0) pruneToday();
        if (eventIndex) eventIndex.push(ev);
        else late?.push(ev);
        rebuilding?.push(ev);
        eventVersion++;
        eventQueries.clear();
        history.note(ev);
        note(ev);
        res.writeHead(200, { "content-length": "0" });
        res.end();
        if (!history.visibleEvent(ev)) return;
        pending.push(ev);
        if (!flushScheduled) { flushScheduled = true; setImmediate(() => { flushScheduled = false; settle(); }); }
        for (const c of clients) send(c, "event", ev);
      };
      return;
    }

    if (pathname.startsWith("/api/projects") && await projects.route(req, res, url)) return;
    if (pathname.startsWith("/api/themes") && await themes.route(req, res, url)) return;

    // Folder browser for the new-chat composer. Non-loopback callers already passed the access check above.
    if (pathname === "/api/fs/dirs" && req.method === "GET") {
      const r = fsBrowse.dirs(url.searchParams.get("path") ?? "");
      return json(res, r.status, r.body, { "cache-control": "no-store" });
    }

    // The system folder window opens on the PC that runs Canopy, so only a caller on that PC may open it.
    if (pathname === "/api/fs/pick" && req.method === "POST") {
      if (!isLocal(remote) || proxied(req)) return json(res, 403, { error: "The folder window opens on the PC that runs Canopy." });
      return readBody(req, res, (b) => pickFolder(b.start).then((r) => json(res, 200, r), (err) => json(res, err.status ?? 500, { error: err.message })));
    }

    if (phoneAdmin(req, res, pathname)) return;

    if (pathname === "/api/setup/scaffold" && req.method === "POST") {
      if (!isLocal(remote) || proxied(req) || crossSite(req)) return json(res, 403, { error: "The folder is set up on the PC that runs Canopy." });
      return readBody(req, res, (b) => { try {
        const plan = scaffoldPlan(b.choice ?? {});
        for (const d of ["", ...plan.dirs, path.posix.dirname(plan.vault.defaultBoard)]) fs.mkdirSync(path.join(plan.vault.path, d), { recursive: true });
        json(res, 200, { wrote: writeScaffold(plan), vault: plan.vault });
      } catch (err) { json(res, err.status ?? 500, { error: err.message }); } });
    }

    // An installed theme file's pack: /theme/<id>/theme.css and its images, served from the themes folder.
    if (themes.servePack(req, res, pathname)) return;

    if (pathname.startsWith("/api/connectors")) {
      if (req.method !== "GET" && crossSite(req)) { res.writeHead(403); return res.end(); }
      if (handleConnectors(req, res, url, { json, readBody, device: deviceOf(req, res) }, { extraDir: setup.get().connectorsDir })) return;
    }

    if (pathname.startsWith("/api/remote-agents")) {
      if (req.method !== "GET" && crossSite(req)) { res.writeHead(403); return res.end(); }
      if (remoteAgents.handle(req, res, url, { json, readBody })) return;
    }

    if (pathname.startsWith("/api/canopies")) {
      if (req.method !== "GET" && crossSite(req)) { res.writeHead(403); return res.end(); }
      if (canopies.handle(req, res, url, { json, readBody })) return;
    }

    if (pathname.startsWith("/api/forest")) {
      if (req.method !== "GET" && crossSite(req)) { res.writeHead(403); return res.end(); }
      if (await forestLink.handle(req, res, url, { json, readBody })) return;
    }

    if (pathname.startsWith("/api/breeze")) {
      if (req.method !== "GET" && crossSite(req)) { res.writeHead(403); return res.end(); }
      if (breeze.handle(req, res, url, { json, readBody, device: deviceOf(req, res), sessions })) return;
    }

    if (pathname.startsWith("/api/automation")) {
      if (req.method !== "GET" && crossSite(req)) { res.writeHead(403); return res.end(); }
      if (automations.handle(req, res, url, { json, readBody, device: deviceOf(req, res) })) return;
    }

    // Canopy's own config; /api/config/ belongs to the Claude config routes
    if (pathname === "/api/setup/hooks/repair" && req.method === "POST") {
      if (crossSite(req)) { res.writeHead(403); return res.end(); }
      const r = await hooksRepair({ port: server.address()?.port ?? 8790 });
      return json(res, r.ok ? 200 : 500, r);
    }
    if (pathname === "/api/setup/machines" && req.method === "POST") {
      if (crossSite(req)) { res.writeHead(403); return res.end(); }
      return readBody(req, res, (b) => { try { json(res, 200, setup.addMachine(b.name, b.label)); } catch (err) { json(res, err.status ?? 500, { error: err.message }); } });
    }
    if (pathname === "/api/setup" && req.method === "PUT") {
      if (crossSite(req)) { res.writeHead(403); return res.end(); }
      return readBody(req, res, (b) => { try {
        const before = setup.get().historySince;
        const view = setup.put(b);
        if (view.historySince !== (before ?? null)) applyHistory().catch((e) => console.error("history rebuild failed", e));
        json(res, 200, view);
      } catch (err) { json(res, err.status ?? 500, { error: err.message }); } });
    }

    if (pathname.startsWith("/api/config/")) {
      if (req.method !== "GET" && crossSite(req)) { res.writeHead(403); return res.end(); }
      if (configRoute(req, res, pathname)) return;
    }

    if (pathname === "/api/engines/refresh" && req.method === "POST") {
      if (crossSite(req) || !engines) { res.writeHead(crossSite(req) ? 403 : 404); return res.end(); }
      return json(res, 200, await engines.refresh());
    }

    if (pathname === "/api/harness-updates" && req.method === "GET") return json(res, 200, await harnessUpdates.list());
    const hu = /^\/api\/harness-updates\/([\w-]+)$/.exec(pathname);
    if (hu && req.method === "POST") {
      if (crossSite(req)) { res.writeHead(403); return res.end(); }
      try { return json(res, 200, await harnessUpdates.update(hu[1])); } catch (err) { return json(res, err.status ?? 500, { error: err.message }); }
    }

    if (pathname === "/api/chats/project" && req.method === "POST") return crossSite(req) ? (res.writeHead(403), res.end()) : readBody(req, res, (b) => { try { setOverride(b); json(res, 200, { ok: true }); } catch (err) { json(res, err.status ?? 500, { error: err.message }); } });
    if (pathname === "/api/chats/delete" && req.method === "POST") return crossSite(req) ? (res.writeHead(403), res.end()) : readBody(req, res, (b) => {
      try {
        if (typeof b.key === "string" && history.isDeleted(b.key)) return json(res, 200, { ok: true, removed: [], key: b.key });
        const r = deleteChat({ key: b.key, state: settle(), sessions, localName: localName() });
        if (r.key) forgetChat(r.key);
        json(res, 200, r);
      } catch (err) { json(res, err.status ?? 500, { error: err.message }); }
    });
    if (pathname.startsWith("/api/sessions")) {
      if (crossSite(req)) { res.writeHead(403); return res.end(); }
      if (sessionRoute(req, res, pathname)) return;
    }

    if (vault && /^\/api\/(vault|boards)(\/|$)/.test(pathname) && await vault.route(req, res, url)) return;
    if (pathname === "/api/explorer" && (req.method === "GET" || req.method === "POST")) {
      if (req.method !== "GET" && crossSite(req)) { res.writeHead(403); return res.end(); }
      const run = (cwd, fn) => { const folder = localFolder(cwd); if (!folder) return json(res, 404, { error: "unknown folder" }); try { json(res, 200, fn(folder)); } catch (err) { json(res, err.status ?? 500, { error: err.message }); } };
      if (req.method === "POST") return readBody(req, res, (b) => run(b.cwd, (f) => explorer.create(f, b.path, !!b.dir)));
      return run(url.searchParams.get("cwd"), (f) => explorer.list(f, url.searchParams.get("path") ?? ""));
    }
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end(); }

    if (pathname === "/api/models") return json(res, 200, MODELS);
    if (pathname === "/api/setup") return json(res, 200, setup.view());
    if (pathname === "/api/setup/detect") return json(res, 200, detect({ engines, local: setup.view().localMachine, claudeSettings }));
    if (pathname === "/api/health") return json(res, 200, await health());
    if (pathname === "/api/state") {
      const memo = stateBody();
      return cachedJson(req, res, memo.body, `"state-${memo.version}"`);
    }
    if (pathname === "/api/engines") return json(res, 200, engines ? { ...engines.get(), refreshing: engines.busy() } : { updated: null, hosts: {} });
    if (pathname === "/api/titles") return json(res, 200, shownTitles());
    if (pathname === "/api/cloud-agents" && req.method === "GET") return json(res, 200, await cloudAgents.list());
    if (pathname === "/api/limits" && req.method === "GET") {
      const refresh = url.searchParams.get("refresh") === "1";
      if (refresh && crossSite(req)) { res.writeHead(403); return res.end(); }
      return json(res, 200, await limits.get({ refresh, account: url.searchParams.get("account") || null }));
    }

    if (pathname === "/api/metrics" || pathname === "/api/pulls" || pathname === "/api/usage" || pathname === "/api/usage/facts" || pathname === "/api/repos" || pathname === "/api/repos/day") {
      try {
        // night-dash: usage and repo block graphs
        if (pathname === "/api/repos/day") return json(res, 200, await (await loadModule("./repos.mjs")).getRepoDay({ path: url.searchParams.get("path"), day: url.searchParams.get("day") }));
        if (pathname === "/api/usage/facts") {
          const [from, to] = ["from", "to"].map((k) => url.searchParams.get(k));
          for (const d of [from, to]) if (d !== null && !(/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)))) return json(res, 400, { error: "from and to must be YYYY-MM-DD" });
          const titles = Object.fromEntries(Object.entries(titler?.titles() ?? {}).map(([k, v]) => [k.slice(k.indexOf(":") + 1), v]));
          const { contentNames, hiddenFolders, historySince } = setup.get();
          const facts = await (await loadModule("./usage.mjs")).getFacts({ from: from ?? undefined, to: to ?? undefined, hiddenFolders, historySince, names: contentNames, titles, host: localName() });
          const body = pack(facts);
          return cachedJson(req, res, body, `W/"facts-${createHash("sha1").update(JSON.stringify({ ...facts, generatedAt: 0 })).digest("base64url").slice(0, 16)}"`);
        }
        if (pathname === "/api/usage" || pathname === "/api/repos") {
          const usage = await (await loadModule("./usage.mjs")).getUsage({ hiddenFolders: setup.get().hiddenFolders, historySince: setup.get().historySince });
          if (pathname === "/api/usage") {
            const body = pack(usage);
            // Weak validator: only generatedAt can differ between two answers with the same tag.
            return cachedJson(req, res, body, `W/"usage-${createHash("sha1").update(JSON.stringify({ ...usage, generatedAt: 0 })).digest("base64url").slice(0, 16)}"`);
          }
          const folders = [...new Set(usage.days.flatMap((d) => Object.keys(d.byFolder)))];
          return json(res, 200, await (await loadModule("./repos.mjs")).getRepos({ folders }));
        }
        if (pathname === "/api/metrics") {
          if (!metricsMemo || Date.now() - metricsMemo.at >= 10_000) {
            metricsPending ??= (async () => {
              const { computeMetrics } = await loadModule("./metrics.mjs");
              metricsMemo = { at: Date.now(), body: pack(computeMetrics(settle(), shownSessions(), Date.now(), { machines: setup.get().machines, correctionsQueue: setup.get().correctionsQueue })), version: ++queryVersion };
            })().finally(() => { metricsPending = null; });
            await metricsPending;
          }
          return cachedJson(req, res, metricsMemo.body, `"metrics-${metricsMemo.version}"`);
        }
        const { getPulls, originRepo } = await loadModule("./pulls.mjs");
        // A chat's folder on this machine names its repo, so only that repo is searched.
        const folder = localFolder(url.searchParams.get("cwd") ?? "");
        const repo = folder ? await originRepo(folder) : null;
        return json(res, 200, await getPulls({ branch: url.searchParams.get("branch") ?? undefined, ...(repo && { repo }) }));
      } catch (err) {
        return json(res, err.code === "ERR_MODULE_NOT_FOUND" ? 503 : 500, { error: err.code === "ERR_MODULE_NOT_FOUND" ? "dashboard module unavailable" : err.message });
      }
    }
    if (req.method === "GET" && pathname.startsWith("/api/shell-update/")) return shellUpdate.handle(req, res, pathname);
    if (pathname === "/healthz") {
      return json(res, 200, { ok: true, version: APP_VERSION, sessions: Object.keys(settle().sessions).length, uptime: Math.round((Date.now() - started) / 1000) });
    }
    if (pathname === "/api/events") {
      const limit = Math.min(2000, Math.max(1, parseInt(url.searchParams.get("limit") ?? "500", 10) || 500));
      const query = {
        limit, since: url.searchParams.get("since"), host: url.searchParams.get("host"), sessionId: url.searchParams.get("session_id"), agentId: url.searchParams.get("agent_id"),
        offset: url.searchParams.has("offset") ? Math.max(0, parseInt(url.searchParams.get("offset"), 10) || 0) : null,
      };
      const key = JSON.stringify(query);
      // The cache holds the pending answer, so identical queries made together share one computation.
      let pendingMemo = eventQueries.get(key);
      if (!pendingMemo) {
        const seenVersion = eventVersion;
        pendingMemo = listEvents(query).then((rows) => {
          const last = rows.at(-1)?.ts;
          const offset = rows.filter(row => row.ts === last).length + (last === query.since ? query.offset ?? 0 : 0);
          return { body: pack(rows), offset, version: `${seenVersion}-${++queryVersion}` };
        });
        if (eventQueries.size >= 64) eventQueries.delete(eventQueries.keys().next().value);
        eventQueries.set(key, pendingMemo);
        pendingMemo.catch(() => { if (eventQueries.get(key) === pendingMemo) eventQueries.delete(key); });
      }
      const memo = await pendingMemo;
      return cachedJson(req, res, memo.body, `"events-${memo.version}"`, { "x-events-offset": String(memo.offset) });
    }
    if (pathname === "/api/trail") {
      // state carries only the last entries of each worker's trail; this serves the whole of it.
      const ses = settle().sessions[url.searchParams.get("key") ?? ""];
      if (!ses) return json(res, 404, { error: "unknown session" });
      const id = url.searchParams.get("agent_id");
      if (id !== null && !Object.hasOwn(ses.subagents, id)) return json(res, 404, { error: "unknown agent" });
      const ids = id === null ? Object.keys(ses.subagents) : [id];
      // The reducer keeps 200 entries per worker; a worker at that cap gets its trail folded again from the log, uncut.
      // The reducer copies a session when an event touches it, so one with no new events keeps its folded trail.
      let full = null;
      if (ids.some((i) => ses.subagents[i].trail.length >= MAX_TRAIL)) {
        full = fullTrails.get(ses);
        if (!full) {
          const mine = (await allEvents()).filter((e) => e.session_id === ses.session_id && (e.host || "unknown") === ses.host && history.visibleEvent(e));
          full = reduceAll(emptyState(), mine, { maxTrail: Infinity }).sessions[ses.key];
          fullTrails.set(ses, full);
        }
      }
      return json(res, 200, { trails: Object.fromEntries(ids.map((i) => [i, full?.subagents[i]?.trail ?? ses.subagents[i].trail])) });
    }
    if (pathname === "/api/version") {
      const mtime = (f) => { try { return fs.statSync(path.join(distDir, f)).mtimeMs; } catch { return 0; } };
      const version = Math.max(mtime("app.js"), mtime("app.css"), mtime("live.js"));
      return json(res, 200, { version, builtAt: version ? new Date(version).toISOString() : null }, { "cache-control": "no-store" });
    }
    if (pathname === "/api/files") {
      // Only folders a chat or project on this machine uses, so the endpoint never lists an arbitrary directory.
      const cwd = url.searchParams.get("cwd") ?? "";
      if (cwd.includes("\0") || (cwd && !path.isAbsolute(cwd))) return json(res, 400, { error: "bad cwd" });
      const folder = localFolder(cwd);
      if (!folder) return json(res, 404, { error: "unknown folder" });
      try { return json(res, 200, { files: rankFiles(await listFiles(folder), url.searchParams.get("q") ?? "", 20) }); }
      catch (err) { return json(res, 500, { error: err.message }); }
    }
    if (pathname === "/api/search") {
      try {
        const { events, titles } = hostedSearch();
        return json(res, 200, searchEvents([...await shownEvents(), ...events], url.searchParams.get("q") ?? "", { limit: Math.min(100, parseInt(url.searchParams.get("limit") ?? "40", 10) || 40), titles: { ...shownTitles(), ...titles } }));
      } catch (err) { return json(res, 500, { error: err.message }); }
    }
    if (pathname === "/api/lessons") {
      let text = "";
      try { text = fs.readFileSync(lessonsFile, "utf8"); } catch {}
      return json(res, 200, { lessons: parseLessons(text) });
    }
    if (pathname === "/api/stats") {
      const n = Math.min(1440, Math.max(1, parseInt(url.searchParams.get("minutes") ?? "60", 10) || 60));
      const to = Math.floor(Date.now() / 60000) * 60000;
      const from = to - (n - 1) * 60000;
      const minutes = Array.from({ length: n }, (_, i) => ({ t: from + i * 60000, byHost: {}, byEvent: {} }));
      pruneToday();
      for (const ev of today) {
        const i = Math.floor((Date.parse(ev.ts) - from) / 60000);
        if (i < 0 || i >= n) continue;
        const b = minutes[i];
        b.byHost[ev.host] = (b.byHost[ev.host] ?? 0) + 1;
        b.byEvent[ev.event] = (b.byEvent[ev.event] ?? 0) + 1;
      }
      return json(res, 200, { from, to: to + 60000, minutes });
    }
    if (pathname === "/api/stream") {
      const compress = /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive", vary: "Accept-Encoding", ...(compress ? { "content-encoding": "gzip" } : {}) });
      const stream = compress ? createGzip({ flush: zlibConstants.Z_SYNC_FLUSH }) : res;
      if (compress) stream.pipe(res);
      send(stream, "state", settle());
      clients.add(stream);
      req.on("close", () => { clients.delete(stream); if (compress) stream.destroy(); });
      return;
    }
    if (/^\/(api|hooks|ws)\//.test(pathname)) return json(res, 404, { error: "not found" });
    serveStatic(req, res, pathname);
  }

  // shared markStale uses a fixed 30 min threshold; shift "now" to emulate a custom one
  const staleShiftMs = staleAfterMs === undefined ? 0 : 30 * 60 * 1000 - staleAfterMs;
  const staleTimer = setInterval(() => {
    const next = markStale(settle(), new Date(Date.now() + staleShiftMs).toISOString());
    if (next === state) return;
    state = next;
    for (const c of clients) send(c, "state", state);
  }, staleEveryMs);
  const pingTimer = setInterval(() => {
    for (const c of clients) send(c, "ping", {});
  }, 15_000);
  const usageTimer = setInterval(scanAgentUsage, 10_000);
  // Auto boards: a card per chat on its project's board, kept in step with chat status every 10 s.
  // A project board's folder: the sidebar project with that name, else the folder of its latest chat on this machine.
  const projectFolder = (name) => {
    const n = (t) => String(t ?? "").toLowerCase().replace(/[\s_-]+/g, "");
    const p = projects.view().projects.find((x) => x.isLocal && n(x.name) === n(name));
    if (p) return p.folder;
    const here = setup.view().localMachine;
    const chats = Object.values(stateBody().next.sessions).filter((s) => n(s.content_project) === n(name) && (!s.host || sameHost(s.host, here))).sort((a, b) => String(b.last_seen).localeCompare(String(a.last_seen)));
    return chats.flatMap((s) => [s.content_root, s.cwd]).find((f) => typeof f === "string" && path.isAbsolute(f) && fs.existsSync(f)) ?? null;
  };
  const pull = {
    sessions: () => sessions.list(),
    start(project, { prompt, title }) {
      const cwd = projectFolder(project);
      if (!cwd) throw new Error(`no folder on this machine for ${project}`);
      return sessions.create({ cwd, prompt, title }).id;
    },
  };
  vault?.setAutoSource?.(() => ({ state: stateBody().next, titles: titler?.titles() ?? {}, visible: history.visibleKey, origin: `http://localhost:${server.address()?.port ?? 8790}`, pull,
    runs: runSessions(automations.allRuns(200), automations.list(), (id) => sessions.list().find((x) => x.id === id), (a) => projCtx && detectProject({ key: a.id, cwd: a.cwd, ask: a.prompt, title: a.name, iterations: 2, touch: {} }, projCtx).name) }));
  const autoTimer = setInterval(() => { try { vault?.autoSync?.(); } catch (e) { console.error("auto boards:", e.message); } }, 10_000);
  autoTimer.unref();
  scanAgentUsage();
  staleTimer.unref();
  pingTimer.unref();
  usageTimer.unref();

  const phoneSockets = new Map(); // phone session token -> open upgraded sockets
  phone.onEnd((token) => { for (const s of phoneSockets.get(token) ?? []) s.destroy(); phoneSockets.delete(token); });
  const socketTimer = setInterval(() => { phone.sweep(); for (const token of phoneSockets.keys()) phone.touch(token); }, 60_000);
  socketTimer.unref();
  server.on("close", () => { clearInterval(tsTimer); clearInterval(socketTimer); });
  server.on("upgrade", (req, socket) => {
    const deny = (line) => { socket.write(`HTTP/1.1 ${line}\r\n\r\n`); socket.destroy(); };
    if (!knownHost(req) || fromBrowserElsewhere(req)) return deny("403 Forbidden");
    const tailnet = viaTailnet(req);
    if (tailnet ? !phoneOf(req) : (!isLocal(req.socket.remoteAddress ?? "") || proxied(req)) && !auth.hasAccess(req)) return deny("401 Unauthorized");
    if (tailnet) {
      const token = phoneToken(req);
      if (!phoneSockets.has(token)) phoneSockets.set(token, new Set());
      phoneSockets.get(token).add(socket);
      socket.once("close", () => { phoneSockets.get(token)?.delete(socket); if (!phoneSockets.get(token)?.size) phoneSockets.delete(token); });
    }
    if (!allow(req.socket.remoteAddress ?? "")) return deny("403 Forbidden");
    if (new URL(req.url, "http://x").pathname === "/ws/terminal") return upgradeTerminal(req, socket, { crossSite, terminals: server.terminals, spawnPty, isLocal, authed: tailnet || auth.hasAccess(req) });
    if (crossSite(req)) return deny("403 Forbidden");
    const m = /^\/ws\/sessions\/([^/]+)$/.exec(new URL(req.url, "http://x").pathname);
    let id = null;
    try { id = m && decodeURIComponent(m[1]); } catch {}
    if (!id || !sessions.has(id)) return deny("404 Not Found");
    const ws = acceptWebSocket(req, socket);
    if (!ws) return;
    wsClients.add(ws);
    const { session, transcript } = sessions.get(id, 2000);
    ws.send(JSON.stringify({ type: "replay", busy: session.busy, events: transcript }));
    const unsubscribe = sessions.subscribe(id, (event) => ws.send(JSON.stringify({ type: "event", event })));
    ws.on("close", () => { unsubscribe(); wsClients.delete(ws); });
  });

  forestLink.connect();
  server.on("close", () => {
    forestLink.close();
    clearInterval(staleTimer);
    clearInterval(pingTimer);
    clearInterval(usageTimer);
    clearInterval(autoTimer);
    clearTimeout(indexTimer);
    clearTimeout(hostedTimer);
    Promise.resolve(automations.stop()).catch(() => {}).finally(() => sessions.shutdown());
  });
  server.sessions = sessions;
  server.automations = automations;
  server.terminals = new Set();
  server.closeClients = () => {
    for (const c of clients) c.end();
    clients.clear();
    for (const w of wsClients) w.close();
    for (const t of [...server.terminals]) t.kill();
  };
  server.flush = () => writeChain;
  server.scanAgentUsage = scanAgentUsage;
  return server;
}

export function main() {
  const port = Number(process.env.PORT ?? 8790);
  const dataDir = envVar("DATA") ?? platform.dataPath("events");
  const sessionsDir = envVar("SESSIONS") ?? platform.dataPath("sessions");
  const titler = createTitler({ file: path.join(dataDir, "..", "titles.json") });
  const setup = createSetup({ file: configPathFor(dataDir) });
  const probe = createEngines({ file: path.join(dataDir, "..", "engines.json"), hosts: () => hostsFrom(setup.get()) });
  // Each probe of the machines also saves the home folder of a Mac or Linux machine that has none yet.
  const engines = { ...probe, refresh: () => { void fillRemoteHomes(setup).catch(() => {}); return probe.refresh(); } };
  setInterval(() => void engines.refresh(), 30 * 60_000).unref();
  // Hook commands read the hook-header file, so it must exist before any hook runs.
  const auth = createAuth();
  auth.accessToken();
  const projects = createProjects({ file: path.join(dataDir, "..", "projects.json"), setup, importer: importMonocode });
  const themes = createThemes({ dir: path.join(dataDir, "..", "themes"), run: (p) => runClaude(p, { timeoutMs: 60_000 }) });
  const phone = createPhone({ dir: envVar("SECRETS_DIR") ?? platform.dataRoot });
  const lookupTailscale = () => tailscaleName((cb) => execFile(platform.tailscale, ["status", "--json"], { timeout: 5000, windowsHide: true }, cb));
  const server = createServer({ dataDir, sessionsDir, setup, projects, themes, titler, engines, auth, phone, lookupTailscale, topicClassifier: createTopicClassifier({ file: path.join(dataDir, "..", "topic-cache.json") }), claudeConfig: createClaudeConfig(), vault: createVault({ configFile: path.join(dataDir, "..", "vault.json") }) });
  // The first probe starts once startup has finished; during the event replay its timeout fired before its output was read.
  installProcessHandlers(server);
  server.listen(port, process.env.HOST || "0.0.0.0", () => {
    console.log(`canopy listening on ${port}, data ${dataDir}`);
    void engines.refresh();
    void server.automations.start();
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
