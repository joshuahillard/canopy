// Installed Claude skills and slash commands for the `/` menu and palette: a read-only disk scan of claudeHome() merged with the last CLI init record.
import fs from "node:fs";
import path from "node:path";
import { claudeHome } from "./homes.mjs";

let lastInit = { skills: [], slashCommands: [] };

/** Remember the skills and slash commands of the latest init event; other events are ignored. */
export function noteInit(ev) {
  if (ev?.type !== "init") return;
  lastInit = {
    skills: Array.isArray(ev.skills) ? ev.skills.filter((s) => typeof s === "string") : [],
    slashCommands: Array.isArray(ev.slashCommands) ? ev.slashCommands.filter((s) => typeof s === "string") : [],
  };
}

const readDir = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };

function description(file) {
  let text = "";
  try { text = fs.readFileSync(file, "utf8").slice(0, 8192); } catch { return ""; }
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const m = fm && /^description:\s*(.*)$/m.exec(fm[1]);
  return m ? m[1].trim().replace(/^(["'])([\s\S]*)\1$/, "$2") : "";
}

function scan(base, prefix, group, out) {
  for (const e of readDir(path.join(base, "skills"))) {
    const f = path.join(base, "skills", e.name, "SKILL.md");
    if ((e.isDirectory() || e.isSymbolicLink()) && fs.existsSync(f)) out.push({ name: prefix + e.name, description: description(f), group });
  }
  for (const e of readDir(path.join(base, "commands"))) {
    if (e.name.endsWith(".md") && !e.name.startsWith(".")) out.push({ name: prefix + e.name.slice(0, -3), description: description(path.join(base, "commands", e.name)), group: "Commands" });
  }
}

export function foremanSkills() {
  const home = claudeHome();
  const out = [];
  scan(home, "", "Skills", out);
  let plugins = {};
  try { plugins = JSON.parse(fs.readFileSync(path.join(home, "plugins", "installed_plugins.json"), "utf8")).plugins ?? {}; } catch {}
  for (const [key, installs] of Object.entries(plugins)) {
    const plugin = key.split("@")[0];
    const install = Array.isArray(installs) ? installs[installs.length - 1] : null;
    if (typeof install?.installPath === "string") scan(install.installPath, `${plugin}:`, plugin === "foreman" ? "Foreman" : "Skills", out);
  }
  const have = new Set(out.map((s) => s.name));
  for (const name of [...lastInit.skills, ...lastInit.slashCommands]) {
    if (!have.has(name)) { have.add(name); out.push({ name, description: "", group: "Skills" }); }
  }
  for (const s of out) if (/^(foreman:|ceops-)/.test(s.name)) s.group = "Foreman";
  return { skills: out.sort((a, b) => a.name.localeCompare(b.name)) };
}
