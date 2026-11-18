import { test } from "node:test";
import assert from "node:assert/strict";
import { googleConnector } from "./google/index.mjs";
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
const ctx = (config = { clientId: "cid" }) => ({ config });
const NOW = Date.parse("2026-11-17T15:00:00Z");
const h = (pairs) => ({ headers: Object.entries(pairs).map(([name, value]) => ({ name, value })) });
const b64 = (s) => Buffer.from(s).toString("base64url");
const msg = (id, from, subject, ms, extra = {}) => ({ id, threadId: "th1", internalDate: String(ms), payload: { ...h({ From: from, Subject: subject, ...extra }) } });
const make = (reply) => { const f = fake(reply); return { c: googleConnector({ oauth: oauth(), fetch: f.fetch, now: () => NOW }), calls: f.calls }; };

test("google connector is valid and declares its inbox and events", () => {
  const c = googleConnector({ oauth: oauth() });
  assert.equal(validate(c), null);
  assert.deepEqual(Object.keys(c.events), ["email_received", "meeting_ended"]);
  assert.equal(c.actions.draft.kind, "write");
});

test("status asks for admin settings, then reports the signed-in address", async () => {
  const { c } = make(() => [200, { emailAddress: "ana@example.com" }]);
  assert.deepEqual(await c.status(ctx({})), { installed: true, signedIn: false, configured: false, detail: "Ask your admin for Canopy's Google settings." });
  assert.deepEqual(await c.status(ctx()), { installed: true, signedIn: true, detail: "Signed in as ana@example.com" });
  await assert.rejects(c.signIn(ctx({})), /Ask your admin/);
});

test("inbox lists threads from the saved search and today's meetings", async () => {
  const { c, calls } = make((url) => url.includes("/threads?") ? [200, { threads: [{ id: "th1", snippet: "Ann&#39;s note &amp; more" }] }]
    : url.includes("/threads/th1") ? [200, { messages: [msg("m1", "Ann <a@x.com>", "Renewal", 1), { ...msg("m2", '"Bo Li" <b@x.com>', "Re: Renewal", NOW), labelIds: ["UNREAD"] }] }]
    : [200, { items: [
      { id: "ev1", summary: "Standup", htmlLink: "https://cal/ev1", start: { dateTime: "2026-11-17T16:00:00Z" }, end: { dateTime: "2026-11-17T16:30:00Z" }, updated: "2026-11-10T09:00:00Z", organizer: { email: "c@x.com" },
        location: "Room 1", hangoutLink: "https://meet/x", attendees: [{ email: "me@x.com", self: true }, { email: "a@x.com" }, { displayName: "Bo" }, { email: "room@x.com", resource: true }] },
      { id: "ev2", summary: "Offsite", start: { date: "2026-11-17" }, end: { date: "2026-11-18" }, conferenceData: { entryPoints: [{ entryPointType: "phone", uri: "tel:1" }, { entryPointType: "video", uri: "https://zoom/y" }] } },
    ] }]);
  const r = await c.actions.inbox.run(ctx({ clientId: "cid", gmailQuery: "label:vip" }));
  assert.match(decodeURIComponent(calls[0].url), /threads\?maxResults=20&q=label:vip$/);
  assert.equal(calls[0].auth, "Bearer tok");
  const base = { provider: "google", kind: "google", number: 0, state: "open", labels: [], assignees: [], draft: false };
  assert.deepEqual(r.items, [
    { ...base, id: "t:th1", title: "Renewal", url: "https://mail.google.com/mail/u/0/#all/th1", updatedAt: new Date(NOW).toISOString(), repo: "Gmail", author: "Bo Li",
      mail: { from: "Bo Li", snippet: "Ann's note & more", messages: 2, unread: true } },
    { ...base, id: "e:ev1", title: "Standup", url: "https://cal/ev1", updatedAt: "2026-11-10T09:00:00Z", repo: "Calendar", author: "c@x.com",
      meeting: { start: "2026-11-17T16:00:00Z", end: "2026-11-17T16:30:00Z", allDay: false, attendees: ["a@x.com", "Bo"], location: "Room 1", joinUrl: "https://meet/x" } },
    { ...base, id: "e:ev2", title: "Offsite", url: "", updatedAt: "", repo: "Calendar", author: "",
      meeting: { start: "2026-11-17", end: "2026-11-18", allDay: true, attendees: [], location: "", joinUrl: "https://zoom/y" } },
  ]);
});

test("details read a thread's plain text and a meeting's description", async () => {
  const part = (s) => ({ mimeType: "multipart/alternative", parts: [{ mimeType: "text/html", body: { data: b64("<b>x</b>") } }, { mimeType: "text/plain", body: { data: b64(s) } }] });
  const { c } = make((url) => url.includes("/threads/") ? [200, { messages: [
    { ...msg("m1", "Ann <a@x.com>", "Hi", 1), payload: { ...h({ From: "Ann <a@x.com>" }), ...part("first") } },
    { ...msg("m2", "Bo <b@x.com>", "Re", 2), payload: { ...h({ From: "Bo <b@x.com>" }), ...part("second") } },
  ] }] : [200, { description: "Agenda", location: "Room 1", attendees: [{ email: "a@x.com" }, { displayName: "Bo" }], htmlLink: "https://cal/ev1" }]);
  const t = await c.actions.details.run(ctx(), { id: "t:th1" });
  assert.deepEqual([t.body, t.author, t.comments.map((m) => [m.author, m.body])], ["first", "Ann", [["Bo", "second"]]]);
  const e = await c.actions.details.run(ctx(), { id: "e:ev1" });
  assert.equal(e.body, "Agenda\n\nWhere: Room 1\n\nAttendees: a@x.com, Bo");
  await assert.rejects(c.actions.details.run(ctx(), { id: "t:../x" }), /id is required/);
});

