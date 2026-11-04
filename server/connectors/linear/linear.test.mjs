import { test } from "node:test";
import assert from "node:assert/strict";
import { linearConnector } from "./index.mjs";
import { validate } from "../index.mjs";

function fake(reply) {
  const calls = [];
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ key: init.headers.authorization, ...body });
    const [status, json] = reply(body);
    return { ok: status === 200, status, json: async () => json };
  };
  return { fetch, calls };
}
const ctx = (store = new Map()) => ({ store, secrets: { get: async (k) => store.get(k) ?? null, set: async (k, v) => void store.set(k, v), remove: async (k) => void store.delete(k) } });
const viewer = (b) => (/viewer \{ name/.test(b.query) ? [200, { data: { viewer: { name: "Ana", email: "a@x" } } }] : null);

test("linear connector is valid and maps its key to LINEAR_API_KEY", () => {
  const c = linearConnector();
  assert.equal(validate(c), null);
  assert.deepEqual(c.env, { LINEAR_API_KEY: "key" });
});

test("sign-in checks the key with Linear before saving it", async () => {
  const { fetch } = fake((b) => (b.query.includes("viewer") ? [401, { errors: [{ message: "x" }] }] : [500, {}]));
  const c = linearConnector({ fetch }), x = ctx();
  await assert.rejects(c.signIn(x, { key: "lin_api_bad" }), /did not accept/);
  assert.equal(x.store.size, 0);
  const ok = linearConnector({ fetch: fake(viewer).fetch });
  await ok.signIn(x, { key: " lin_api_good " });
  assert.equal(x.store.get("key"), "lin_api_good");
  assert.deepEqual(await ok.status(x), { installed: true, signedIn: true, detail: "Signed in as Ana" });
  await ok.signOut(x);
  assert.equal((await ok.status(x)).signedIn, false);
});

test("issues finds by identifier, searches text, or lists open issues", async () => {
  const issue = { id: "u1", identifier: "CEOPS-51", title: "T", url: "https://linear.app/i" };
  const { fetch, calls } = fake((b) => {
    if (b.query.includes("issue(id")) return [200, { data: { issue: b.variables.id === "CEOPS-51" ? issue : null } }];
    if (b.query.includes("searchIssues")) return [200, { data: { searchIssues: { nodes: [issue] } } }];
    return [200, { data: { viewer: { assignedIssues: { nodes: [] } } } }];
  });
  const c = linearConnector({ fetch }), x = ctx(new Map([["key", "lin_k"]]));
  assert.deepEqual(await c.actions.issues.run(x, { query: "ceops-51" }), { issues: [issue] });
  assert.deepEqual(await c.actions.issues.run(x, { query: "dashboard" }), { issues: [issue] });
  assert.deepEqual(await c.actions.issues.run(x, {}), { issues: [] });
  assert.ok(calls.every((k) => k.key === "lin_k"));
  await assert.rejects(c.actions.issues.run(ctx(), {}), /Connect Linear/);
});

test("issues asks for team, people, state type and update time, and mine:false lists all open", async () => {
  const { fetch, calls } = fake(() => [200, { data: { issues: { nodes: [] }, viewer: { assignedIssues: { nodes: [] } } } }]);
  const c = linearConnector({ fetch }), x = ctx(new Map([["key", "lin_k"]]));
  await c.actions.issues.run(x, {});
  await c.actions.issues.run(x, { mine: false });
  for (const f of ["team { key name }", "assignee { name }", "creator { name }", "updatedAt", "state { name type }"]) assert.ok(calls[0].query.includes(f), f);
  assert.ok(calls[0].query.includes("assignedIssues"));
  assert.ok(!calls[1].query.includes("assignedIssues") && calls[1].query.includes("issues(first"));
});

test("comment posts to the linked issue and returns its link", async () => {
  const { fetch, calls } = fake(() => [200, { data: { commentCreate: { success: true, comment: { url: "https://linear.app/c" } } } }]);
  const c = linearConnector({ fetch }), x = ctx(new Map([["key", "lin_k"]]));
  assert.deepEqual(await c.actions.comment.run(x, { issueId: "u1", body: "Done" }), { url: "https://linear.app/c" });
  assert.deepEqual(calls[0].variables, { i: { issueId: "u1", body: "Done" } });
  await assert.rejects(c.actions.comment.run(x, { issueId: "u1", body: " " }), /empty/);
  assert.equal(c.actions.comment.kind, "write");
});

test("sign-in refuses text that is not a key, and network errors never quote it", async () => {
  const c = linearConnector({ fetch: async () => { throw new TypeError('invalid header value "lin_api_SECRET"'); } }), x = ctx();
  await assert.rejects(c.signIn(x, { key: "lin_api_a\nb" }), /starts with lin_api_/);
  await assert.rejects(c.signIn(x, { key: "lin_api_SECRET" }), (e) => !e.message.includes("SECRET") && /reach Linear/.test(e.message));
});
