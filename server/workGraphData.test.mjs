import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildGraph, extractLinks, parseFrontmatter, readReceiptDays, scanVault, stats } from "./workGraphData.mjs";

const roots = [];
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "wg-test-")); roots.push(d); return d; };
after(() => { for (const d of roots) fs.rmSync(d, { recursive: true, force: true }); });

const put = (root, rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const note = (kind, title, extra = "", body = "") => `---\nnode_kind: ${kind}\ntitle: ${title}\n${extra}---\n${body}\n`;
const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime();
const at = (daysAgo, hour = 10) => new Date(2026, 5, 15 - daysAgo, hour, 0, 0).toISOString();

function receipt(dir, day, id, over = {}) {
  const j = { recorded_at: new Date(`${day}T10:00:00`).toISOString(), capture_source: "stop-hook", session_id: "s1", cwd: "/w/repo", intent: "SECRET intent", reported_outcome: "SECRET outcome", evidence: { files_touched: [], commit_refs_observed: [], connected_tools: [], shell_commands: [] }, git_snapshots: [{ root: "/w/repo" }], ...over };
  put(dir, `${day}/${id}.json`, JSON.stringify(j));
}
const dayName = (daysAgo) => { const d = new Date(2026, 5, 15 - daysAgo); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

function fixture() {
  const vault = mk();
  put(vault, "Hub/Acme.md", note("customer", "Acme", "aliases: [Acme Co, 'ACME Corp']\n"));
  put(vault, "Out/Plan.md", note("output", "Plan", "hubs:\n  - '[[Hub/Acme]]'\nproject: Roadmap\n", "See [[Acme Co|the customer]] and [[Hub/Acme#Section|x]] and [[Missing]]. Body words never leave."));
  put(vault, "Hub/Roadmap.md", note("project", "Roadmap"));
  put(vault, "Plain.md", "# no frontmatter\n[[Acme]]\n");
  put(vault, "Data Lake/00-raw/Raw.md", note("raw", "Raw"));
  put(vault, "90 Archive/Old.md", note("output", "Old"));
  put(vault, ".obsidian/x.md", note("output", "Cfg"));
  put(vault, "_System/run-state/s.md", note("output", "State"));
  return vault;
}

test("frontmatter and link parsing", () => {
  const fm = parseFrontmatter("---\nnode_kind: output\naliases: [A b, 'C d']\nhubs:\n  - '[[x/y]]'\ncustomer: \"[[Acme]]\"\n---\nbody");
  assert.deepEqual(fm, { node_kind: "output", aliases: ["A b", "C d"], hubs: ["[[x/y]]"], customer: "[[Acme]]" });
  assert.equal(parseFrontmatter("no front"), null);
  assert.deepEqual(extractLinks("a [[T1|alias]] b [[T2#Head]] c [[T3#H|al]] d [[#only]] e [[Dir/T4.md]]"), ["T1", "T2", "T3", "Dir/T4"]);
});

test("scanVault skips folders and notes without node_kind, resolves links by path, basename and alias", () => {
  const scan = scanVault(fixture());
  assert.deepEqual(scan.notes.map((n) => n.path).sort(), ["Hub/Acme.md", "Hub/Roadmap.md", "Out/Plan.md"]);
  const name = (i) => scan.notes[i].path;
  const edges = scan.links.map(([a, b]) => [name(a), name(b)].sort().join(" | ")).sort();
  assert.deepEqual(edges, ["Hub/Acme.md | Out/Plan.md", "Hub/Roadmap.md | Out/Plan.md"]);
});

test("scanVault is cached until a file mtime moves", () => {
  const vault = fixture();
  scanVault(vault);
  const reads = stats.noteReads;
  const a = scanVault(vault);
  assert.equal(stats.noteReads, reads);
  const f = path.join(vault, "Hub/Roadmap.md");
  const t = new Date(Date.now() + 60_000);
  fs.utimesSync(f, t, t);
  const b = scanVault(vault);
  assert.ok(stats.noteReads > reads);
  assert.notEqual(a, b);
});

test("buildGraph maps both vault roots to one node and counts n14, act and heat across day boundaries", () => {
  const vault = fixture();
  const rec = path.join(vault, "Operations/Work Memory/receipts");
  const mine = path.join(vault, "Out/Plan.md");
  const old = "/Users/x/Desktop/Josh H Vault/Josh H Vault/Out/Plan.md";
  receipt(rec, dayName(0), "a", { recorded_at: at(0), evidence: { files_touched: [mine], commit_refs_observed: ["abc1234def"] } });
  receipt(rec, dayName(13), "b", { recorded_at: at(13), evidence: { files_touched: [old, mine] } });
  receipt(rec, dayName(14), "c", { recorded_at: at(14), evidence: { files_touched: [old] } });
  receipt(rec, dayName(89), "d", { recorded_at: at(89), evidence: { files_touched: [old] } });
  receipt(rec, dayName(90), "e", { recorded_at: at(90), evidence: { files_touched: [old] } });
  receipt(rec, dayName(200), "f", { recorded_at: at(200), evidence: { files_touched: ["/elsewhere/none.md"] } });
  const g = buildGraph({ vault, now: NOW });
  const idx = g.nodes.findIndex((n) => n[0] === "Out/Plan.md");
  assert.equal(g.days, 90);
  assert.equal(g.start, dayName(89));
  assert.equal(g.n14[idx], 2);
  const row = g.act.find((r) => r[0] === idx);
  assert.equal(row.length, 91);
  assert.equal(row[90], 1);
  assert.equal(row[90 - 13], 1);
  assert.equal(row[90 - 14], 1);
  assert.equal(row[1], 1);
  assert.equal(row.slice(1).reduce((s, v) => s + v, 0), 4);
  assert.equal(g.heat.length, 365);
  assert.deepEqual(g.heat.at(-1), { date: dayName(0), total: 1, commits: 1 });
  assert.equal(g.heat.find((h) => h.date === dayName(200)).total, 1);
  assert.deepEqual(g.commits[idx], [["abc1234", dayName(0), "repo"]]);
});

test("flow counts per session and commit refs normalize from strings and objects", () => {
  const vault = fixture();
  const rec = path.join(vault, "Operations/Work Memory/receipts");
  const day = dayName(1);
  receipt(rec, day, "a", { session_id: "ask1", evidence: { commit_refs_observed: [{ sha: "1234567890abcdef" }, "deadbee"] } });
  receipt(rec, day, "b", { session_id: "ask2", intent: "fix OPS-12", evidence: {} });
  receipt(rec, day, "c", { session_id: "ask3", evidence: { connected_tools: ["mcp__linear__get_issue"], commit_refs_observed: ["commit 9999999"] } });
  receipt(rec, day, "d", { session_id: "ext", capture_source: "external-activity", evidence: { shell_commands: ["gh issue view ABC-7"] } });
  const g = buildGraph({ vault, now: NOW });
  assert.deepEqual(g.flow, { asks: 3, tickets: 3, shipped: 2, askToTicket: 2, askToShipped: 2, ticketToShipped: 1 });
  const days = readReceiptDays(path.join(rec), { days: 3, now: NOW });
  assert.equal(days.length, 3);
  assert.deepEqual(days[1], { date: day, total: 4, commits: 3, sessions: 4, byRepo: { repo: 4 }, bySource: { "stop-hook": 3, "external-activity": 1 } });
});

test("intent and outcome text never reach the payload", () => {
  const vault = fixture();
  const rec = path.join(vault, "Operations/Work Memory/receipts");
  receipt(rec, dayName(0), "a", { evidence: { files_touched: [path.join(vault, "Out/Plan.md")] } });
  const text = JSON.stringify(buildGraph({ vault, now: NOW })) + JSON.stringify(readReceiptDays(rec, { days: 5, now: NOW }));
  assert.ok(!text.includes("SECRET"));
  assert.ok(!text.includes("Body words"));
});

test("receipts of past days are read once; today's folder is re-read when its mtime moves", () => {
  const vault = fixture();
  const rec = path.join(vault, "Operations/Work Memory/receipts");
  receipt(rec, dayName(3), "p", {});
  receipt(rec, dayName(0), "t", {});
  buildGraph({ vault, now: NOW });
  const reads = stats.receiptReads;
  buildGraph({ vault, now: NOW });
  assert.equal(stats.receiptReads, reads);
  receipt(rec, dayName(0), "t2", {});
  const t = new Date(Date.now() + 60_000);
  fs.utimesSync(path.join(rec, dayName(0)), t, t);
  buildGraph({ vault, now: NOW });
  assert.equal(stats.receiptReads, reads + 2);
});
