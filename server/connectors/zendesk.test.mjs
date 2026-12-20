import { test } from "node:test";
import assert from "node:assert/strict";
import { zendeskConnector } from "./zendesk/index.mjs";
import { validate } from "./index.mjs";

function fake(reply) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", auth: init.headers.authorization, body: init.body && JSON.parse(init.body) });
    const [status, json] = reply(url, init);
    return { ok: status >= 200 && status < 300, status, json: async () => json };
  };
  return { fetch, calls };
}
const oauth = (over = {}) => ({ signIn: async () => {}, accessToken: async () => "tok", signOut: async () => {}, signedIn: async () => true, ...over });
const ctx = (config = { subdomain: "acme", clientId: "cid" }) => ({ config });
const B = "https://acme.zendesk.com";
const ticket = { id: 7, subject: "Printer", status: "open", updated_at: "2026-11-17T10:00:00Z", created_at: "2026-11-17T09:00:00Z", requester_id: 5 };

test("zendesk connector is valid and declares its inbox and event", () => {
  const c = zendeskConnector({ oauth: oauth() });
  assert.equal(validate(c), null);
  assert.deepEqual([c.auth, c.fields, c.inbox, c.details, c.events], ["oauth", [], { action: "inbox", label: "Tickets" }, "details", { ticket_created: { label: "New ticket", action: "newItems" } }]);
});

test("zendesk and google define the admin settings their status asks for", async () => {
  const { googleConnector } = await import("./google/index.mjs");
  assert.deepEqual(zendeskConnector({ oauth: oauth() }).adminFields.map((f) => [f.key, f.type]), [["subdomain", "text"], ["clientId", "text"], ["redirectPort", "number"]]);
  assert.deepEqual(googleConnector({ oauth: oauth() }).adminFields.map((f) => f.key), ["clientId", "clientSecret", "redirectPort", "gmailQuery"]);
});

test("status asks for admin settings, then reports the signed-in name", async () => {
  const c = zendeskConnector({ oauth: oauth(), fetch: fake(() => [200, { user: { id: 1, name: "Ana" } }]).fetch });
  for (const cfg of [{}, { subdomain: "acme" }, { clientId: "c" }, { subdomain: "Bad.Host", clientId: "c" }]) {
    const s = await c.status(ctx(cfg));
    assert.equal(s.configured, false);
    assert.equal(s.detail, "Ask your admin for Canopy's Zendesk settings.");
  }
  assert.deepEqual(await c.status(ctx()), { installed: true, signedIn: true, detail: "Signed in as Ana" });
  assert.equal((await zendeskConnector({ oauth: oauth({ signedIn: async () => false }) }).status(ctx())).signedIn, false);
});

test("sign-in and sign-out go through the oauth client", async () => {
  const seen = [];
  const c = zendeskConnector({ oauth: oauth({ signIn: async (x) => void seen.push(["in", x.config.subdomain]), signOut: async () => void seen.push(["out"]) }) });
  await c.signIn(ctx()); await c.signOut(ctx());
  assert.deepEqual(seen, [["in", "acme"], ["out"]]);
  await assert.rejects(c.signIn(ctx({})), /Ask your admin/);
});

test("inbox mine keeps open tickets assigned to me or in my groups", async () => {
  const results = [{ ...ticket, assignee_id: 1 }, { ...ticket, id: 8, group_id: 3 }, { ...ticket, id: 9, group_id: 4 }];
  const { fetch, calls } = fake((url) => (url.endsWith("/users/me") ? [200, { user: { id: 1, name: "Ana" } }]
    : url.endsWith("/users/1/groups") ? [200, { groups: [{ id: 3 }] }] : [200, { results }]));
  const r = await zendeskConnector({ oauth: oauth(), fetch }).actions.inbox.run(ctx(), { mine: true });
  assert.equal(calls[0].auth, "Bearer tok");
  assert.deepEqual(r.items.map((i) => i.id), ["7", "8"]);
  assert.deepEqual(r.items[0], { provider: "zendesk", kind: "zendesk", id: "7", number: 7, title: "Printer", url: `${B}/agent/tickets/7`, state: "open", updatedAt: "2026-11-17T10:00:00Z", labels: [], assignees: [], draft: false, repo: "Zendesk", author: "" });
});

test("inbox with mine false runs the open-ticket search", async () => {
  const { fetch, calls } = fake(() => [200, { results: [{ ...ticket, group_id: 3 }], users: [{ id: 5, name: "Cy" }], groups: [{ id: 3, name: "Support" }] }]);
  const r = await zendeskConnector({ oauth: oauth(), fetch }).actions.inbox.run(ctx(), { mine: false });
  assert.match(decodeURIComponent(calls[0].url), /search\.json\?sort_order=desc&per_page=100&query=type:ticket status<solved&sort_by=updated_at&include=tickets\(users,groups\)/);
  assert.deepEqual(r.items.map((i) => [i.author, i.repo]), [["Cy", "Support"]]);
});

