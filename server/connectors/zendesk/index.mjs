// Zendesk through the signed-in person's OAuth token (public PKCE client). Subdomain and client id come from canopy.json.
import { fail as bad } from "../../http.mjs";
import { oauthClient } from "../oauth.mjs";

const SUB = /^[a-z0-9][a-z0-9-]{0,62}$/;
const AGAIN = "Sign in to Zendesk again in Settings > Connections.";
const ASK = "Ask your admin for Canopy's Zendesk settings.";
const idOk = (v) => (typeof v === "string" || typeof v === "number") && /^\d{1,15}$/.test(String(v).trim());

const zendeskOauth = oauthClient({
  id: "zendesk", name: "Zendesk", scopes: ["read", "write"],
  authorizeUrl: (c) => `https://${c.subdomain}.zendesk.com/oauth/authorizations/new`,
  tokenUrl: (c) => `https://${c.subdomain}.zendesk.com/oauth/tokens`,
});

export function zendeskConnector({ fetch = globalThis.fetch, oauth = zendeskOauth } = {}) {
  const cfg = (ctx) => ctx.config ?? {};
  const configured = (ctx) => SUB.test(String(cfg(ctx).subdomain ?? "")) && !!cfg(ctx).clientId;
  const need = (ctx) => configured(ctx) || Promise.reject(bad(400, ASK));
  const base = (ctx) => `https://${cfg(ctx).subdomain}.zendesk.com`;

  async function api(ctx, path, init = {}) {
    await need(ctx);
    const token = await oauth.accessToken(ctx);
    // fetch errors can quote headers, so they never pass through.
    const r = await fetch(`${base(ctx)}/api/v2${path}`, {
      ...init, headers: { authorization: `Bearer ${token}`, ...(init.body && { "content-type": "application/json" }) }, signal: AbortSignal.timeout(20_000),
    }).catch(() => Promise.reject(bad(502, "Could not reach Zendesk.")));
    if (r.status === 401) throw bad(401, AGAIN);
    if (r.status === 429) throw bad(429, "Zendesk rate limited this request, try again in a minute.");
    const body = await r.json().catch(() => ({}));
    if (r.status === 404) throw bad(404, "Zendesk did not return that ticket.");
    if (!r.ok) throw bad(502, body.error?.message ?? body.description ?? `Zendesk answered ${r.status}`);
    return body;
  }

  const toItem = (ctx, t, b = {}) => ({
    provider: "zendesk", kind: "zendesk", id: String(t.id), number: t.id, title: t.subject || "(no subject)", url: `${base(ctx)}/agent/tickets/${t.id}`,
    state: t.status ?? "open", updatedAt: t.updated_at ?? "", labels: [], assignees: [], draft: false,
    repo: (b.groups ?? []).find((g) => g.id === t.group_id)?.name ?? "Zendesk", author: usersOf(b).get(t.requester_id) ?? "",
  });
  const usersOf = (b) => new Map((b.users ?? []).map((u) => [u.id, u.name]));
  const SEARCH = "/search.json?sort_order=desc&per_page=100&query=";
  // Follows next_page, at most 10 pages (Zendesk search stops at 1000 results). `enough` ends the walk early.
  async function search(ctx, path, enough = () => false) {
    const out = { results: [], users: [], groups: [] };
    for (let i = 0; path && i < 10; i++) {
      const b = await api(ctx, path);
      for (const k of Object.keys(out)) out[k].push(...(b[k] ?? []));
      path = b.next_page && !enough(out.results) ? b.next_page.replace(/^https?:\/\/[^/]+\/api\/v2/, "") : null;
    }
    return out;
  }

  return {
    id: "zendesk", name: "Zendesk", icon: "zendesk", group: "Tools", auth: "oauth", fields: [],
    adminFields: [
      { key: "subdomain", label: "Subdomain", type: "text", required: true },
      { key: "clientId", label: "Client ID", type: "text", required: true },
      { key: "redirectPort", label: "Redirect port", type: "number", required: true },
    ],
    inbox: { action: "inbox", label: "Tickets" }, details: "details",
    events: { ticket_created: { label: "New ticket", action: "newItems" } },

    async status(ctx) {
      if (!configured(ctx)) return { installed: true, signedIn: false, configured: false, detail: ASK };
      if (!(await oauth.signedIn(ctx))) return { installed: true, signedIn: false, detail: "Sign in to Zendesk in Settings > Connections." };
      try { return { installed: true, signedIn: true, detail: `Signed in as ${(await api(ctx, "/users/me")).user.name}` }; }
      catch (err) { return { installed: true, signedIn: false, detail: err.message, ...(err.status !== 401 && { failed: true }) }; }
    },
    async signIn(ctx) { await need(ctx); await oauth.signIn(ctx); },
    signOut: (ctx) => oauth.signOut(ctx),

    actions: {
      inbox: {
        kind: "read", label: "Find tickets",
        async run(ctx, { mine = true, state } = {}) {
          const q = encodeURIComponent(state === "all" ? "type:ticket" : "type:ticket status<solved");
          let me, groups;
          if (mine) {
            me = (await api(ctx, "/users/me")).user.id;
            groups = new Set(((await api(ctx, `/users/${me}/groups`)).groups ?? []).map((g) => g.id));
          }
          const isMine = (t) => t.assignee_id === me || groups.has(t.group_id);
          const b = await search(ctx, `${SEARCH}${q}&sort_by=updated_at&include=tickets(users,groups)`, mine ? (r) => r.filter(isMine).length >= 40 : (r) => r.length >= 40);
          const rows = mine ? b.results.filter(isMine) : b.results;
          return { items: rows.slice(0, 40).map((t) => toItem(ctx, t, b)) };
        },
      },
      details: {
        kind: "read", label: "Ticket details",
        async run(ctx, { id } = {}) {
          if (!idOk(id)) throw bad(400, "id is required");
          const n = String(id).trim();
          const [t, c] = await Promise.all([api(ctx, `/tickets/${n}.json`), api(ctx, `/tickets/${n}/comments.json?include=users`)]);
          const names = usersOf(c), body = t.ticket.description ?? "";
          const rows = (c.comments ?? []).slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
          const first = rows[0];
          const comments = (first && first.body === body ? rows.slice(1) : rows).map((m) => ({
            id: String(m.id), author: names.get(m.author_id) ?? "", authorAvatarUrl: "", body: `${m.public === false ? "(internal) " : ""}${m.body ?? ""}`,
            createdAt: m.created_at ?? "", url: "", replies: [],
          }));
          return { body, author: first ? names.get(first.author_id) ?? "" : "", authorAvatarUrl: "", comments };
        },
      },
      comment: {
        kind: "write", label: "Post a comment",
        // An internal note by default; a public reply emails the requester, so it needs its own confirmation.
        async run(ctx, { id, body, public: pub = false, confirmPublic } = {}) {
          if (!idOk(id)) throw bad(400, "id is required");
          if (typeof body !== "string" || !body.trim()) throw bad(400, "The comment is empty.");
          if (pub === true && confirmPublic !== true) throw bad(400, "A public reply emails the requester. Confirm it separately.");
          const n = String(id).trim();
          await api(ctx, `/tickets/${n}.json`, { method: "PUT", body: JSON.stringify({ ticket: { comment: { body: body.trim(), public: pub === true } } }) });
          return { url: `${base(ctx)}/agent/tickets/${n}`, public: pub === true };
        },
      },
      export: {
        kind: "read", label: "Export changed tickets", localOnly: true,
        // Incremental export for the support folder feed: tickets changed since a start time or cursor, at most `maxPages` pages (1000 tickets each).
        async run(ctx, { startTime, cursor, maxPages = 5 } = {}) {
          const st = Number(startTime);
          if (cursor !== undefined && (typeof cursor !== "string" || !/^[A-Za-z0-9_=+/.-]{1,512}$/.test(cursor))) throw bad(400, "cursor is malformed");
          if (cursor === undefined && !(Number.isInteger(st) && st > 0)) throw bad(400, "startTime (unix seconds) or cursor is required");
          const cap = Math.min(Math.max(Math.trunc(Number(maxPages)) || 1, 1), 10);
          const out = { tickets: [], users: [], organizations: [], groups: [] };
          let path = `/incremental/tickets/cursor.json?include=users,groups,organizations&${cursor !== undefined ? `cursor=${encodeURIComponent(cursor)}` : `start_time=${st}`}`;
          let next = cursor ?? null, end = false;
          for (let i = 0; i < cap && !end; i++) {
            const b = await api(ctx, path);
            out.tickets.push(...(b.tickets ?? []).map((t) => ({
              id: t.id, subject: t.subject ?? "", status: t.status, type: t.type ?? null, created_at: t.created_at, updated_at: t.updated_at,
              assignee_id: t.assignee_id ?? null, group_id: t.group_id ?? null, organization_id: t.organization_id ?? null,
              custom_fields: (t.custom_fields ?? []).map((f) => ({ id: f.id, value: f.value ?? null })),
            })));
            out.users.push(...(b.users ?? []).map((u) => ({ id: u.id, name: u.name })));
            out.organizations.push(...(b.organizations ?? []).map((o) => ({ id: o.id, name: o.name })));
            out.groups.push(...(b.groups ?? []).map((g) => ({ id: g.id, name: g.name })));
            next = b.after_cursor ?? next;
            end = b.end_of_stream === true || !b.after_url;
            if (!end) path = `/incremental/tickets/cursor.json?include=users,groups,organizations&cursor=${encodeURIComponent(b.after_cursor)}`;
          }
          return { ...out, cursor: next, endOfStream: end };
        },
      },
      newItems: {
        kind: "read", label: "New tickets",
        async run(ctx) {
          const b = await search(ctx, `${SEARCH}${encodeURIComponent("type:ticket created>24hours")}&sort_by=created_at&include=tickets(users)`);
          const names = usersOf(b);
          return { items: b.results.map((t) => ({
            key: String(t.id), title: t.subject || "(no subject)", url: `${base(ctx)}/agent/tickets/${t.id}`,
            ...(names.get(t.requester_id) && { actor: names.get(t.requester_id) }), createdAt: t.created_at ?? "",
          })) };
        },
      },
    },
  };
}

export default zendeskConnector();
