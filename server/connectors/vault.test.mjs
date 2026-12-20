import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { vaultConnector } from "./vault/index.mjs";
import { validate } from "./index.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vault-test-"));
const vault = path.join(tmp, "Work", "Vault");
const stake = path.join(tmp, "Work", "Docs", "Customers", "stake");
const file = path.join(vault, "20 Outputs", "Cloud", "needs-josh.json");
const ctx = { config: { root: vault } };
const item = {
  id: "a1", task: "board-hygiene-audit", run_at: "2026-12-20T13:57:00-05:00", title: "Approve: move 5 cards", kind: "approval", customer: "stake",
  context: "Five cards are complete.", links: [{ label: "Report", url: "file:///r.md" }], prompt: "/flow-control apply batch 1", agent: "claude", effort_min: 10, due: "2026-12-21", report: "20 Outputs/Cloud/x.md",
};
const write = (v) => fs.writeFileSync(file, typeof v === "string" ? v : JSON.stringify(v));
let prevHome;

before(() => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(stake, { recursive: true });
  fs.writeFileSync(path.join(stake, "task.md"), "# Stake\n");
  fs.mkdirSync(path.join(tmp, "foreman"));
  fs.writeFileSync(path.join(tmp, "foreman", "workspaces.json"), JSON.stringify({ workspaces: [{ root: path.dirname(stake) }] }));
  prevHome = process.env.FOREMAN_HOME;
  process.env.FOREMAN_HOME = path.join(tmp, "foreman");
});
after(() => { process.env.FOREMAN_HOME = prevHome; if (prevHome === undefined) delete process.env.FOREMAN_HOME; fs.rmSync(tmp, { recursive: true, force: true }); });

test("vault connector is valid and status follows the Cloud folder", async () => {
  const c = vaultConnector();
  assert.equal(validate(c), null);
  assert.equal((await c.status(ctx)).configured, undefined);
  const s = await c.status({ config: { root: path.join(tmp, "none") } });
  assert.deepEqual([s.signedIn, s.configured, s.detail], [true, false, "Set the vault folder in Settings"]);
});

test("inbox maps findings and resolves the customer folder", async () => {
  write({ items: [item, { ...item, id: "a2", customer: null, links: [], prompt: undefined }] });
  const { items } = await vaultConnector().actions.inbox.run(ctx);
  assert.equal(items.length, 2);
  assert.deepEqual([items[0].provider, items[0].id, items[0].url, items[0].state, items[0].updatedAt], ["vault", "a1", "file:///r.md", "open", item.run_at]);
  assert.deepEqual(items[0].labels.map((l) => l.name), ["approval", "stake", "board-hygiene-audit"]);
  assert.deepEqual([items[0].cwd, items[0].prompt, items[0].agent], [fs.realpathSync(stake), item.prompt, "claude"]);
  assert.deepEqual([items[1].cwd, items[1].url, items[1].prompt], [null, "", ""]);
});

test("a missing file, bad JSON and items without id or title give a safe list", async () => {
  const c = vaultConnector();
  fs.rmSync(file);
  assert.deepEqual(await c.actions.inbox.run(ctx), { items: [] });
  write("{nope");
  assert.deepEqual(await c.actions.inbox.run(ctx), { items: [] });
  write({ items: [{ ...item, title: "" }, { ...item, id: "" }, null, item] });
  assert.deepEqual((await c.actions.inbox.run(ctx)).items.map((i) => i.id), ["a1"]);
});

test("details joins context, links and source", async () => {
  write({ items: [item] });
  const d = await vaultConnector().actions.details.run(ctx, { id: "a1" });
  assert.equal(d.body, "Five cards are complete.\n\nLinks\n\n- [Report](file:///r.md)\n\nSource: 20 Outputs/Cloud/x.md");
  assert.equal(d.url, "file:///r.md");
  await assert.rejects(vaultConnector().actions.details.run(ctx, { id: "zz" }), /no longer/);
});

test("newItems returns only findings newer than the previous call", async () => {
  let t = Date.parse("2026-12-20T19:00:00Z");
  const c = vaultConnector({ now: () => t });
  write({ items: [item, { ...item, id: "a2", run_at: "2026-12-20T20:00:00Z" }] });
  t = Date.parse("2026-12-20T21:00:00Z");
  assert.deepEqual((await c.actions.newItems.run(ctx)).items.map((i) => i.key), ["a2"]);
  t = Date.parse("2026-12-20T22:00:00Z");
  assert.deepEqual((await c.actions.newItems.run(ctx)).items, []);
});