test("details returns the description and comments with names and internal marks", async () => {
  const { fetch, calls } = fake((url) => (url.includes("/comments.json")
    ? [200, { users: [{ id: 5, name: "Cy" }, { id: 1, name: "Ana" }], comments: [
      { id: 12, author_id: 1, body: "Note", public: false, created_at: "2026-11-17T11:00:00Z" },
      { id: 11, author_id: 5, body: "It broke", public: true, created_at: "2026-11-17T09:00:00Z" },
      { id: 13, author_id: 1, body: "Fixed", public: true, created_at: "2026-11-17T12:00:00Z" }] }]
    : [200, { ticket: { id: 7, description: "It broke" } }]));
  const d = await zendeskConnector({ oauth: oauth(), fetch }).actions.details.run(ctx(), { id: "7" });
  assert.ok(calls.some((c) => c.url.endsWith("/tickets/7/comments.json?include=users")));
  assert.deepEqual([d.body, d.author], ["It broke", "Cy"]);
  assert.deepEqual(d.comments.map((c) => [c.author, c.body]), [["Ana", "(internal) Note"], ["Ana", "Fixed"]]);
  await assert.rejects(zendeskConnector({ oauth: oauth(), fetch }).actions.details.run(ctx(), { id: "7/x" }), /id is required/);
});

test("comment is an internal note by default and public needs its own confirmation", async () => {
  const { fetch, calls } = fake(() => [200, {}]);
  const c = zendeskConnector({ oauth: oauth(), fetch }), a = c.actions.comment;
  assert.equal(a.kind, "write");
  await a.run(ctx(), { id: "7", body: " Hi " });
  assert.deepEqual(calls[0].body, { ticket: { comment: { body: "Hi", public: false } } });
  assert.equal(calls[0].method, "PUT");
  await assert.rejects(a.run(ctx(), { id: "7", body: "x", public: true }), (e) => e.status === 400 && /Confirm it separately/.test(e.message));
  assert.equal(calls.length, 1);
  await a.run(ctx(), { id: "7", body: "x", public: true, confirmPublic: true });
  assert.equal(calls[1].body.ticket.comment.public, true);
  await assert.rejects(a.run(ctx(), { id: "7", body: " " }), /empty/);
});

test("newItems returns new tickets with the requester as actor", async () => {
  const { fetch, calls } = fake(() => [200, { results: [ticket], users: [{ id: 5, name: "Cy" }] }]);
  const r = await zendeskConnector({ oauth: oauth(), fetch }).actions.newItems.run(ctx());
  assert.match(decodeURIComponent(calls[0].url), /created>24hours.*sort_by=created_at&include=tickets\(users\)/);
  assert.deepEqual(r.items, [{ key: "7", title: "Printer", url: `${B}/agent/tickets/7`, actor: "Cy", createdAt: "2026-11-17T09:00:00Z" }]);
});

test("401 asks to sign in again, 429 is a clear 429, and errors never quote the token", async () => {
  const run = (f) => zendeskConnector({ oauth: oauth(), fetch: f }).actions.newItems.run(ctx());
  await assert.rejects(run(fake(() => [401, {}]).fetch), (e) => e.status === 401 && e.message === "Sign in to Zendesk again in Settings > Connections.");
  await assert.rejects(run(fake(() => [429, {}]).fetch), (e) => e.status === 429 && /try again/.test(e.message));
  await assert.rejects(run(async () => { throw new TypeError("bad header Bearer tok"); }), (e) => !e.message.includes("tok") && /reach Zendesk/.test(e.message));
});

test("inbox with state all searches without the status filter", async () => {
  const { fetch, calls } = fake(() => [200, { results: [ticket] }]);
  await zendeskConnector({ oauth: oauth(), fetch }).actions.inbox.run(ctx(), { mine: false, state: "all" });
  assert.doesNotMatch(decodeURIComponent(calls[0].url), /status</);
  assert.match(decodeURIComponent(calls[0].url), /query=type:ticket&/);
});

