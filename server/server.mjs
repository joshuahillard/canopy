import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { createGzip, constants as zlibConstants } from "node:zlib";
import { emptyState, reduceAll, markStale, badId, MAX_TRAIL } from "../shared/reduce.mjs";
import { createSessionManager } from "./sessions.mjs";
import { createAutomations } from "./automations.mjs";
import { createNotify } from "./notify.mjs";
import { createHandoff } from "./handoff.mjs";
import { createHeadless } from "./headless.mjs";
import { accounts as sharedAccounts } from "./accounts.mjs";
import { createMonocodeChats } from "./monocodeChats.mjs";
import { acceptWebSocket } from "./ws.mjs";
import { createLimits } from "./limits.mjs";
import { createCloudAgents } from "./cloudAgents.mjs";
import { createCloudFleet } from "./cloudFleet.mjs";
import { createCloudHealer } from "./cloudHeal.mjs";
import { createRemoteAgents } from "./remoteAgents.mjs";
import { createCanopies } from "./canopies.mjs";
import { createBreeze } from "./breeze.mjs";
import { createInfraRoutes } from "./infraRoutes.mjs";
import { createWorkGraph } from "./workGraphRoutes.mjs";
import { upgradeTerminal } from "./terminal.mjs";
import { createTitler, runClaude } from "./titles.mjs";
import { createTopicClassifier } from "./topicClassifier.mjs";
import { knownProjects, createOverrides, detectProject } from "./topic.mjs";
import { runSessions } from "./autoBoards.mjs";
import { claudeInstalls, createEngines, hostsFrom } from "./engines.mjs";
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
import { pickFolder } from "./folderPicker.mjs";
import { openPath } from "./openPath.mjs";
import { spawn as spawnProcess } from "node:child_process";
import { createFsBrowse } from "./fsBrowse.mjs";
import { createVault, scaffoldPlan, writeScaffold } from "./vault.mjs";
import { writeAtomic, readJson } from "./jsonFile.mjs";
import { createProjects, importMonocode } from "./projects.mjs";
import { createThemes } from "./themes.mjs";
import { configPathFor, createSetup, detect, detectHooks, fillRemoteHomes, hooksRepair, localName } from "./setup.mjs";
import { createHarnessUpdates } from "./harnessUpdates.mjs";
import { sameHost } from "./chatDelete.mjs";
import { sharedConnectors } from "./connectors/index.mjs";
import { platform, envVar, notify } from "./platform.mjs";
import { killRunning } from "./connectors/cli.mjs";
import { dayFile, readLines, readLinesSync, clipJson, clipStrings, unseen, endLine } from "./eventLog.mjs";
import { createExplorer } from "./explorer.mjs";
import { createForestLink } from "./forestLink.mjs";
const explorer = createExplorer();
import { normIp, crossSite, proxied, hostOf, fromBrowserElsewhere, cspFor } from "./httpGuard.mjs";
import { json, readBody, cachedJson, pack } from "./http.mjs";
import { createStatic } from "./static.mjs";
import { createPhoneRoutes } from "./phoneRoutes.mjs";
import { createDashboardRoutes } from "./dashboardRoutes.mjs";
import { createLinearDrafts } from "./linearDrafts.mjs";
import { createSessionRoutes } from "./sessionRoutes.mjs";
import { createAttachmentStore } from "./attachments.mjs";
import { createAttachmentRoutes } from "./attachmentRoutes.mjs";

export { cspFor };

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(HERE, "..", "web", "dist");
const LESSONS = path.join(HERE, "..", "lessons.md");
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

