import { test } from "node:test";
import assert from "node:assert/strict";
import { findProblems } from "./healthChecks.mjs";

const NOW = Date.parse("2026-11-03T12:00:00Z");
const ago = (h) => new Date(NOW - h * 3_600_000).toISOString();
const healthy = () => ({
  port: 8790,
  hooks: { installed: true, url: "http://localhost:8790" },
  machines: [{ name: "main", label: "Main", local: true, lastEvent: ago(0.1), lastEventName: "Stop", events24h: 40 }],
  unknownHosts: [],
  engines: { local: { claude: {}, codex: {}, cursor: {}, grok: {}, antigravity: {} }, hosts: { main: { ok: true } } },
  connectors: [{ id: "claude", name: "Claude", status: { installed: true, signedIn: true, detail: "Signed in" } }, { id: "github", name: "GitHub", status: { installed: true, signedIn: true } }],
  vault: { path: "/v", ok: true },
});
const ids = (f) => findProblems(f, NOW).problems.map((p) => p.id);

test("healthy facts give no problems and a full ok list", () => {
  const r = findProblems(healthy(), NOW);
  assert.deepEqual(r.problems, []);
  assert.ok(r.ok.length >= 8);
  assert.ok(r.ok.every((o) => o.id && o.title));
});

test("missing hooks is high with the repair action", () => {
  const f = healthy(); f.hooks = { installed: false, url: null };
  const [p] = findProblems(f, NOW).problems;
  assert.equal(p.id, "hooks"); assert.equal(p.severity, "high");
  assert.deepEqual([p.fix.action.method, p.fix.action.url], ["POST", "/api/setup/hooks/repair"]);
  assert.ok(p.where && p.impact && p.evidence.length);
});

test("hooks pointing at another port", () => {
  const f = healthy(); f.hooks.url = "http://localhost:9999";
  assert.deepEqual(ids(f), ["hooks-url"]);
});

test("silent machine after 6 h, not before", () => {
  const f = healthy(); f.machines[0].lastEvent = ago(5);
  assert.deepEqual(ids(f), []);
  f.machines[0].lastEvent = ago(9);
  const [p] = findProblems(f, NOW).problems;
  assert.equal(p.id, "silent:main"); assert.match(p.title, /9 h/);
  f.machines[0].lastEvent = null;
  const [none] = findProblems(f, NOW).problems;
  assert.equal(none.id, "silent:main");
  assert.match(none.title, /no events recently/);
  assert.ok(!findProblems(f, NOW).ok.some((o) => o.id === "silent:main"));
});

test("silent remote machine gives a command", () => {
  const f = healthy(); f.machines.push({ name: "pc2", label: "PC2", local: false, lastEvent: ago(30), events24h: 0 });
  const p = findProblems(f, NOW).problems.find((x) => x.id === "silent:pc2");
  assert.match(p.fix.command, /install_hooks/);
});

test("unknown host offers Add machine with the full list", () => {
  const f = healthy(); f.unknownHosts = [{ name: "laptop", lastEvent: ago(1) }];
  const [p] = findProblems(f, NOW).problems;
  assert.deepEqual(p.fix.action, { label: "Add machine", method: "POST", url: "/api/setup/machines", body: { name: "laptop", label: "laptop" } });
});

test("CLI missing: claude high, others low", () => {
  const f = healthy(); delete f.engines.local.claude; delete f.engines.local.grok;
  const r = findProblems(f, NOW).problems;
  assert.deepEqual(r.map((p) => [p.id, p.severity]), [["cli:claude", "high"], ["cli:grok", "low"]]);
});

test("unreachable host", () => {
  const f = healthy(); f.engines.hosts.pc2 = { ok: false, error: "ssh timeout" };
  const [p] = findProblems(f, NOW).problems;
  assert.equal(p.id, "host:pc2"); assert.match(p.evidence[0], /ssh timeout/);
});

test("connector signed out, sign-in failure and missing install", () => {
  const f = healthy();
  f.connectors[1].status = { installed: true, signedIn: false, detail: "Not signed in" };
  let [p] = findProblems(f, NOW).problems;
  assert.equal(p.fix.action.url, "/api/connectors/github/signin");
  f.connectors[1].status = { installed: true, signedIn: true, error: "token expired" };
  [p] = findProblems(f, NOW).problems;
  assert.match(p.title, /failed/);
  f.connectors[1].status = { installed: false, signedIn: false };
  [p] = findProblems(f, NOW).problems;
  assert.equal(p.fix.settings, "inbox");
});

test("signed-out agent account is high and sorts first", () => {
  const f = healthy();
  f.vault.ok = false;
  f.connectors[0].status = { installed: true, signedIn: false };
  assert.deepEqual(ids(f), ["connector:claude", "vault"]);
});

test("missing vault and unlinked vault", () => {
  const f = healthy(); f.vault.ok = false;
  assert.equal(findProblems(f, NOW).problems[0].fix.settings, "vault");
  f.vault = null;
  assert.deepEqual(ids(f), []);
});

test("unknown data skips its checks", () => {
  const f = healthy(); f.connectors = null; f.engines.local = null;
  assert.deepEqual(ids(f), []);
});

test("a sign-in state the CLI cannot report is not a problem", () => {
  const { problems } = findProblems({ ...healthy(), connectors: [{ id: "grok", name: "Grok", status: { installed: true, signedIn: false, detail: "Sign-in state unknown" } }] }, NOW);
  assert.equal(problems.length, 0);
});

test("hooks that send to another configured machine on the same port are flagged", () => {
  const f = healthy();
  f.machines.push({ name: "OTHER-PC", label: "Other", local: false, lastEvent: ago(0.1), events24h: 1 });
  f.hooks.url = "http://other-pc:8790";
  assert.deepEqual(ids(f), ["hooks-url"]);
  f.hooks.url = "http://127.0.0.1:8790";
  assert.deepEqual(ids(f), []);
  f.hooks.url = "http://localhost";
  assert.deepEqual(ids(f), ["hooks-url"], "a URL with no port is port 80");
});

test("the ssh test command uses the machine's ssh target", () => {
  const f = healthy(); f.engines.hosts.pc2 = { ok: false, error: "timeout", ssh: "sam@laptop-2" };
  assert.equal(findProblems(f, NOW).problems[0].fix.command, "ssh sam@laptop-2 echo ok");
});

test("a missing Antigravity CLI is a low problem with a winget install on Windows", () => {
  const f = healthy(); delete f.engines.local.antigravity;
  const r = findProblems(f, NOW).problems;
  assert.deepEqual(r.map((p) => [p.id, p.severity]), [["cli:antigravity", "low"]]);
});

test("missing Cursor and Grok never offer a version check as the install command", () => {
  const f = healthy(); delete f.engines.local.cursor; delete f.engines.local.grok;
  for (const p of findProblems(f, NOW).problems) assert.doesNotMatch(p.fix.command ?? "", /--version/);
});

test("a token connector nobody set up is skipped, and a bad key points to Settings > Inbox", () => {
  const f = healthy();
  f.connectors.push({ id: "linear", name: "Linear", auth: "token", status: { installed: true, signedIn: false, configured: false, detail: "Paste a key" } });
  assert.deepEqual(ids(f), []);
  f.connectors[2].status = { installed: true, signedIn: false, detail: "Linear did not accept this API key." };
  const [p] = findProblems(f, NOW).problems;
  assert.equal(p.fix.settings, "inbox");
  assert.equal(p.fix.action, undefined);
});
