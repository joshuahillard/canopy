import { cliConnector, resolveCli, SIGN_IN_MS } from "../cli.mjs";

const repo = (args) => {
  if (!args?.path || typeof args.path !== "string") throw Object.assign(new Error("path is required"), { status: 400 });
  return args.path;
};

const REASONS = { review_requested: "Review requested", mention: "Mentioned you", team_mention: "Team mentioned", assign: "Assigned to you", ci_activity: "CI", author: "Your thread", comment: "New comment", subscribed: "Watching", state_change: "State changed" };
// The API link for a pull request or issue, turned into its page; anything else opens the repository.
const webUrl = (n) => {
  const m = /^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)\/(pulls|issues)\/(\d+)$/.exec(n.subject.url ?? "");
  return m ? `https://github.com/${m[1]}/${m[2] === "pulls" ? "pull" : "issues"}/${m[3]}` : `https://github.com/${n.repository.full_name}`;
};

const FIELDS = "number,title,url,state,repository,author,assignees,updatedAt";
const SIGN_IN_ARGS = ["auth", "login", "--web", "--hostname", "github.com"];

const c = cliConnector({
  id: "github", name: "GitHub", icon: "github", bin: "gh", group: "Tools",
  signIn: SIGN_IN_ARGS, signOut: ["auth", "logout", "--hostname", "github.com"],
  statusArgs: ["auth", "status"],
  parse(r) {
    const m = /Logged in to \S+ account (\S+)/.exec(r.stdout + r.stderr);
    return r.code === 0 ? { signedIn: true, detail: m ? `Signed in as ${m[1]}` : "Signed in" } : { signedIn: false, detail: "Not signed in" };
  },
});

const DEVICE_URL = "https://github.com/login/device";

// gh prints the one-time code and URL to stderr and may not open a browser itself.
c.signIn = async (ctx) => {
  const cli = await resolveCli(ctx, "gh");
  if (!cli) throw new Error("GitHub CLI not installed");
  let code, url, sent = false;
  const onStderr = (text) => {
    code ??= /(?<![A-Z0-9])([A-Z0-9]{4}-[A-Z0-9]{4})(?![A-Z0-9])/.exec(text)?.[1];
    url ??= /https:\/\/github\.com\/login\/device\S*/.exec(text)?.[0];
    if (sent || !code) return;
    sent = true;
    url ??= DEVICE_URL;
    ctx.progress({ code, url });
    ctx.openUrl(url);
  };
  await ctx.auth(cli[0], [...cli.slice(1), ...SIGN_IN_ARGS], SIGN_IN_MS, { onStderr });
};

c.actions = {
  status: {
    kind: "read", label: "Git status",
    async run(ctx, args) {
      const r = await ctx.run("git", ["status", "--porcelain"], { cwd: repo(args), timeout: 20_000 });
      if (r.code !== 0) throw new Error(r.stderr.trim() || "git status failed");
      return { files: r.stdout.split(/\r?\n/).filter(Boolean) };
    },
  },
  prs: {
    kind: "read", label: "Open pull requests",
    async run(ctx, args) {
      const r = await c.call(ctx, ["pr", "list", "--json", "number,title,url,state", "--limit", "20"], { cwd: repo(args), timeout: 30_000 });
      if (r.code !== 0) throw new Error(r.stderr.trim().split(/\r?\n/).pop() || "gh pr list failed");
      return { prs: JSON.parse(r.stdout || "[]") };
    },
  },
  // Pull requests and issues that involve you, like MonoCode's work items.
  items: {
    kind: "read", label: "Pull requests and issues",
    async run(ctx, { state = "open" } = {}) {
      if (!["open", "closed", "merged", "all"].includes(state)) throw Object.assign(new Error("state must be open, closed, merged or all"), { status: 400 });
      const search = async (kind, flags) => {
        const r = await c.call(ctx, ["search", kind, "--involves=@me", "--limit", "50", "--json", kind === "prs" ? `${FIELDS},isDraft` : FIELDS, ...flags], { timeout: 30_000 });
        if (r.code !== 0) throw new Error(r.stderr.trim().split(/\r?\n/).pop() || `gh search ${kind} failed`);
        return JSON.parse(r.stdout || "[]");
      };
      const flag = state === "all" ? [] : ["--state", state];
      const [prs, issues, merged] = await Promise.all([
        state === "merged" ? [] : search("prs", flag),
        state === "merged" ? [] : search("issues", flag),
        state === "open" ? [] : search("prs", ["--merged"]),
      ]);
      const done = new Set(merged.map((p) => p.url));
      const pool = state === "merged" ? merged : state === "closed" ? prs.filter((p) => !done.has(p.url)) : [...prs, ...merged.filter((p) => !prs.some((q) => q.url === p.url))];
      const items = [...pool.map((p) => ({ p, kind: "pr" })), ...issues.map((p) => ({ p, kind: "issue" }))].map(({ p, kind }) => ({
        id: p.url, kind, repo: p.repository.nameWithOwner, number: p.number, title: p.title, url: p.url,
        state: done.has(p.url) ? "merged" : p.state === "open" ? "open" : "closed",
        author: p.author?.login ?? "", assignees: (p.assignees ?? []).map((a) => a.login), at: p.updatedAt,
        ...(kind === "pr" && { draft: !!p.isDraft }),
      }));
      return { items: items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) };
    },
  },
  // GitHub notifications: review requests, mentions, CI and threads you follow.
  inbox: {
    kind: "read", label: "Inbox",
    async run(ctx) {
      const r = await c.call(ctx, ["api", "notifications?per_page=50"], { timeout: 30_000 });
      if (r.code !== 0) throw new Error(r.stderr.trim().split(/\r?\n/).pop() || "gh api notifications failed");
      return {
        items: JSON.parse(r.stdout || "[]").map((n) => ({
          id: n.id, repo: n.repository.full_name, kind: n.subject.type === "PullRequest" ? "pr" : n.subject.type === "Issue" ? "issue" : "other", title: n.subject.title, url: webUrl(n), at: n.updated_at, unread: n.unread,
          detail: [REASONS[n.reason] ?? n.reason.replace(/_/g, " "), n.repository.full_name].join(" · "),
        })),
      };
    },
  },
};
export default c;
