// Pure health checks: facts in, a ranked list of workflow problems out. No I/O.

const RANK = { high: 0, medium: 1, low: 2 };
const SILENT_MS = 6 * 3_600_000;
const AGENTS = { claude: "Claude", codex: "Codex", cursor: "Cursor", grok: "Grok" };
const REPAIR = { label: "Repair hooks", method: "POST", url: "/api/setup/hooks/repair" };
const RECHECK = { label: "Check again", method: "POST", url: "/api/engines/refresh" };
const INSTALL = {
  claude: "npm install -g @anthropic-ai/claude-code",
  codex: "npm install -g @openai/codex",
  cursor: "cursor-agent --version",
  grok: "grok --version",
};

const hours = (ms) => (ms >= 48 * 3_600_000 ? `${Math.floor(ms / 86_400_000)} days` : `${Math.max(1, Math.round(ms / 3_600_000))} h`);
const portOf = (url) => { try { return Number(new URL(url).port) || null; } catch { return null; } };

/**
 * facts: { port, hooks: { installed, url }, settingsPath?, machines: [{ name, label, local, lastEvent, lastEventName, events24h }],
 *   unknownHosts: [{ name, lastEvent }], engines: { local: { [id]: {...} } | null, hosts: { [name]: { ok, error } } },
 *   connectors: [{ id, name, status: { installed, signedIn, detail, error } }] | null, vault: { path, ok } | null }
 * Returns { problems, ok }. Each problem: { id, severity, title, where, evidence[], impact, fix }.
 */
export function findProblems(facts, now = Date.now()) {
  const problems = [];
  const ok = [];
  const check = (id, title, bad) => { if (bad) problems.push({ id, evidence: [], ...bad }); else ok.push({ id, title }); };
  const { hooks, port } = facts;
  const machines = facts.machines ?? [];
  const local = machines.find((m) => m.local);
  const here = local?.label ?? "this machine";

  check("hooks", "Canopy hooks installed on this machine", !hooks?.installed && {
    severity: "high", title: "Canopy hooks are not installed on this machine",
    where: `Hooks on ${here}`, evidence: ["No Canopy hook entries found.", ...(facts.settingsPath ? [`Settings file: ${facts.settingsPath}`] : [])],
    impact: "Claude chats on this machine will not appear on the board or in Health.",
    fix: { text: "Install the hooks. Canopy rewrites only its own entries.", action: REPAIR },
  });
  if (hooks?.installed) {
    const hp = portOf(hooks.url);
    check("hooks-url", "Hooks point at this Canopy server", hp && port && hp !== port && {
      severity: "high", title: "Canopy hooks point at a different server",
      where: `Hooks on ${here}`, evidence: [`Hooks send to ${hooks.url}.`, `This server listens on port ${port}.`],
      impact: "Events from chats on this machine go to the wrong place, so this board stays empty.",
      fix: { text: "Rewrite the hooks to use this server.", action: REPAIR },
    });
  }

  for (const m of machines) {
    const age = m.lastEvent ? now - Date.parse(m.lastEvent) : null;
    check(`silent:${m.name}`, `${m.label} sent events recently`, age !== null && age > SILENT_MS && {
      severity: "medium", title: `${m.label} has sent no events for ${hours(age)}`,
      where: `${m.local ? "Hooks" : "Tailer"} on ${m.label}`,
      evidence: [`Last event: ${m.lastEventName ?? "event"} at ${m.lastEvent}.`, `${m.events24h} events in the last 24 h.`],
      impact: "Chats on this machine may be missing from the board. It may also just be idle.",
      fix: m.local
        ? { text: "Repair the hooks, then start a chat. If events still do not arrive, check that Claude runs on this machine.", action: REPAIR }
        : { text: `On ${m.label}, run this, then start a chat there.`, command: `python tools/install_hooks.py --repair --url http://<this-machine>:${port}` },
    });
  }

  for (const u of facts.unknownHosts ?? []) {
    const next = [...machines.map(({ name, label, local: l }) => ({ name, label, local: l })), { name: u.name, label: u.name, local: false }];
    check(`unknown:${u.name}`, "", {
      severity: "medium", title: `Unknown host "${u.name}" is sending events`,
      where: `Machine ${u.name}`, evidence: [`Last event at ${u.lastEvent}.`],
      impact: "Its chats are not grouped under a machine you set up.",
      fix: { text: "Add it to your machines.", action: { label: "Add machine", method: "PUT", url: "/api/setup", body: { machines: next } } },
    });
  }
  if (!(facts.unknownHosts ?? []).length) ok.push({ id: "unknown", title: "Every sending host is a configured machine" });

  const found = facts.engines?.local;
  if (found) {
    for (const [id, name] of Object.entries(AGENTS)) {
      check(`cli:${id}`, `${name} CLI installed`, !found[id] && {
        severity: id === "claude" ? "high" : "low", title: `${name} CLI is not installed on this machine`,
        where: `${name} CLI on ${here}`, evidence: ["Not found by the last tool check."],
        impact: id === "claude" ? "Canopy cannot start Claude chats here." : `You cannot pick ${name} for new chats on this machine.`,
        fix: { text: "Install it, then check again.", command: INSTALL[id], action: RECHECK },
      });
    }
  }
  for (const [name, h] of Object.entries(facts.engines?.hosts ?? {})) {
    check(`host:${name}`, `${name} answered the tool check`, h?.ok === false && {
      severity: "medium", title: `Cannot check the tools on ${name}`,
      where: `Machine ${name}`, evidence: [h.error ? `Error: ${h.error}` : "The check failed."],
      impact: "Chats cannot start on that machine and its tool list may be out of date.",
      fix: { text: "Make sure ssh works from this machine, then check again.", command: `ssh ${name} echo ok`, action: RECHECK },
    });
  }

  for (const c of facts.connectors ?? []) {
    const s = c.status ?? {};
    const agent = !!AGENTS[c.id];
    const missing = !s.installed && !agent;
    check(`connector:${c.id}`, `${c.name} connected`, (s.error || missing || (s.installed && !s.signedIn && !/unknown/i.test(s.detail ?? ""))) && {
      severity: agent && !s.signedIn ? "high" : "medium",
      title: missing ? `${c.name} is not installed` : s.error ? `${c.name} sign-in failed` : `${c.name} is not signed in`,
      where: `${agent ? "Agent account" : "Connector"}: ${c.name}`,
      evidence: [s.error ? `Error: ${s.error}` : s.detail || "Not signed in"],
      impact: agent ? `${c.name} chats will fail until you sign in.` : `Anything that uses ${c.name} is unavailable.`,
      fix: missing
        ? { text: `Install the ${c.name} tool, then open Connections.`, settings: "connections" }
        : { text: "Sign in again.", action: { label: "Sign in", method: "POST", url: `/api/connectors/${encodeURIComponent(c.id)}/signin`, body: {} } },
    });
  }

  if (facts.vault?.path) {
    check("vault", "Linked vault folder exists", !facts.vault.ok && {
      severity: "medium", title: "The linked vault folder is missing",
      where: "Vault", evidence: [`Linked folder: ${facts.vault.path}`],
      impact: "Boards and chat notes cannot be saved to your vault.",
      fix: { text: "Choose the vault folder again.", settings: "vault" },
    });
  }

  problems.sort((a, b) => RANK[a.severity] - RANK[b.severity]);
  return { problems, ok };
}
