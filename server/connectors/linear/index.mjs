// Linear through each person's own personal API key, kept in the OS keychain. Linear's rate limit is per user,
// so every key has its own quota. Each device keeps its own key, and chats a device starts get that key as LINEAR_API_KEY.
const API = "https://api.linear.app/graphql";
const ISSUE = "id identifier title url state { name type } team { key name } assignee { name } creator { name } updatedAt";

const TYPES = { issueAssignedToYou: "Assigned to you", issueCommentMention: "Mentioned you", issueMention: "Mentioned you", issueNewComment: "New comment", issueStatusChanged: "Status changed", issueCommentReaction: "Reacted" };

const bad = (status, message) => Object.assign(new Error(message), { status });

export function linearConnector({ fetch = globalThis.fetch } = {}) {
  async function gql(key, query, variables) {
    // fetch errors can quote the header value, so they never pass through.
    const r = await fetch(API, {
      method: "POST", headers: { authorization: key, "content-type": "application/json" },
      body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(20_000),
    }).catch(() => Promise.reject(bad(502, "Could not reach Linear.")));
    const body = await r.json().catch(() => ({}));
    if (r.status === 401 || body.errors?.some((e) => e.extensions?.type === "authentication error")) throw bad(401, "Linear did not accept this API key.");
    if (!r.ok || body.errors) throw bad(502, body.errors?.[0]?.message ?? `Linear answered ${r.status}`);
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
      if (!key) return { installed: true, signedIn: false, detail: "Paste a personal API key from Linear > Settings > Security & access" };
      try { const v = await whoami(key); return { installed: true, signedIn: true, detail: `Signed in as ${v.name}` }; }
      catch (err) { return { installed: true, signedIn: false, detail: err.message, ...(err.status !== 401 && { failed: true }) }; }
    },
    async signIn(ctx, { key } = {}) {
      key = typeof key === "string" ? key.trim() : "";
      if (!/^lin_api_[A-Za-z0-9]+$/.test(key)) throw bad(400, "That is not a Linear personal API key. It starts with lin_api_.");
      await whoami(key);
      await ctx.secrets.set("key", key);
    },
    async signOut(ctx) { await ctx.secrets.remove("key"); },

    actions: {
      issues: {
        kind: "read", label: "Find issues",
        // An identifier like CEOPS-51 finds that issue; other text searches; nothing lists your open issues.
        async run(ctx, { query, mine = true } = {}) {
          const key = await needKey(ctx);
          const q = typeof query === "string" ? query.trim() : "";
          if (/^[A-Za-z][A-Za-z0-9]*-\d+$/.test(q)) {
            const d = await gql(key, `query($id: String!) { issue(id: $id) { ${ISSUE} } }`, { id: q.toUpperCase() }).catch((err) => (err.status === 502 ? { issue: null } : Promise.reject(err)));
            return { issues: d.issue ? [d.issue] : [] };
          }
          if (q) return { issues: (await gql(key, `query($q: String!) { searchIssues(term: $q, first: 20) { nodes { ${ISSUE} } } }`, { q })).searchIssues.nodes };
          const open = `filter: { state: { type: { nin: ["completed", "canceled"] } } }`;
          if (!mine) return { issues: (await gql(key, `{ issues(first: 20, orderBy: updatedAt, ${open}) { nodes { ${ISSUE} } } }`)).issues.nodes };
          const d = await gql(key, `{ viewer { assignedIssues(first: 20, orderBy: updatedAt, ${open}) { nodes { ${ISSUE} } } } }`);
          return { issues: d.viewer.assignedIssues.nodes };
        },
      },
      // Linear's own Inbox: unarchived, unsnoozed notifications about issues.
      inbox: {
        kind: "read", label: "Inbox",
        async run(ctx) {
          const d = await gql(await needKey(ctx), "{ notifications(first: 50) { nodes { id type readAt createdAt archivedAt snoozedUntilAt ... on IssueNotification { issue { identifier title url } actor { name } } } } }");
          const now = Date.now();
          return {
            items: d.notifications.nodes.filter((n) => n.issue && !n.archivedAt && !(n.snoozedUntilAt && Date.parse(n.snoozedUntilAt) > now)).map((n) => ({
              id: n.id, title: `${n.issue.identifier} ${n.issue.title}`, url: n.issue.url, at: n.createdAt, unread: !n.readAt,
              detail: [TYPES[n.type] ?? n.type.replace(/^issue/, "").replace(/([A-Z])/g, " $1").trim().toLowerCase(), n.actor?.name].filter(Boolean).join(" · "),
            })),
          };
        },
      },
      comment: {
        kind: "write", label: "Post a comment",
        async run(ctx, { issueId, body } = {}) {
          if (typeof issueId !== "string" || !issueId) throw bad(400, "issueId is required");
          if (typeof body !== "string" || !body.trim()) throw bad(400, "The comment is empty.");
          const d = await gql(await needKey(ctx), "mutation($i: CommentCreateInput!) { commentCreate(input: $i) { success comment { url } } }", { i: { issueId, body } });
          if (!d.commentCreate.success) throw bad(502, "Linear did not save the comment.");
          return { url: d.commentCreate.comment.url };
        },
      },
    },
  };
}

export default linearConnector();