test("inbox mine pages past tickets that belong to others", async () => {
  const other = Array.from({ length: 100 }, (_, i) => ({ ...ticket, id: 100 + i, assignee_id: 2, group_id: 9 }));
  const { fetch, calls } = fake((url) => (url.endsWith("/users/me") ? [200, { user: { id: 1 } }] : url.endsWith("/users/1/groups") ? [200, { groups: [] }]
    : url.includes("page=2") ? [200, { results: [{ ...ticket, assignee_id: 1 }] }] : [200, { results: other, next_page: `${B}/api/v2/search.json?page=2` }]));
  const r = await zendeskConnector({ oauth: oauth(), fetch }).actions.inbox.run(ctx(), { mine: true });
  assert.deepEqual(r.items.map((i) => i.id), ["7"]);
  assert.match(calls.find((c) => c.url.includes("search")).url, /per_page=100/);
});

test("newItems follows next_page, asks for 100 per page and keeps every ticket", async () => {
  const mk = (a, n) => Array.from({ length: n }, (_, i) => ({ ...ticket, id: a + i }));
  const { fetch, calls } = fake((url) => [200, url.includes("page=2") ? { results: mk(200, 10) } : { results: mk(1, 100), next_page: `${B}/api/v2/search.json?page=2` }]);
  const r = await zendeskConnector({ oauth: oauth(), fetch }).actions.newItems.run(ctx());
  assert.equal(r.items.length, 110);
  assert.match(calls[0].url, /per_page=100/);
});

test("search paging stops after 10 pages", async () => {
  const { fetch, calls } = fake(() => [200, { results: [ticket], next_page: `${B}/api/v2/search.json?page=2` }]);
  await zendeskConnector({ oauth: oauth(), fetch }).actions.newItems.run(ctx());
  assert.equal(calls.length, 10);
});

const page = (over) => ({ tickets: [], users: [], organizations: [], groups: [], after_cursor: "c1", after_url: `${B}/api/v2/incremental/tickets/cursor.json?cursor=c1`, end_of_stream: false, ...over });
const sample = { ...ticket, type: "problem", organization_id: 4, assignee_id: 1, group_id: 3, description: "private body", custom_fields: [{ id: 11, value: "fixed" }, { id: 12, value: null }] };

test("export reads from start time, keeps the feed fields and drops the ticket body", async () => {
  const { fetch, calls } = fake(() => [200, page({ tickets: [sample], users: [{ id: 1, name: "Ana", email: "a@example.test" }], organizations: [{ id: 4, name: "Acme Co", notes: "x" }], groups: [{ id: 3, name: "Tier 2" }], end_of_stream: true })]);
  const c = zendeskConnector({ oauth: oauth(), fetch });
  assert.equal(c.actions.export.kind, "read");
  assert.equal(c.actions.export.localOnly, true);
  const r = await c.actions.export.run(ctx(), { startTime: 1700000000 });
  assert.equal(calls[0].url, `${B}/api/v2/incremental/tickets/cursor.json?include=users,groups,organizations&start_time=1700000000`);
  assert.equal(calls[0].auth, "Bearer tok");
  assert.deepEqual(r, {
    tickets: [{ id: 7, subject: "Printer", status: "open", type: "problem", created_at: ticket.created_at, updated_at: ticket.updated_at, assignee_id: 1, group_id: 3, organization_id: 4,
      custom_fields: [{ id: 11, value: "fixed" }, { id: 12, value: null }] }],
    users: [{ id: 1, name: "Ana" }], organizations: [{ id: 4, name: "Acme Co" }], groups: [{ id: 3, name: "Tier 2" }], cursor: "c1", endOfStream: true,
  });
});

test("export resumes from a cursor, follows pages and stops at the page cap", async () => {
  let n = 0;
  const { fetch, calls } = fake(() => [200, page({ tickets: [{ ...ticket, id: ++n }], after_cursor: `c${n}` })]);
  const c = zendeskConnector({ oauth: oauth(), fetch });
  const r = await c.actions.export.run(ctx(), { cursor: "c0", maxPages: 3 });
  assert.equal(calls.length, 3);
  assert.match(calls[0].url, /cursor=c0$/);
  assert.match(calls[1].url, /cursor=c1$/);
  assert.deepEqual([r.tickets.length, r.cursor, r.endOfStream], [3, "c3", false]);
  assert.equal((await c.actions.export.run(ctx(), { cursor: "c3", maxPages: 99 })).tickets.length, 10);
  assert.equal(calls.length, 13);
});

test("export needs a start time or a clean cursor, and a 401 asks to sign in again", async () => {
  const c = zendeskConnector({ oauth: oauth(), fetch: fake(() => [401, {}]).fetch });
  for (const bad of [{}, { startTime: "abc" }, { startTime: -5 }, { cursor: "a&b" }, { cursor: 5 }]) await assert.rejects(c.actions.export.run(ctx(), bad), (e) => e.status === 400);
  await assert.rejects(c.actions.export.run(ctx(), { startTime: 1 }), (e) => e.status === 401);
});
