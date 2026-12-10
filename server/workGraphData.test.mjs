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
  assert.ok(scan.links.every((l) => l.length === 2 && name(l[0]) === "Out/Plan.md"));
});

test("links carry direction and a trailing 1 when both notes name each other", () => {
  const vault = mk();
  put(vault, "A.md", note("output", "A", "", "[[B]] [[C]]"));
  put(vault, "B.md", note("output", "B", "", "[[A]]"));
  put(vault, "C.md", note("output", "C"));
  const scan = scanVault(vault);
  const ix = (p) => scan.notes.findIndex((n) => n.path === p);
  assert.deepEqual(scan.links, [[ix("A.md"), ix("B.md"), 1], [ix("A.md"), ix("C.md")]]);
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
  fs.renameSync(f, path.join(vault, "Hub/Roadmap2.md"));
  const c = scanVault(vault);
  assert.ok(c.index.has("Hub/Roadmap2.md") && !c.index.has("Hub/Roadmap.md"), "a rename keeps the mtime but still rescans");
  const newest = new Date(Date.now() + 120_000), synced = new Date(Date.now() + 30_000);
  const other = c.notes.find((x) => x.path !== "Hub/Roadmap2.md").path;
  fs.utimesSync(path.join(vault, other), newest, newest);
  scanVault(vault);
  const g = path.join(vault, "Hub/Roadmap2.md");
  fs.writeFileSync(g, "---\nnode_kind: hub\ntitle: Synced\n---\nbody\n");
  fs.utimesSync(g, synced, synced);
  const d = scanVault(vault);
  assert.equal(d.notes[d.index.get("Hub/Roadmap2.md")].title, "Synced", "an edit below the newest mtime still rescans");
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

test("payload adds vault, dayNodes and flowRows without any text fields", () => {
  const vault = fixture();
  const rec = path.join(vault, "Operations/Work Memory/receipts");
  const plan = path.join(vault, "Out/Plan.md");
  receipt(rec, dayName(2), "a", { session_id: "abcdefghij", recorded_at: at(2), evidence: { files_touched: [plan], commit_refs_observed: ["abc1234"] } });
  receipt(rec, dayName(1), "b", { session_id: "zyxwvutsrq", recorded_at: at(1), intent: "OPS-5", evidence: {} });
  const g = buildGraph({ vault, now: NOW });
  const idx = g.nodes.findIndex((n) => n[0] === "Out/Plan.md");
  assert.equal(g.vault, path.basename(vault));
  assert.deepEqual(g.dayNodes, { [dayName(2)]: [idx] });
  assert.deepEqual(g.flowRows, [["zyxwvuts", dayName(1), "repo", 3, 0], ["abcdefgh", dayName(2), "repo", 5, 1]]);
  assert.ok(!JSON.stringify(g).includes("SECRET"));
});

function attnVault() {
  const vault = mk();
  const out = (name, extra, body = "SECRET BODY") => put(vault, `Out/${name}.md`, note("output", name, extra, body));
  out("T8", `ticket: OPS-1\nstatus: active\nupdated: ${dayName(8)}\n`);
  out("T7", `ticket: OPS-2\nstatus: active\nupdated: ${dayName(7)}\n`);
  out("TBusy", `linear: OPS-3\nstatus: open\nlast_updated: ${dayName(20)}\n`);
  out("TDone", `ticket: OPS-4\nstatus: done\nupdated: ${dayName(20)}\n`);
  out("TNoDate", "ticket: OPS-5\nstatus: active\n");
  out("Title OPS-6", `status: needs-review\ndate: ${dayName(9)}\n`);
  out("Ask", "type: task\nstatus: logged\n");
  out("AskDone", "type: task\nstatus: done\n");
  out("OpenOnHub", "status: open\n");
  put(vault, "Ops/OpenOp.md", note("operation", "OpenOp", "status: open\n", "SECRET BODY"));
  put(vault, "Ops/LinkedOp.md", note("operation", "LinkedOp", "status: open\n", "[[T7]] SECRET BODY"));
  put(vault, "Hub/Hubby.md", note("hub", "Hubby", "status: open\ntype: task\n"));
  const cust = (name, synced, extra = "") => {
    put(vault, `10 Hub/Customers/${name}.md`, note("customer", name, `source_ref: '[[Data Lake/20-curated/customers/${name}]]'\n${extra}`));
    if (synced) put(vault, `Data Lake/20-curated/customers/${name}.md`, `---\ntype: customer\nlast_synced: ${synced}\n---\nSECRET BODY\n`);
  };
  cust("C31", dayName(31));
  cust("C30", dayName(30));
  cust("CNone", null);
  cust("CUpd", null, `updated: ${dayName(40)}\n`);
  cust("CFresh", dayName(1), `updated: ${dayName(90)}\n`);
  const rec = path.join(vault, "Operations/Work Memory/receipts");
  receipt(rec, dayName(2), "busy", { recorded_at: at(2), evidence: { files_touched: [path.join(vault, "Out/TBusy.md")] } });
  return vault;
}

test("scanVault keeps status, type, updated, ticketKey, sourceRef and the curated last_synced", () => {
  const scan = scanVault(attnVault());
  const n = (p) => scan.notes.find((x) => x.path === p);
  assert.deepEqual(
    (({ status, type, updated, ticketKey }) => ({ status, type, updated, ticketKey }))(n("Out/Ask.md")),
    { status: "logged", type: "task", updated: "", ticketKey: "" },
  );
  assert.equal(n("Out/T8.md").ticketKey, "OPS-1");
  assert.equal(n("Out/TBusy.md").ticketKey, "OPS-3");
  assert.equal(n("Out/TBusy.md").updated, dayName(20));
  assert.equal(n("Out/Title OPS-6.md").ticketKey, "OPS-6");
  assert.equal(n("Out/Title OPS-6.md").updated, dayName(9));
  assert.equal(n("10 Hub/Customers/C31.md").sourceRef, "Data Lake/20-curated/customers/C31");
  assert.equal(n("10 Hub/Customers/C31.md").lastSynced, dayName(31));
  assert.equal(n("10 Hub/Customers/CNone.md").lastSynced, "");
});

test("attention: each reason and the 7 and 30 day boundaries", () => {
  const vault = attnVault();
  const g = buildGraph({ vault, now: NOW });
  const by = Object.fromEntries(Object.entries(g.attn).map(([i, a]) => [g.nodes[i][0], a]));
  assert.deepEqual(Object.keys(by).sort(), ["10 Hub/Customers/C31.md", "10 Hub/Customers/CUpd.md", "Ops/OpenOp.md", "Out/Ask.md", "Out/OpenOnHub.md", "Out/T8.md", "Out/Title OPS-6.md"]);
  assert.deepEqual(by["Out/T8.md"], { r: 1, since: dayName(8), why: "ticket quiet 8d" });
  assert.equal(by["Out/Title OPS-6.md"].r, 1);
  assert.equal(by["Out/Ask.md"].r, 2);
  assert.equal(by["Out/OpenOnHub.md"].r, 2);
  assert.equal(by["Ops/OpenOp.md"].r, 2);
  assert.deepEqual(by["10 Hub/Customers/C31.md"], { r: 4, since: dayName(31), why: "customer data 31d old" });
  assert.equal(by["10 Hub/Customers/CUpd.md"].r, 4);
  assert.equal(by["10 Hub/Customers/CUpd.md"].since, dayName(40));
  for (const quiet of ["Out/AskDone.md", "Out/T7.md", "Out/TBusy.md", "Out/TDone.md", "Out/TNoDate.md", "Ops/LinkedOp.md", "Hub/Hubby.md", "10 Hub/Customers/C30.md", "10 Hub/Customers/CNone.md", "10 Hub/Customers/CFresh.md"]) assert.equal(by[quiet], undefined, quiet);
});

test("attention carries no note text and snoozed passes through", () => {
  const g = buildGraph({ vault: attnVault(), now: NOW, snoozed: { "Out/Ask.md": dayName(-3) } });
  assert.deepEqual(g.snoozed, { "Out/Ask.md": dayName(-3) });
  assert.ok(!JSON.stringify(g).includes("SECRET"));
  assert.ok(Object.values(g.attn).every((a) => /^\d{4}-\d{2}-\d{2}$/.test(a.since) && /^[a-z0-9 ;,]+$/.test(a.why)));
});
