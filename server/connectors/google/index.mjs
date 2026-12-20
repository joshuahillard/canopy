// Gmail and Google Calendar through the signed-in person's OAuth token (Desktop client). Client id and secret come from canopy.json.
import { fail as bad } from "../../http.mjs";
import { oauthClient } from "../oauth.mjs";

const AGAIN = "Sign in to Google again in Settings > Connections.";
const ASK = "Ask your admin for Canopy's Google settings.";
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const CAL = "https://www.googleapis.com/calendar/v3/calendars/primary";
const DAY = 86_400_000;
const ID = /^[A-Za-z0-9_-]{1,200}$/;

const googleOauth = oauthClient({
  id: "google", name: "Google",
  authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth", tokenUrl: "https://oauth2.googleapis.com/token",
  scopes: ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.compose", "https://www.googleapis.com/auth/calendar.readonly"],
  // offline + consent is what makes Google return a refresh token.
  authParams: { access_type: "offline", prompt: "consent" },
});

const header = (m, name) => m?.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
const who = (from) => from.replace(/\s*<[^>]*>\s*$/, "").replace(/^"|"$/g, "") || from;
const iso = (ms) => (ms ? new Date(Number(ms)).toISOString() : "");
// Gmail snippets arrive HTML-escaped.
const unescape = (s = "") => s.replace(/&(amp|lt|gt|quot|nbsp|#x[0-9a-f]+|#\d+);/gi, (m, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " " })[e.toLowerCase()]
  ?? (() => { try { return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))); } catch { return m; } })());
