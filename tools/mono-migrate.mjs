// One-time move from MonoCode: writes the cloud agents, ports the habits as automations, adds the Maven AGI login
// as an account, and imports the chats. MonoCode's folder is only read. Run with the app quit:
//   node tools/mono-migrate.mjs --canopy <canopy data folder> --accounts <accounts.json> [--mono <MonoCode folder>]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAutomations } from "../server/automations.mjs";
import { importChats } from "../server/monocodeImport.mjs";

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const canopy = arg("--canopy");
const accountsFile = arg("--accounts");
const mono = arg("--mono", path.join(os.homedir(), "Library/Application Support/com.monocode.desktop"));
if (!canopy || !accountsFile) throw new Error("--canopy and --accounts are required");

const MAVEN_DIR = path.join(mono, "provider-accounts/claude/account-e72e1995-87fc-4c2d-99ad-feace4856234");
const MAVEN_ID = "claude-e72e19";
// MonoCode soul folder, Canopy agent id, name, home project.
const AGENTS = [
  ["5eb12ca0-e23b-4c79-9152-fdb6e2689dd0", "desk", "Desk", "Daily Desk"],
  ["cf1700c5-8f18-5c5d-abff-9aded2f154bf", "delivery-ops", "Delivery & Operations", "Daily Desk"],
  ["b5530650-fe8c-5d23-ae54-74db630f147f", "meetings", "Meetings", "Daily Desk"],
  ["f7f219cf-6b17-5490-acc5-d38a4a899f91", "delivery-watch", "Delivery Watch", "Dell"],
  ["e00518c9-365a-45b4-af68-7d4867c65299", "board-hygiene", "Board Hygiene", "Solutions Board"],
  ["55ef26ce-98f7-51cb-bae1-cd6bf2fcb2b3", "work-ledger", "Work Ledger", "Daily Desk"],
  ["09098836-3fcc-4644-ab73-c4293d58dae8", "build", "Build", "MavenOS FDE Dashboard"],
  ["cecb6e35-d2e3-4858-8fbb-aa0cb43e98f3", "author-editor", "Author Editor", "Daily Desk"],
];

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const write = (f, v) => {
  if (fs.existsSync(f)) fs.copyFileSync(f, `${f}.bak-mono-${stamp}`);
  fs.writeFileSync(f, JSON.stringify(v, null, 2), { mode: 0o600 });
};

const projects = readJson(path.join(canopy, "projects.json"), {}).projects ?? [];
const folderOf = (name) => projects.find((p) => p.name === name && !p.deleted)?.folder ?? (() => { throw new Error(`No project named ${name}`); })();

// Cloud agents, each with its soul copied out of MonoCode.
const agentsDir = path.join(canopy, "cloud-agents");
fs.mkdirSync(agentsDir, { recursive: true, mode: 0o700 });
const agents = AGENTS.map(([soul, id, name, project]) => {
  const dir = path.join(agentsDir, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(mono, "monos", soul, "SOUL.md"), path.join(dir, "SOUL.md"));
  return { id, name, soul: path.join(dir, "SOUL.md"), cwd: folderOf(project), model: "claude-opus-5-5", effort: "high" };
});
const agentsFile = path.join(canopy, "cloud-agents.json");
write(agentsFile, {
  ...readJson(agentsFile, {}),
  configDir: MAVEN_DIR, expectEmail: "jhillard@mavenagi.com", environment: null,
  rules: [path.join(folderOf("Daily Desk"), "_System/monos/bundle/Shared Rules.md"), path.join(os.homedir(), ".claude/standards/mono-rules.md")],
  agents, runs: readJson(agentsFile, {}).runs ?? [],
});

// Habits, word for word, on the same schedule. A missed run fires once on wake for up to a week.
const autoFile = path.join(canopy, "automations.json");
if (fs.existsSync(autoFile)) fs.copyFileSync(autoFile, `${autoFile}.bak-mono-${stamp}`);
const autos = createAutomations({ file: autoFile, sessions: {}, setTimer: () => 0, clearTimer: () => {} });
const have = new Set(autos.list().map((a) => a.name));
let habits = 0;
for (const [soul, id] of AGENTS) {
  for (const h of readJson(path.join(mono, "monos", soul, "habits.json"), [])) {
    if (have.has(h.name)) continue;
    const { scheduleKind, minute, time, dayOfWeek } = h.schedule;
    autos.create({
      name: h.name, prompt: h.instructions, agent: id, enabled: h.enabled !== false,
      cwd: /CEOPS L3/.test(h.name) ? folderOf("CEOPS") : agents.find((a) => a.id === id).cwd,
      triggers: [{ kind: "time", scheduleKind, minute, time, dayOfWeek }], missedRunGraceMinutes: 10_080, mode: "acceptEdits",
    });
    habits++;
  }
}

// The Maven AGI login as an account that points at MonoCode's folder, so its chats resume there. No tokens move.
const accounts = { names: {}, extra: [], ...readJson(accountsFile, {}) };
if (!accounts.extra.some((a) => a.id === MAVEN_ID)) {
  accounts.extra.push({ id: MAVEN_ID, connector: "claude", name: "Maven AGI", home: MAVEN_DIR });
  fs.mkdirSync(path.dirname(accountsFile), { recursive: true });
  write(accountsFile, accounts);
}

// --reimport-monos: rebuild the Canopy chats from MonoCode's mono_blocks (old files saved as .bak-<time>) and tag habit runs with their Canopy.
const reimportMonos = process.argv.includes("--reimport-monos");
const manifest = {
  habits: Object.fromEntries(AGENTS.flatMap(([soul]) => readJson(path.join(mono, "monos", soul, "habits.json"), []).map((h) => [h.name, soul]))),
  agents: Object.fromEntries(AGENTS.map(([soul, id]) => [soul, id])),
};
let monoIds = [];
if (reimportMonos) {
  const monoDb = new (process.getBuiltinModule("node:sqlite").DatabaseSync)(path.join(mono, "monocode.db"), { readOnly: true });
  try { monoIds = monoDb.prepare("SELECT s.id FROM sessions s WHERE s.automation_id IS NOT NULL OR EXISTS (SELECT 1 FROM mono_transcripts t WHERE t.session_id = s.id)").all().map((r) => r.id); }
  catch (err) {
    if (!/no such table/i.test(String(err?.message))) throw err;
    monoIds = monoDb.prepare("SELECT s.id FROM sessions s WHERE s.automation_id IS NOT NULL").all().map((r) => r.id); // no mono_transcripts table
  } finally { monoDb.close(); }
}
const chats = importChats({
  ...(reimportMonos ? { reimport: monoIds, manifest } : {}),
  dbFile: path.join(mono, "monocode.db"), sessionsDir: path.join(canopy, "sessions"), host: readJson(path.join(canopy, "config.json"), {}).machines?.find((m) => m.local)?.name,
  projects, dailyDesk: folderOf("Daily Desk"), mavenAccount: MAVEN_ID,
});
console.log(JSON.stringify({ agents: agents.length, habits, chats }, null, 2));
