// Linear through each person's own personal API key, kept in the OS keychain. Linear's rate limit is per user,
// so every key has its own quota. Each device keeps its own key, and chats a device starts get that key as LINEAR_API_KEY.
import { fail as bad } from "../../http.mjs";

const API = "https://api.linear.app/graphql";
const PERSON = "name displayName avatarUrl";
const ISSUE = `id identifier number title url createdAt updatedAt state { name type } team { id key name } project { id name } labels { nodes { name color } } assignee { ${PERSON} } creator { ${PERSON} }`;
const LIMIT = 40;
const validId = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,127}$/.test(v.trim());
const nameOf = (p) => p?.displayName || p?.name || "";

function toItem(n) {
  const team = n.team ?? {};
  return {
    provider: "linear", kind: "linear", id: n.id, identifier: n.identifier ?? "", number: n.number ?? 0, title: n.title ?? "", url: n.url ?? "",
    state: n.state?.name ?? "Open", stateType: n.state?.type ?? "", createdAt: n.createdAt ?? "", updatedAt: n.updatedAt ?? "",
    labels: (n.labels?.nodes ?? []).map((l) => ({ name: l.name, color: (l.color ?? "").replace(/^#/, "") })),
    assignees: nameOf(n.assignee) ? [{ login: nameOf(n.assignee), avatarUrl: n.assignee.avatarUrl ?? "" }] : [],
    draft: false, repo: team.name ?? team.key ?? "", teamId: team.id ?? "", teamName: team.name ?? team.key ?? "",
    projectId: n.project?.id ?? "", projectName: n.project?.name ?? "", author: nameOf(n.creator), authorName: n.creator?.name ?? "",
  };
}

// Replies of replies sit under the top-level comment, oldest first.
function nest(nodes) {
  const rows = nodes.filter((n) => n.id).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const parent = new Map(rows.filter((n) => n.parent?.id && rows.some((r) => r.id === n.parent.id)).map((n) => [n.id, n.parent.id]));
  const root = (id) => { const seen = new Set(); while (parent.has(id) && !seen.has(id)) { seen.add(id); id = parent.get(id); } return id; };
  const mapped = new Map(rows.map((n) => [n.id, { id: n.id, author: nameOf(n.user), authorAvatarUrl: n.user?.avatarUrl ?? "", body: n.body ?? "", createdAt: n.createdAt ?? "", url: n.url ?? "", replies: [] }]));
  const top = [];
  for (const n of rows) { const r = root(n.id); (r === n.id ? top : mapped.get(r).replies).push(mapped.get(n.id)); }
  return top;
}

export function linearConnector({ fetch = globalThis.fetch } = {}) {
  async function gql(key, query, variables) {
    // fetch errors can quote the header value, so they never pass through.
    const r = await fetch(API, {
      method: "POST", headers: { authorization: key, "content-type": "application/json" },
      body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(20_000),
    }).catch(() => Promise.reject(bad(502, "Could not reach Linear.")));
    const body = await r.json().catch(() => ({}));
    if (r.status === 401 || body.errors?.some((e) => e.extensions?.type === "authentication error")) throw bad(401, "Linear did not accept this API key.");
    if (!r.ok || body.errors) throw Object.assign(bad(502, body.errors?.[0]?.message ?? `Linear answered ${r.status}`), { graphql: !!body.errors?.length, rateLimited: !!body.errors?.some((e) => e.extensions?.code === "RATELIMITED") });
    return body.data;
  }
  const keyOf = async (ctx) => (await ctx.secrets.get("key")) || null;
  const needKey = async (ctx) => (await keyOf(ctx)) ?? Promise.reject(bad(401, "Connect Linear in Settings > Connections."));
  const whoami = async (key) => (await gql(key, "{ viewer { name email } }")).viewer;

  return {
    id: "linear", name: "Linear", icon: "linear", group: "Tools", auth: "token", perDevice: true,
    fields: [{ key: "key", label: "Personal API key", type: "secret" }],
    env: { LINEAR_API_KEY: "key" },

    async status(ctx) {
      const key = await keyOf(ctx);
      if (!key) return { installed: true, signedIn: false, configured: false, detail: "Paste a personal API key from Linear > Settings > Security & access" };
      try { const v = await whoami(key); return { installed: true, signedIn: true, detail: `Signed in as ${v.name}` }; }
      catch (err) { return { installed: true, signedIn: false, detail: err.message, ...(err.status !== 401 && { failed: true }) }; }
    },
    async signIn(ctx, { key } = {}) {
      key = typeof key === "string" ? key.trim() : "";
      if (!/^lin_api_[A-Za-z0-9]+$/.test(key)) throw bad(400, "That is not a Linear personal API key. It starts with lin_api_.");
      await whoami(key);
      await ctx.secrets.set("key", key);
    },
    async signOut(ctx) {
      // remove() is also false when there was no key, so only a key that is still there is a failure.
      if (!(await ctx.secrets.remove("key")) && (await keyOf(ctx))) throw bad(500, "Could not remove the Linear key from the OS keychain.");
    },

    actions: {
      teams: {
        kind: "read", label: "List teams",
        async run(ctx) {
          const d = await gql(await needKey(ctx), "{ teams(first: 50) { nodes { id key name } } }");
          return { teams: d.teams.nodes.filter((t) => t.id).map((t) => ({ id: t.id, key: t.key ?? "", name: t.name || t.key || "" })) };
        },
      },
      issues: {
        kind: "read", label: "Find issues",
        // An identifier like ENG-12 finds that issue; other text searches; nothing lists issues by the filters.
        async run(ctx, { state = "open", mine = true, teamIds, query } = {}) {
          const key = await needKey(ctx);
          const q = typeof query === "string" ? query.trim() : "";
          if (/^[A-Za-z][A-Za-z0-9]*-\d+$/.test(q)) {
            const d = await gql(key, `query($id: String!) { issue(id: $id) { ${ISSUE} } }`, { id: q.toUpperCase() }).catch((err) => (err.graphql && !err.rateLimited ? { issue: null } : Promise.reject(err)));
            return { issues: d.issue ? [toItem(d.issue)] : [] };
          }
          if (q) return { issues: (await gql(key, `query($q: String!) { searchIssues(term: $q, first: ${LIMIT}) { nodes { ${ISSUE} } } }`, { q })).searchIssues.nodes.map(toItem) };
          const ids = (Array.isArray(teamIds) ? teamIds : []).map((t) => String(t).trim()).filter(Boolean);
          const filter = {
            ...(mine && { assignee: { isMe: { eq: true } } }),
            ...(ids.length && { team: { id: { in: ids } } }),
            ...(state !== "all" && { state: { type: { nin: ["completed", "canceled"] } } }),
          };
          const d = await gql(key, `query($first: Int!, $filter: IssueFilter) { issues(first: $first, filter: $filter, orderBy: updatedAt) { nodes { ${ISSUE} } } }`, { first: LIMIT, filter });
          return { issues: d.issues.nodes.map(toItem) };
        },
      },
      details: {
        kind: "read", label: "Issue details",
        async run(ctx, { id } = {}) {
          if (!validId(id)) throw bad(400, "id is required");
          const d = await gql(await needKey(ctx), `query($id: String!) { issue(id: $id) { description creator { ${PERSON} } assignee { ${PERSON} } comments(first: 50) { nodes { id body createdAt url user { ${PERSON} } parent { id } } } } }`, { id: id.trim() });
          if (!d.issue) throw bad(404, "Linear did not return that issue.");
          const who = d.issue.creator && nameOf(d.issue.creator) ? d.issue.creator : d.issue.assignee;
          return { body: d.issue.description ?? "", author: nameOf(who), authorAvatarUrl: who?.avatarUrl ?? "", comments: nest(d.issue.comments?.nodes ?? []) };
        },
      },
      comment: {
        kind: "write", label: "Post a comment",
        async run(ctx, { issueId, body, parentId } = {}) {
          if (!validId(issueId)) throw bad(400, "issueId is required");
          if (typeof body !== "string" || !body.trim()) throw bad(400, "The comment is empty.");
          if (parentId != null && parentId !== "" && !validId(parentId)) throw bad(400, "Invalid Linear comment.");
          const d = await gql(await needKey(ctx), "mutation($i: CommentCreateInput!) { commentCreate(input: $i) { success comment { url } } }", { i: { issueId: issueId.trim(), body: body.trim(), ...(parentId && { parentId: parentId.trim() }) } });
          if (!d.commentCreate.success) throw bad(502, "Linear did not save the comment.");
          return { url: d.commentCreate.comment.url };
        },
      },
    },
  };
}

export default linearConnector();
