import { test } from "node:test";
import assert from "node:assert/strict";
import { linearConnector } from "./linear/index.mjs";
import { validate } from "./index.mjs";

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

const node = (o = {}) => ({ id: "u1", identifier: "ENG-12", number: 12, title: "T", url: "https://linear.app/i", createdAt: "2026-11-01T10:00:00Z", updatedAt: "2026-11-04T10:00:00Z", state: { name: "In Progress", type: "started" }, team: { id: "t1", key: "ENG", name: "Engineering" }, project: { id: "p1", name: "Launch" }, labels: { nodes: [{ name: "bug", color: "#ff0000" }] }, assignee: { name: "ana", displayName: "Ana B", avatarUrl: "https://a/x.png" }, ...o });
const mapped = { provider: "linear", kind: "linear", id: "u1", identifier: "ENG-12", number: 12, title: "T", url: "https://linear.app/i", state: "In Progress", stateType: "started", createdAt: "2026-11-01T10:00:00Z", updatedAt: "2026-11-04T10:00:00Z", labels: [{ name: "bug", color: "ff0000" }], assignees: [{ login: "Ana B", avatarUrl: "https://a/x.png" }], draft: false, repo: "Engineering", teamId: "t1", teamName: "Engineering", projectId: "p1", projectName: "Launch", author: "", authorName: "" };
const open = new Map([["key", "lin_k"]]);

test("teams lists id, key and name", async () => {
  const { fetch, calls } = fake(() => [200, { data: { teams: { nodes: [{ id: "t1", key: "ENG", name: "Engineering" }, { id: "", key: "X", name: "Skip" }] } } }]);
  const c = linearConnector({ fetch });
  assert.deepEqual(await c.actions.teams.run(ctx(open)), { teams: [{ id: "t1", key: "ENG", name: "Engineering" }] });
  assert.match(calls[0].query, /teams\(first: 50\)/);
});

test("issues sends MonoCode's filter and maps the MonoCode shape", async () => {
  const { fetch, calls } = fake(() => [200, { data: { issues: { nodes: [node()] } } }]);
  const c = linearConnector({ fetch }), x = ctx(open);
  assert.deepEqual(await c.actions.issues.run(x, {}), { issues: [mapped] });
  assert.deepEqual(calls[0].variables, { first: 40, filter: { assignee: { isMe: { eq: true } }, state: { type: { nin: ["completed", "canceled"] } } } });
  assert.match(calls[0].query, /orderBy: updatedAt/);
  assert.equal(calls[0].key, "lin_k");
  await c.actions.issues.run(x, { mine: false, state: "all", teamIds: ["t1", " ", "t2"] });
  assert.deepEqual(calls[1].variables.filter, { team: { id: { in: ["t1", "t2"] } } });
  await c.actions.issues.run(x, { mine: false, state: "all" });
  assert.deepEqual(calls[2].variables.filter, {});
  await assert.rejects(c.actions.issues.run(ctx(), {}), /Connect Linear/);
});

test("issues without a project, team or assignee map to empty values", async () => {
  const { fetch } = fake(() => [200, { data: { issues: { nodes: [node({ project: null, assignee: null, team: { id: "t1", key: "ENG" }, state: null, labels: null })] } } }]);
  const [i] = (await linearConnector({ fetch }).actions.issues.run(ctx(open), {})).issues;
  assert.equal(i.projectId, "");
  assert.equal(i.projectName, "");
  assert.deepEqual(i.assignees, []);
  assert.deepEqual(i.labels, []);
  assert.equal(i.state, "Open");
  assert.equal(i.teamName, "ENG");
});

test("issues finds ENG-12 by identifier and searches other text", async () => {
  const { fetch, calls } = fake((b) => {
    if (b.query.includes("issue(id")) return [200, { data: { issue: b.variables.id === "ENG-12" ? node({ creator: { name: "bo", displayName: "Bo" } }) : null } }];
    return [200, { data: { searchIssues: { nodes: [node()] } } }];
  });
  const c = linearConnector({ fetch }), x = ctx(open);
  assert.deepEqual(await c.actions.issues.run(x, { query: "eng-12" }), { issues: [{ ...mapped, author: "Bo", authorName: "bo" }] });
  assert.deepEqual(await c.actions.issues.run(x, { query: "ZZ-1" }), { issues: [] });
  assert.deepEqual(await c.actions.issues.run(x, { query: "dashboard" }), { issues: [mapped] });
  assert.deepEqual(calls[2].variables, { q: "dashboard" });
});