test("a reply draft threads under the last message and never sends", async () => {
  const { c, calls } = make((url) => url.includes("/threads/") ? [200, { messages: [msg("m1", "Ann <a@x.com>", "Renewal", 1, { "Message-ID": "<abc@x>" })] }] : [200, { message: { id: "d1" } }]);
  const r = await c.actions.draft.run(ctx(), { id: "t:th1", body: "Thanks, Ann" });
  const post = calls.at(-1);
  assert.equal(post.url, "https://gmail.googleapis.com/gmail/v1/users/me/drafts");
  assert.equal(post.body.message.threadId, "th1");
  const raw = Buffer.from(post.body.message.raw, "base64url").toString();
  assert.equal(raw, "To: Ann <a@x.com>\r\nSubject: Re: Renewal\r\nIn-Reply-To: <abc@x>\r\nReferences: <abc@x>\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\nThanks, Ann");
  assert.match(r.url, /#drafts\?compose=d1$/);
  assert.ok(!calls.some((x) => x.url.includes("/send")));
});

test("a new draft encodes a non-ASCII subject and rejects header injection", async () => {
  const { c, calls } = make(() => [200, { message: { id: "d2" } }]);
  await c.actions.draft.run(ctx(), { to: "b@x.com", subject: "Café", body: "Hi" });
  assert.match(Buffer.from(calls[0].body.message.raw, "base64url").toString(), /^To: b@x\.com\r\nSubject: =\?UTF-8\?B\?Q2Fmw6k=\?=\r\n/);
  await assert.rejects(c.actions.draft.run(ctx(), { to: "b@x.com\r\nBcc: z@x.com", body: "Hi" }), /line break/);
  await assert.rejects(c.actions.draft.run(ctx(), { body: "Hi" }), /Who is the draft to/);
  await assert.rejects(c.actions.draft.run(ctx(), { to: "b@x.com", body: " " }), /empty/);
});

test("triggers: new email from the last day and meetings that already ended", async () => {
  const { c, calls } = make((url) => url.includes("/messages?") ? [200, { messages: [{ id: "m9" }] }]
    : url.includes("/messages/m9") ? [200, msg("m9", "Ann <a@x.com>", "Ping", NOW)]
    : [200, { items: [
      { id: "done", summary: "Review", htmlLink: "https://cal/done", end: { dateTime: "2026-11-17T14:30:00Z" }, organizer: { displayName: "Cy" } },
      { id: "later", summary: "Later", end: { dateTime: "2026-11-17T15:30:00Z" } },
      { id: "allday", summary: "Holiday", end: { date: "2026-11-18" } },
    ] }]);
  const mail = await c.actions.newEmail.run(ctx());
  assert.match(decodeURIComponent(calls[0].url), /q=\(in:inbox is:unread newer_than:7d\) newer_than:1d$/);
  assert.deepEqual(mail.items, [{ key: "m9", title: "Ping", url: "https://mail.google.com/mail/u/0/#all/th1", actor: "Ann", createdAt: new Date(NOW).toISOString() }]);
  const met = await c.actions.endedMeetings.run(ctx());
  assert.deepEqual(met.items, [{ key: "done", title: "Review", url: "https://cal/done", actor: "Cy", createdAt: "2026-11-17T14:30:00.000Z" }]);
});

test("Google errors map to plain messages", async () => {
  for (const [status, re] of [[401, /Sign in to Google again/], [429, /rate limited/], [404, /did not return/], [500, /boom/]]) {
    const { c } = make(() => [status, { error: { message: "boom" } }]);
    await assert.rejects(c.actions.details.run(ctx(), { id: "e:ev1" }), re);
  }
});

test("details fall back to tag-stripped text for an HTML-only email", async () => {
  const html = { mimeType: "text/html", body: { data: b64("<style>p{}</style><p>Hi&nbsp;Ann &amp; Bo</p><br>Bye &lt;3 &#20320;&#x597D; &#x1F44B;") } };
  const { c } = make(() => [200, { messages: [{ ...msg("m1", "Ann <a@x.com>", "Hi", 1), payload: { ...h({ From: "Ann <a@x.com>" }), mimeType: "multipart/alternative", parts: [html] } }] }]);
  assert.equal((await c.actions.details.run(ctx(), { id: "t:th1" })).body, "Hi Ann & Bo\nBye <3 你好 👋");
});

test("newEmail follows nextPageToken up to 100 messages", async () => {
  const ids = (p) => Array.from({ length: 20 }, (_, i) => ({ id: `p${p}m${i}` }));
  const { c, calls } = make((url) => {
    if (url.includes("/messages?")) { const p = /pageToken=(\d+)/.exec(url)?.[1] ?? "0"; return [200, { messages: ids(p), nextPageToken: String(Number(p) + 1) }]; }
    return [200, msg(url.split("/messages/")[1].split("?")[0], "Ann <a@x.com>", "S", NOW)];
  });
  const r = await c.actions.newEmail.run(ctx());
  assert.equal(r.items.length, 100);
  assert.equal(calls.filter((x) => x.url.includes("/messages?")).length, 5);
});
