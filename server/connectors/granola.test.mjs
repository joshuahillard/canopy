import { test } from "node:test";
import assert from "node:assert/strict";
import { granolaConnector } from "./granola/index.mjs";
import { validate } from "./index.mjs";

function fake(reply) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, auth: init.headers.authorization });
    const [status, json] = reply(url);
    return { ok: status >= 200 && status < 300, status, json: async () => json };
  };
  return { fetch, calls };
}
const ctx = (store = new Map()) => ({ store, secrets: { get: async (k) => store.get(k) ?? null, set: async (k, v) => void store.set(k, v), remove: async (k) => void store.delete(k) } });
const open = () => ctx(new Map([["key", "grn_k"]]));
const NOW = Date.parse("2026-11-17T12:00:00Z");
const note = { id: "not_1", title: "Sync", owner: { name: "Ana", email: "a@x" }, created_at: "2026-11-17T10:00:00Z", updated_at: "2026-11-17T11:00:00Z" };

test("granola connector is valid and maps its key to GRANOLA_API_KEY", () => {
  const c = granolaConnector();
  assert.equal(validate(c), null);
  assert.deepEqual(c.env, { GRANOLA_API_KEY: "key" });
  assert.deepEqual([c.inbox, c.details, c.events], [{ action: "inbox", label: "Notes" }, "details", { note_created: { label: "New note", action: "newItems" } }]);
});

test("sign-in checks the key with a one-note list before saving it", async () => {
  const bad = fake(() => [401, {}]), x = ctx();
  await assert.rejects(granolaConnector({ fetch: bad.fetch }).signIn(x, { key: "grn_bad" }), /did not accept/);
  assert.equal(x.store.size, 0);
  const ok = fake(() => [200, { notes: [] }]), c = granolaConnector({ fetch: ok.fetch });
  await c.signIn(x, { key: " grn_good " });
  assert.equal(x.store.get("key"), "grn_good");
  assert.equal(ok.calls[0].url, "https://public-api.granola.ai/v1/notes?page_size=1");
  assert.equal(ok.calls[0].auth, "Bearer grn_good");
  assert.equal((await c.status(x)).signedIn, true);
  await c.signOut(x);
  assert.equal((await c.status(x)).signedIn, false);
  await assert.rejects(c.signIn(x, { key: "lin_x" }), /starts with grn_/);
});

test("with no key Granola reports it is not set up", async () => {
  const s = await granolaConnector().status(ctx());
  assert.equal(s.configured, false);
  assert.match(s.detail, /Granola > Settings > API/);
});

test("inbox lists notes updated in the last 7 days", async () => {
  const { fetch, calls } = fake(() => [200, { notes: [note], hasMore: false }]);
  const r = await granolaConnector({ fetch, now: () => NOW }).actions.inbox.run(open());
  assert.equal(calls[0].url, `https://public-api.granola.ai/v1/notes?updated_after=${encodeURIComponent("2026-11-10T12:00:00.000Z")}&page_size=30`);
  assert.deepEqual(r.items, [{ provider: "granola", kind: "granola", id: "not_1", number: 0, title: "Sync", url: "", state: "open", updatedAt: "2026-11-17T11:00:00Z", labels: [], assignees: [], draft: false, repo: "Granola", author: "Ana" }]);
});

test("newItems lists notes created in the last 24 hours as trigger items", async () => {
  const { fetch, calls } = fake(() => [200, { notes: [note] }]);
  const r = await granolaConnector({ fetch, now: () => NOW }).actions.newItems.run(open());
  assert.match(calls[0].url, /created_after=2026-11-16T12%3A00%3A00.000Z/);
  assert.deepEqual(r.items, [{ key: "not_1", title: "Sync", url: "", actor: "Ana", createdAt: "2026-11-17T10:00:00Z" }]);
});

test("details joins the summary, the Granola link and the transcript", async () => {
  const full = { ...note, web_url: "https://notes.granola.ai/d/1", summary_markdown: "Summary", transcript: [{ speaker: "Ana", text: "Hi" }, { speaker: { source: "microphone" }, text: "Yo" }] };
  const { fetch, calls } = fake(() => [200, full]);
  const d = await granolaConnector({ fetch }).actions.details.run(open(), { id: "not_1" });
  assert.match(calls[0].url, /\/notes\/not_1\?include=transcript$/);
  assert.deepEqual([d.body, d.url], ["Summary\n\n## Transcript\n\nAna: Hi\nmicrophone: Yo", "https://notes.granola.ai/d/1"]);
  assert.deepEqual([d.author, d.comments], ["Ana", []]);
  await assert.rejects(granolaConnector({ fetch }).actions.details.run(open(), { id: "a b" }), /id is required/);
});

test("details retries without the transcript when the admin turned it off", async () => {
  const { fetch, calls } = fake((url) => (url.includes("include=") ? [403, {}] : [200, { ...note, summary_markdown: "S", transcript: null }]));
  const d = await granolaConnector({ fetch }).actions.details.run(open(), { id: "not_1" });
  assert.equal(calls.length, 2);
  assert.match(d.body, /^S\n\nTranscripts are turned off by the workspace admin\.$/);
});

test("429 is a clear 429, and a network error never quotes the key", async () => {
  await assert.rejects(granolaConnector({ fetch: fake(() => [429, {}]).fetch }).actions.inbox.run(open()), (e) => e.status === 429 && /try again/.test(e.message));
  const boom = async () => { throw new TypeError('bad header "grn_SECRET"'); };
  await assert.rejects(granolaConnector({ fetch: boom }).signIn(ctx(), { key: "grn_SECRET" }), (e) => !e.message.includes("SECRET") && /reach Granola/.test(e.message));
  await assert.rejects(granolaConnector().actions.inbox.run(ctx()), /Connect Granola/);
});

test("details retries without the transcript when it is too large", async () => {
  const { fetch, calls } = fake((url) => (url.includes("include=") ? [413, {}] : [200, { ...note, summary_markdown: "S" }]));
  const d = await granolaConnector({ fetch }).actions.details.run(open(), { id: "not_1" });
  assert.equal(calls.length, 2);
  assert.match(d.body, /^S\n\nThe transcript is too large to show here\.$/);
});

test("newItems follows hasMore and cursor, bounded", async () => {
  const { fetch, calls } = fake((url) => [200, url.includes("cursor=c1") ? { notes: [{ ...note, id: "not_2" }], hasMore: false } : { notes: [note], hasMore: true, cursor: "c1" }]);
  const r = await granolaConnector({ fetch, now: () => NOW }).actions.newItems.run(open());
  assert.deepEqual(r.items.map((i) => i.key), ["not_1", "not_2"]);
  assert.match(calls[1].url, /created_after=2026-11-16T12%3A00%3A00.000Z&page_size=30&cursor=c1$/);
  const loop = fake(() => [200, { notes: [note], hasMore: true, cursor: "c" }]);
  await granolaConnector({ fetch: loop.fetch, now: () => NOW }).actions.newItems.run(open());
  assert.equal(loop.calls.length, 10);
});