test("details returns the description, author and threaded comments", async () => {
  const cm = (id, createdAt, parent, name = "u") => ({ id, body: `b${id}`, createdAt, url: `https://c/${id}`, user: { name, displayName: name === "u" ? "" : "Dee", avatarUrl: "a" }, parent: parent ? { id: parent } : null });
  const { fetch, calls } = fake(() => [200, { data: { issue: { description: "Body", creator: null, assignee: { name: "ana", displayName: "Ana B", avatarUrl: "av" }, comments: { nodes: [cm("c3", "3", "c2"), cm("c1", "1"), cm("c2", "2", "c1", "dee"), cm("c4", "4", "gone"), cm("c5", "5", "c5")] } } } }]);
  const d = await linearConnector({ fetch }).actions.details.run(ctx(open), { id: "u1" });
  assert.deepEqual(calls[0].variables, { id: "u1" });
  assert.deepEqual([d.body, d.author, d.authorAvatarUrl], ["Body", "Ana B", "av"]);
  assert.deepEqual(d.comments.map((c) => c.id), ["c1", "c4", "c5"]);
  assert.deepEqual(d.comments[0].replies.map((r) => [r.id, r.author]), [["c2", "Dee"], ["c3", "u"]]);
  assert.equal(d.comments[0].url, "https://c/c1");
  await assert.rejects(linearConnector({ fetch }).actions.details.run(ctx(open), { id: "a b" }), /id is required/);
});

test("details fails clearly when Linear has no such issue", async () => {
  const { fetch } = fake(() => [200, { data: { issue: null } }]);
  await assert.rejects(linearConnector({ fetch }).actions.details.run(ctx(open), { id: "u1" }), /did not return that issue/);
});

test("the notifications inbox action is gone", () => assert.equal(linearConnector().actions.inbox, undefined));

test("comment posts to the issue, optionally as a reply, and returns its link", async () => {
  const { fetch, calls } = fake(() => [200, { data: { commentCreate: { success: true, comment: { url: "https://linear.app/c" } } } }]);
  const c = linearConnector({ fetch }), x = ctx(open);
  assert.deepEqual(await c.actions.comment.run(x, { issueId: "u1", body: " Done " }), { url: "https://linear.app/c" });
  assert.deepEqual(calls[0].variables, { i: { issueId: "u1", body: "Done" } });
  await c.actions.comment.run(x, { issueId: "u1", body: "Hi", parentId: "c1" });
  assert.deepEqual(calls[1].variables, { i: { issueId: "u1", body: "Hi", parentId: "c1" } });
  await assert.rejects(c.actions.comment.run(x, { issueId: "u1", body: " " }), /empty/);
  await assert.rejects(c.actions.comment.run(x, { issueId: "", body: "x" }), /issueId/);
  await assert.rejects(c.actions.comment.run(x, { issueId: "u1", body: "x", parentId: "a b" }), /Invalid Linear comment/);
  assert.equal(calls.length, 2);
  assert.equal(c.actions.comment.kind, "write");
});

test("sign-in refuses text that is not a key, and network errors never quote it", async () => {
  const c = linearConnector({ fetch: async () => { throw new TypeError('invalid header value "lin_api_SECRET"'); } }), x = ctx();
  await assert.rejects(c.signIn(x, { key: "lin_api_a\nb" }), /starts with lin_api_/);
  await assert.rejects(c.signIn(x, { key: "lin_api_SECRET" }), (e) => !e.message.includes("SECRET") && /reach Linear/.test(e.message));
});

test("with no key Linear reports it is not set up, so Health skips it", async () => {
  assert.equal((await linearConnector().status(ctx())).configured, false);
});