export function createServer({ dataDir, lessonsFile = LESSONS, allow, staleEveryMs = 60_000, staleAfterMs, distDir = DIST, sessionsDir = path.join(dataDir, "sessions"), claudeCommand, claudeEnv, titler, engines, claudeConfig, vault, loadModule = (specifier) => import(specifier), setup = createSetup({ file: configPathFor(dataDir) }), claudeSettings, agentUsage = createAgentUsage(), limits = createLimits(), cloudAgents = createCloudAgents(), spawnPty, shellUpdate = createShellUpdate(), projects = createProjects({ file: path.join(dataDir, "..", "projects.json"), setup }), themes = createThemes({ dir: path.join(dataDir, "..", "themes") }), isLocal = isLoopback, openSpawn = spawnProcess, secretsDir, auth = createAuth(secretsDir), phone = createPhone({ dir: secretsDir ?? dataDir }), lookupTailscale = async () => "", topicClassifier = { get: () => null, queue() {}, version: () => 0 }, breeze = createBreeze(), forestLink = createForestLink({ file: path.join(dataDir, "..", "forest.json") }), connectors = sharedConnectors, maxStreamClients = 64, maxStreamBacklog = 4 << 20, notify = createNotify({ queueFile: path.join(dataDir, "..", "notify", "queue.jsonl"), stateFile: path.join(dataDir, "..", "notify", "state.json") }) } = {}) {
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
  let deletedKeys = readJson(deletedFile, []);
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
  const attachmentRoot = path.join(path.dirname(dataDir), "attachments");
  const sessionIds = { has: () => false };
  const attachmentStore = createAttachmentStore({ root: attachmentRoot, sessions: sessionIds });
  const connectorsOf = (o) => connectors({ extraDir: setup.get().connectorsDir, integrations: () => setup.get().integrations ?? {}, ...o });
  let linearDrafts;
  const sessions = createSessionManager({ onTurnEnd: (e) => linearDrafts?.turnEnd(e), dir: sessionsDir, command: claudeCommand, env: claudeEnv, machines: () => setup.get().machines,
    connectorEnv: (device) => connectorsOf().env(device), connectorEnvNames: () => connectorsOf().envNames(),
    attachments: attachmentStore });
  sessionIds.has = (id) => sessions.has(id);
  linearDrafts = createLinearDrafts({ file: path.join(dataDir, "..", "linear-drafts.json"), sessions, action: (...a) => connectorsOf().action(...a) });
  const sweepTimer = setInterval(() => attachmentStore.sweepStaging(), 24 * 60 * 60 * 1000);
  sweepTimer.unref();
  const remoteAgents = createRemoteAgents({ file: path.join(dataDir, "..", "cloud-agents.json"), overrides: (id) => canopies.runSettings(id) });
  const automations = createAutomations({ file: path.join(dataDir, "..", "automations.json"), sessions, notify, remote: remoteAgents,
    connectors: { action: (...a) => connectorsOf().action(...a), events: () => connectorsOf().events(), loaded: () => connectorsOf().loaded } });
  const canopies = createCanopies({ file: path.join(dataDir, "..", "cloud-agents.json"), remote: remoteAgents, automations, sessionsDir });
  const handoff = createHandoff({ sessions, machines: () => setup.get().machines, projects });
  const localEngines = () => engines?.get().hosts[setup.view().localMachine]?.engines ?? {};
  const harnessUpdates = createHarnessUpdates({
    installed: async () => Object.fromEntries(Object.entries(localEngines()).map(([k, v]) => [k, v?.version])),
    pathOf: async (id) => localEngines()[id]?.path || (id === "claude" ? "claude" : null),
    claudeInstalls: () => claudeInstalls(),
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
  const headless = createHeadless({ typedIn: createMonocodeChats() });
  const overridesFile = path.join(dataDir, "..", "project-overrides.json");
  const ovStore = createOverrides({ file: overridesFile, writeAtomic });
  const overrides = ovStore.get;
  const setOverride = (body) => { ovStore.set(body ?? {}); stateMemo = null; };
  // A chat that has no account of its own takes the one whose config folder holds its transcript.
  const withAccounts = (st) => {
    const acct = sharedAccounts();
    let out = null;
    for (const [k, ses] of Object.entries(st.sessions)) {
      if (ses.account || !ses.transcript_path) continue;
      const account = acct.accountOfTranscript(ses.transcript_path);
      if (!account) continue;
      out ??= { ...st, sessions: { ...st.sessions } };
      out.sessions[k] = { ...ses, account };
    }
    return out ?? st;
  };
  const stateBody = () => {
    settle();
    const runs = automations.runSessions();
    const own = sessions.list().filter((s) => !runs.has(s.id)).map((s) => s.claudeSessionId).filter(Boolean);
    // Sessions a Canopy started (its chat messages and season runs) belong on that Canopy, not in the chat lists.
    const runIds = remoteAgents.runs().map((r) => r.sessionId).filter(Boolean);
    automations.rememberRunIds(runIds);
    const keyOf = () => { const ids = automations.hiddenSessions().claudeIds; return `${own.join(",")}|${ids.length}|${ids.at(-1)}`; };
    const ownKey = keyOf();
    const projVersion = usageMod?.usageVersion?.() ?? 0;
    if (stateMemo?.state !== state || stateMemo.usage !== agentUsage.version || stateMemo.own !== ownKey || stateMemo.proj !== projVersion || stateMemo.ov !== ovStore.version() || stateMemo.pv !== projects.version() || stateMemo.tc !== topicClassifier.version?.()) {
      let next = agentUsage.apply(state);
      // Touched folders walk every transcript; read them again only when a usage scan or the names change. Detection is cached per chat.
      const names = setup.get().contentNames;
      if (projMemo?.version !== projVersion || projMemo.names !== names) projMemo = { version: projVersion, names, facts: usageMod?.sessionFacts?.(names) ?? {}, det: new Map() };
      const vaultView = vault?.view?.();
      const vaultRoot = vaultView?.ok ? vaultView.path : null;
      const known = knownProjects({ projects: projects.view().projects.map((p) => ({ name: p.name, folder: p.folder, host: p.host, topic: p.topic })), vaultRoot, names });
      const titles = titler?.titles() ?? {};
      const ctx = projCtx = { names, known, vaultRoot, overrides: overrides(), cached: (k, t, a) => topicClassifier.get(k, t, a) };
      const proj = {};
      // Projects are worked out once the usage module has loaded (it holds the touched folders).
      if (usageMod) for (const s of Object.values(next.sessions)) {
        if (!s.session_id) continue;
        const f = projMemo.facts[s.session_id];
        const title = titles[s.key] ?? "";
        const sig = `${title}|${(s.ask ?? "").slice(0, 300)}|${(s.iterations ?? 0) > 1}|${ovStore.version()}|${topicClassifier.version?.()}|${vaultRoot}|${projects.version()}`;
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
          if (!r.drop && !/^(moved|about|title mentions|model)/.test(r.why ?? "") && (r.name === "Unsorted" || r.why?.startsWith("ran in") || !r.root || (vaultRoot && r.root.replace(/\\/g, "/").toLowerCase() === vaultRoot.replace(/\\/g, "/").toLowerCase())) && !ctx.cached(s.key, titles[s.key] ?? "", s.ask ?? "")) toQueue.push({ key: s.key, title: titles[s.key] ?? "", ask: s.ask ?? "" });
          return [k, { ...s, content_project: r.name, content_root: r.root, project_why: r.why, topic_drop: r.drop, topic_feature: r.feature }];
        })) };
        if (toQueue.length) topicClassifier.queue(toQueue, known.map((x) => x.name));
      }
      const legacy = Object.values(next.sessions);
      if (!automations.backfilled() && legacy.length) automations.backfill(legacy);
      stateMemo = { state, usage: agentUsage.version, own: keyOf(), proj: projVersion, ov: ovStore.version(), pv: projects.version(), tc: topicClassifier.version?.(), next, body: pack(headless.apply(withAccounts(slimState(next)), own, [...automations.hiddenSessions().claudeIds, ...runIds])), version: ++queryVersion };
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
  // The state is megabytes; encode its frame once per version, not once per open stream.
  const send = (res, type, data) => {
    // A stream whose reader stopped would make the server buffer without limit: drop it.
    if (res.sock.writableLength + res.writableLength + (res.readableLength ?? 0) > maxStreamBacklog) return res.sock.destroy();
    if (type !== "state" || data !== state) return res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    const body = stateBody().body;
    return res.write(body.frame ??= Buffer.from(`event: state\ndata: ${body.text}\n\n`));
  };
  const shownTitles = () => Object.fromEntries(Object.entries(titler?.titles() ?? {}).filter(([k]) => history.visibleKey(k)));
  // A chat moved to a project keeps that place even when its hook row has aged out of the state.
  const placed = (x, ov) => {
    const o = ov[`live:${x.id}`] ?? (x.claudeSessionId ? ov[`${x.host}:${x.claudeSessionId}`] : undefined);
    return o?.name ? { ...x, project: o.name, root: o.root ?? x.root ?? null } : x;
  };
  const shownSessions = () => { const hide = new Set(automations.hiddenSessions().ids); const ov = overrides(); return sessions.list().filter((x) => history.visibleCreated(x.created) && !hide.has(x.id)).map((x) => placed(x, ov)); };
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
    dashboardRoutes.reset();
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
    let connectorList = null;
    try { connectorList = await Promise.race([connectorsOf().list(false), new Promise((r) => setTimeout(r, 4000))]); } catch {}
    const vaultCfg = readJson(path.join(dataDir, "..", "vault.json"), null);
    const hosts = engines?.get().hosts ?? {};
    const { problems, ok } = findProblems({
      port, hooks: { installed: hooks.installed, url: hooks.url }, settingsPath: hooks.settingsPath, machines: body.machines, unknownHosts: body.unknownHosts,
      engines: { local: engines && Object.keys(hosts).length ? localEngines() : null, hosts: Object.fromEntries(Object.entries(hosts).map(([n, h]) => [n, { ok: h.ok, error: h.error, ssh: machines.find((m) => m.name === n)?.ssh }])) },
      connectors: connectorList?.map((c) => ({ id: c.id, name: c.name, auth: c.auth, status: c.status })) ?? null,
      vault: vaultCfg?.path ? { path: vaultCfg.path, ok: fs.existsSync(vaultCfg.path) } : null,
    });
    return { ...body, problems, ok };
  }

  const serveStatic = createStatic(distDir);
  const { phoneRoute, phoneAdmin } = createPhoneRoutes({ phone, isLocal, tsHost: () => tsHost, refreshTailscale, tsLogin, phoneToken, serveStatic, localName });
  const dashboardRoutes = createDashboardRoutes({ loadModule, setup, titler, localFolder, settle, shownSessions, nextVersion: () => ++queryVersion, localName });
  const { configRoute, sessionRoute, chatsRoute } = createSessionRoutes({ sessions, handoff, setup, deviceOf, shownSessions, claudeConfig, history, settle, forgetChat, setOverride, localName, connectors: connectorsOf });
  const attachmentRoute = createAttachmentRoutes({ attachments: attachmentStore, sessions: { has: (id) => sessions.has(id) }, deviceOf });

  const server = http.createServer(async (req, res) => {
    try { await handleRequest(req, res); } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });

  const fsBrowse = createFsBrowse();
  const vaultPath = () => readJson(path.join(dataDir, "..", "vault.json"), null)?.path ?? null;
  const cloudFleet = createCloudFleet({ vaultPath, crewsFile: path.join(dataDir, "..", "cloud-crews.json") });
  const cloudHealer = createCloudHealer({ cloudAgents, cloudFleet, file: path.join(dataDir, "..", "cloud-heal.json") });
  const sweepCloud = () => { if (vaultPath()) void cloudHealer.sweep(); }; // cloud agents exist only with a work vault set
  const cloudAttention = async () => { if (!vaultPath()) return []; sweepCloud(); return cloudHealer.attention({ fleet: await cloudFleet.list() }); };
  const infra = createInfraRoutes({ cloudAgents, vaultPath, historyFile: path.join(dataDir, "..", "infra-history.jsonl"), configFile: path.join(dataDir, "..", "infra.json"), snoozeFile: path.join(dataDir, "..", "infra-snooze.json") });
  const workGraph = createWorkGraph({ vaultPath, snoozeFile: path.join(dataDir, "..", "workgraph-snooze.json") });
  // Feature modules that answer a whole /api/<prefix>; each refuses a cross-site write first.
  const prefixRoutes = [
    ["/api/connectors", (req, res, url) => connectorsOf().handle(req, res, url, { json, readBody, device: deviceOf(req, res), local: isLocal(req.socket.remoteAddress ?? "") && !proxied(req) })],
    ["/api/linear-drafts", (req, res, url) => linearDrafts.handle(req, res, url, { json, readBody })],
    ["/api/remote-agents", (req, res, url) => remoteAgents.handle(req, res, url, { json, readBody })],
    ["/api/canopies", (req, res, url) => canopies.handle(req, res, url, { json, readBody })],
    ["/api/forest", (req, res, url) => forestLink.handle(req, res, url, { json, readBody })],
    ["/api/breeze", (req, res, url) => breeze.handle(req, res, url, { json, readBody, device: deviceOf(req, res), sessions })],
    ["/api/infra", (req, res, url) => infra.handle(req, res, url, { json, readBody, local: isLocal(req.socket.remoteAddress ?? "") && !proxied(req) })],
    ["/api/workgraph", (req, res, url) => workGraph.handle(req, res, url, { json, readBody })],
    ["/api/automation", (req, res, url) => automations.handle(req, res, url, { json, readBody, device: deviceOf(req, res), local: isLocal(req.socket.remoteAddress ?? "") && !proxied(req) })],
    ["/api/notify", (req, res, url) => notify.handle(req, res, url, { json, readBody, local: isLocal(req.socket.remoteAddress ?? "") && !proxied(req), extra: cloudAttention })],
  ];

  async function handleRequest(req, res) {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    const remote = req.socket.remoteAddress ?? "";
    if (!allow(remote) || !knownHost(req)) { res.writeHead(403, { "content-type": "text/plain; charset=utf-8" }); return res.end("Forbidden"); }
    let url;
    try { url = new URL(req.url, "http://x"); } catch { res.writeHead(400, { "content-type": "text/plain; charset=utf-8" }); return res.end("Bad request"); }
    const { pathname } = url;
    if (viaTailnet(req)) {
      if (phoneRoute(req, res, pathname, url)) return;
      if (!phoneOf(req)) {
        if (req.method === "GET" && /text\/html/.test(req.headers.accept ?? "")) { res.writeHead(303, { location: `/unlock?next=${encodeURIComponent(pathname + url.search)}` }); return res.end(); }
        return json(res, 401, { error: "Unlock Canopy on the phone." });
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
        if (badId(body.session_id) || badId(body.agent_id)) return reply(400);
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

    if (pathname.startsWith("/api/projects")) {
      const before = projects.version();
      if (await projects.route(req, res, url)) {
        // A new or edited project can change which project each chat is in.
        if (projects.version() !== before) for (const c of clients) send(c, "state", settle());
        return;
      }
    }
    if (pathname.startsWith("/api/themes") && await themes.route(req, res, url)) return;

    // Folder browser for the new-chat composer. Non-loopback callers already passed the access check above.
    if (pathname === "/api/fs/dirs" && req.method === "GET") {
      if (crossSite(req) || !["same-origin", "none", undefined].includes(req.headers["sec-fetch-site"])) { res.writeHead(403); return res.end(); }
      const r = fsBrowse.dirs(url.searchParams.get("path") ?? "");
      return json(res, r.status, r.body, { "cache-control": "no-store" });
    }

    // A file link clicked in a chat opens on the PC that runs Canopy, so only a caller on that PC may open one.
    if (pathname === "/api/open-path" && req.method === "POST") {
      if (!isLocal(remote) || proxied(req)) return json(res, 403, { error: "File links open on the PC that runs Canopy." });
      return readBody(req, res, (b) => Promise.resolve().then(() => openPath(b.href, { spawn: openSpawn })).then((r) => json(res, 200, r), (err) => json(res, err.status ?? 500, { error: err.message })));
    }

    // Show a work-graph note in its folder, on the PC that runs Canopy. The note must be in the vault scan.
    if (pathname === "/api/workgraph/reveal" && req.method === "POST") {
      if (!isLocal(remote) || proxied(req)) return json(res, 403, { error: "File links open on the PC that runs Canopy." });
      return readBody(req, res, (b) => Promise.resolve().then(() => openPath(pathToFileURL(workGraph.noteFileOf(b.path)).href, { spawn: openSpawn, reveal: true })).then((r) => json(res, 200, { opened: r.opened }), (err) => json(res, err.status ?? 500, { error: err.message })));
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

    for (const [prefix, route] of prefixRoutes) {
      if (!pathname.startsWith(prefix)) continue;
      if (req.method !== "GET" && crossSite(req)) { res.writeHead(403); return res.end(); }
      if (await route(req, res, url)) return;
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

    if (chatsRoute(req, res, pathname)) return;
    if (attachmentRoute(req, res, pathname, url)) return;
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
    if (pathname === "/api/cloud-fleet" && req.method === "GET") { sweepCloud(); return json(res, 200, { ...(await cloudFleet.list()), handled: cloudHealer.handled() }); }
    if (pathname === "/api/limits" && req.method === "GET") {
      const refresh = url.searchParams.get("refresh") === "1";
      if (refresh && crossSite(req)) { res.writeHead(403); return res.end(); }
      return json(res, 200, await limits.get({ refresh, account: url.searchParams.get("account") || null }));
    }

    if (await dashboardRoutes.dashboardRoute(req, res, pathname, url)) return;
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
      const sessions = settle().sessions, sesKey = url.searchParams.get("key") ?? "";
      const ses = Object.hasOwn(sessions, sesKey) ? sessions[sesKey] : undefined;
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
        const wanted = parseInt(url.searchParams.get("limit") ?? "40", 10);
        return json(res, 200, searchEvents([...await shownEvents(), ...events], url.searchParams.get("q") ?? "", { limit: wanted >= 1 ? Math.min(100, wanted) : 40, titles: { ...shownTitles(), ...titles } }));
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
      if (clients.size >= maxStreamClients) return json(res, 503, { error: "too many open streams" });
      const compress = /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive", vary: "Accept-Encoding", ...(compress ? { "content-encoding": "gzip" } : {}) });
      const stream = compress ? createGzip({ flush: zlibConstants.Z_SYNC_FLUSH }) : res;
      if (compress) stream.pipe(res);
      stream.sock = req.socket;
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
  server.on("upgrade", (req, socket, head) => {
    if (head?.length) socket.unshift(head);
    const deny = (line) => { socket.write(`HTTP/1.1 ${line}\r\n\r\n`); socket.destroy(); };
    let wsPath;
    try { wsPath = new URL(req.url, "http://x").pathname; } catch { return deny("400 Bad Request"); }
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
    if (wsPath === "/ws/terminal") return upgradeTerminal(req, socket, { crossSite, terminals: server.terminals, sessions: server.termSessions, spawnPty, isLocal, authed: tailnet || auth.hasAccess(req) });
    if (crossSite(req)) return deny("403 Forbidden");
    const m = /^\/ws\/sessions\/([^/]+)$/.exec(wsPath);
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
    killRunning();
    forestLink.close();
    clearInterval(sweepTimer);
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
  server.termSessions = new Map();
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
  // The Mac app's binary is both the GUI and the CLI. Without TERM or SHLVL (Canopy opened at login) it starts as the GUI and prints an error, so say which one is wanted.
  const lookupTailscale = () => tailscaleName((cb) => execFile(platform.tailscale, ["status", "--json"], { timeout: 5000, windowsHide: true, env: { ...process.env, TAILSCALE_BE_CLI: "1" } }, cb));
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