// The first part of a mime type, depth first.
const part = (p, type) => (p?.mimeType === type && p.body?.data ? Buffer.from(p.body.data, "base64url").toString("utf8") : (p?.parts ?? []).map((x) => part(x, type)).find(Boolean) ?? "");
// Plain text wins; an HTML-only body loses its tags.
const strip = (h) => unescape(h.replace(/<(style|script)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>|<\/(p|div|tr|li)>/gi, "\n").replace(/<[^>]*>/g, "")).replace(/\n\s*\n+/g, "\n").trim();
const text = (p) => part(p, "text/plain") || strip(part(p, "text/html"));
const threadUrl = (id) => `https://mail.google.com/mail/u/0/#all/${id}`;
const parse = (id) => {
  const [, kind, raw] = /^([te]):(.+)$/.exec(String(id ?? "")) ?? [];
  if (!kind || !ID.test(raw)) throw bad(400, "id is required");
  return { kind, raw };
};
// Header values can not carry a line break, and a non-ASCII subject is RFC 2047 encoded.
const line = (v, what) => { if (/[\r\n]/.test(v)) throw bad(400, `The ${what} line can not contain a line break.`); return v; };
const word = (v) => (/^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v).toString("base64")}?=`);

export function googleConnector({ fetch = globalThis.fetch, oauth = googleOauth, now = Date.now } = {}) {
  const configured = (ctx) => !!ctx.config?.clientId;
  const need = (ctx) => { if (!configured(ctx)) throw bad(400, ASK); };

  async function api(ctx, url, init = {}) {
    need(ctx);
    const token = await oauth.accessToken(ctx);
    // fetch errors can quote headers, so they never pass through.
    const r = await fetch(url, {
      ...init, headers: { authorization: `Bearer ${token}`, ...(init.body && { "content-type": "application/json" }) }, signal: AbortSignal.timeout(20_000),
    }).catch(() => Promise.reject(bad(502, "Could not reach Google.")));
    if (r.status === 401) throw bad(401, AGAIN);
    if (r.status === 429) throw bad(429, "Google rate limited this request, try again in a minute.");
    const body = await r.json().catch(() => ({}));
    if (r.status === 404) throw bad(404, "Google did not return that item.");
    if (!r.ok) throw bad(502, body.error?.message ?? `Google answered ${r.status}`);
    return body;
  }

  const query = (ctx) => ctx.config.gmailQuery || "in:inbox is:unread newer_than:7d";
  const META = "format=metadata&metadataHeaders=Subject&metadataHeaders=From";
  const thread = (ctx, id, fmt = META) => api(ctx, `${GMAIL}/threads/${id}?${fmt}`);
  const events = (ctx, from, to) => api(ctx, `${CAL}/events?singleEvents=true&orderBy=startTime&maxResults=50&timeMin=${new Date(from).toISOString()}&timeMax=${new Date(to).toISOString()}`);
  const base = { number: 0, labels: [], assignees: [], draft: false };

  return {
    id: "google", name: "Google", icon: "google", group: "Tools", auth: "oauth", fields: [],
    adminFields: [
      { key: "clientId", label: "Client ID", type: "text", required: true },
      { key: "clientSecret", label: "Client secret", type: "secret" },
      { key: "redirectPort", label: "Redirect port", type: "number", required: true },
      { key: "gmailQuery", label: "Gmail search", type: "text" },
    ],
    inbox: { action: "inbox", label: "Mail and meetings" }, details: "details",
    events: {
      email_received: { label: "New email", action: "newEmail" },
      meeting_ended: { label: "Meeting ended", action: "endedMeetings" },
    },

    async status(ctx) {
      if (!configured(ctx)) return { installed: true, signedIn: false, configured: false, detail: ASK };
      if (!(await oauth.signedIn(ctx))) return { installed: true, signedIn: false, detail: "Sign in to Google in Settings > Connections." };
      try { return { installed: true, signedIn: true, detail: `Signed in as ${(await api(ctx, `${GMAIL}/profile`)).emailAddress}` }; }
      catch (err) { return { installed: true, signedIn: false, detail: err.message, ...(err.status !== 401 && { failed: true }) }; }
    },
    async signIn(ctx) { need(ctx); await oauth.signIn(ctx); },
    signOut: (ctx) => oauth.signOut(ctx),

    actions: {
      inbox: {
        kind: "read", label: "Find mail and meetings",
        async run(ctx) {
          const day = new Date(now()); day.setHours(0, 0, 0, 0);
          const [list, cal] = await Promise.all([api(ctx, `${GMAIL}/threads?maxResults=20&q=${encodeURIComponent(query(ctx))}`), events(ctx, day, day.getTime() + DAY)]);
          const listed = list.threads ?? [];
          const threads = await Promise.all(listed.map((t) => thread(ctx, t.id)));
          const mail = threads.map((t, i) => {
            const msgs = t.messages ?? [], last = msgs.at(-1), id = listed[i].id, from = who(header(last, "From"));
            return { ...base, provider: "google", kind: "google", id: `t:${id}`, title: header(msgs[0], "Subject") || "(no subject)", url: threadUrl(id),
              state: "open", updatedAt: iso(last?.internalDate), repo: "Gmail", author: from,
              mail: { from, snippet: unescape(listed[i].snippet), messages: msgs.length, unread: msgs.some((m) => m.labelIds?.includes("UNREAD")) } };
          });
          // updatedAt stays the event's real last change, since the Inbox shows it as "Updated".
          const meetings = (cal.items ?? []).map((e) => ({ ...base, provider: "google", kind: "google", id: `e:${e.id}`, title: e.summary || "(no title)", url: e.htmlLink ?? "",
            state: "open", updatedAt: e.updated ?? "", repo: "Calendar", author: e.organizer?.displayName ?? e.organizer?.email ?? "",
            meeting: {
              start: e.start?.dateTime ?? e.start?.date ?? "", end: e.end?.dateTime ?? e.end?.date ?? "", allDay: !e.start?.dateTime,
              attendees: (e.attendees ?? []).filter((a) => !a.self && !a.resource).map((a) => a.displayName || a.email),
              location: e.location ?? "", joinUrl: e.hangoutLink ?? e.conferenceData?.entryPoints?.find((x) => x.entryPointType === "video")?.uri ?? "",
            } }));
          return { items: [...mail, ...meetings] };
        },
      },
      details: {
        kind: "read", label: "Email or meeting details",
        async run(ctx, { id } = {}) {
          const { kind, raw } = parse(id);
          if (kind === "e") {
            const e = await api(ctx, `${CAL}/events/${raw}`);
            const people = (e.attendees ?? []).map((a) => a.displayName || a.email).join(", ");
            const body = [e.description, e.location && `Where: ${e.location}`, people && `Attendees: ${people}`].filter(Boolean).join("\n\n");
            return { body, author: e.organizer?.displayName ?? e.organizer?.email ?? "", authorAvatarUrl: "", comments: [], url: e.htmlLink ?? "" };
          }
          const [first, ...rest] = (await thread(ctx, raw, "format=full")).messages ?? [];
          return {
            body: text(first?.payload), author: who(header(first, "From")), authorAvatarUrl: "", url: threadUrl(raw),
            comments: rest.map((m) => ({ id: m.id, author: who(header(m, "From")), authorAvatarUrl: "", body: text(m.payload), createdAt: iso(m.internalDate), url: "", replies: [] })),
          };
        },
      },
      draft: {
        kind: "write", label: "Save a Gmail draft",
        // A draft only; Canopy never sends mail. With a thread id it drafts a reply in that thread.
        async run(ctx, { id, to, subject, body } = {}) {
          if (typeof body !== "string" || !body.trim()) throw bad(400, "The draft is empty.");
          let head = { To: to ?? "", Subject: subject ?? "" }, threadId;
          if (id) {
            threadId = parse(id).raw;
            const last = ((await thread(ctx, threadId, "format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Reply-To&metadataHeaders=Message-ID")).messages ?? []).at(-1);
            const s = header(last, "Subject"), mid = header(last, "Message-ID");
            head = { To: to || header(last, "Reply-To") || header(last, "From"), Subject: subject || (/^re:/i.test(s) ? s : `Re: ${s}`), ...(mid && { "In-Reply-To": mid, References: mid }) };
          }
          if (!head.To) throw bad(400, "Who is the draft to?");
          const lines = Object.entries(head).map(([k, v]) => `${k}: ${k === "Subject" ? word(line(v, k)) : line(v, k)}`);
          const raw = Buffer.from([...lines, "Content-Type: text/plain; charset=UTF-8", "", body].join("\r\n")).toString("base64url");
          const d = await api(ctx, `${GMAIL}/drafts`, { method: "POST", body: JSON.stringify({ message: { raw, ...(threadId && { threadId }) } }) });
          return { url: `https://mail.google.com/mail/u/0/#drafts?compose=${d.message?.id ?? ""}` };
        },
      },
      newEmail: {
        kind: "read", label: "New email",
        async run(ctx) {
          const q = encodeURIComponent(`(${query(ctx)}) newer_than:1d`), listed = [];
          // Bounded at 5 pages of 20 messages.
          for (let page = "", i = 0; i < 5; i++) {
            const list = await api(ctx, `${GMAIL}/messages?maxResults=20&q=${q}${page && `&pageToken=${page}`}`);
            listed.push(...(list.messages ?? []));
            if (!(page = list.nextPageToken)) break;
          }
          const msgs = await Promise.all(listed.map((m) => api(ctx, `${GMAIL}/messages/${m.id}?${META}`)));
          return { items: msgs.map((m) => ({ key: m.id, title: header(m, "Subject") || "(no subject)", url: threadUrl(m.threadId),
            ...(header(m, "From") && { actor: who(header(m, "From")) }), createdAt: iso(m.internalDate) })) };
        },
      },
      endedMeetings: {
        kind: "read", label: "Meetings that ended",
        async run(ctx) {
          const t = now();
          const cal = await events(ctx, t - DAY, t);
          const ended = (cal.items ?? []).filter((e) => e.end?.dateTime && Date.parse(e.end.dateTime) <= t);
          return { items: ended.map((e) => ({ key: e.id, title: e.summary || "(no title)", url: e.htmlLink ?? "",
            ...(e.organizer && { actor: e.organizer.displayName ?? e.organizer.email }), createdAt: new Date(e.end.dateTime).toISOString() })) };
        },
      },
    },
  };
}

export default googleConnector();