test("sign-out fails when the keychain keeps the key", async () => {
  const store = new Map([["key", "lin_k"]]);
  const stuck = { store, secrets: { get: async (k) => store.get(k) ?? null, set: async () => {}, remove: async () => false } };
  await assert.rejects(linearConnector().signOut(stuck), (err) => err.status === 500);
  const gone = { secrets: { get: async () => null, remove: async () => false } };
  await linearConnector().signOut(gone);
});

test("a network failure during an identifier lookup is an error, not an empty list", async () => {
  const fetch = async () => { throw new Error("offline"); };
  await assert.rejects(linearConnector({ fetch }).actions.issues.run(ctx(open), { query: "ENG-12" }), /Could not reach Linear/);
  const notFound = fake(() => [200, { errors: [{ message: "Entity not found: Issue" }] }]);
  assert.deepEqual(await linearConnector({ fetch: notFound.fetch }).actions.issues.run(ctx(open), { query: "ENG-99" }), { issues: [] });
});

test("identifier lookup rethrows a rate limit", async () => {
  const { fetch } = fake(() => [400, { errors: [{ message: "Rate limit exceeded", extensions: { code: "RATELIMITED" } }] }]);
  const c = linearConnector({ fetch });
  await assert.rejects(c.actions.issues.run(ctx(open), { query: "ENG-12" }), /Rate limit/);
});

test("draft writes the comment from the chat in the shape of my recent comments on the issue's team", async () => {
  const past = "Status 11/30.\n\nDecided:\n- Zendesk is the main intake.\n\nDone:\n- Mapped every key result to its issue.";
  const { fetch, calls } = fake((b) => b.query.includes("issue(id")
    ? [200, { data: { issue: { identifier: "CEPM-84", title: "Map work to OKRs", description: "Map it.", team: { key: "CEPM" } } } }]
    : [200, { data: { comments: { nodes: [{ body: "thanks" }, { body: past }] } } }]);
  const prompts = [];
  const c = linearConnector({ fetch, write: async (p) => { prompts.push(p); return "  Status 12/2.\n\nDone:\n- Posted the mapping.  "; } });
  const out = await c.actions.draft.run(ctx(open), { issueId: "u1", messages: [{ mine: true, text: "map CEPM-84" }, { mine: false, text: "Posted the mapping.\n```js\nx\n```" }] });
  assert.deepEqual(out, { body: "Status 12/2.\n\nDone:\n- Posted the mapping.", basis: "your last 1 CEPM comments" });
  assert.deepEqual(calls[1].variables, { t: "CEPM" });
  assert.match(prompts[0], /CEPM-84 "Map work to OKRs"/);
  assert.ok(prompts[0].includes(past));
  assert.doesNotMatch(prompts[0], /<comment>\nthanks/);
  assert.match(prompts[0], /Me: map CEPM-84\n\nAgent: Posted the mapping\.\n\[code\]/);
});

test("draft falls back to the status shape with no past comments, and needs a chat", async () => {
  const { fetch } = fake((b) => b.query.includes("issue(id")
    ? [200, { data: { issue: { identifier: "ENG-1", title: "T", description: null, team: { key: "ENG" } } } }]
    : [200, { data: { comments: { nodes: [] } } }]);
  let prompt = "";
  const c = linearConnector({ fetch, write: async (p) => { prompt = p; return "x"; } });
  assert.equal((await c.actions.draft.run(ctx(open), { issueId: "u1", messages: [{ mine: true, text: "hi" }] })).basis, "the default status format");
  assert.match(prompt, /Decided:\n- \.\.\.\n\nDone:/);
  await assert.rejects(c.actions.draft.run(ctx(open), { issueId: "u1", messages: [] }), /no messages/);
});

test("chatText keeps the newest messages when the chat is too long", async () => {
  const { chatText } = await import("./linear/index.mjs");
  const out = chatText([{ mine: true, text: "old ".repeat(20_000) }, { mine: false, text: "new" }]);
  assert.equal(out, "Agent: new");
  assert.equal(chatText([{ mine: false, text: "y".repeat(70_000) }]).length, 60_000);
});
