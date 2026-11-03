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
  // GitHub notifications: review requests, mentions, CI and threads you follow.
  inbox: {
    kind: "read", label: "Inbox",
    async run(ctx) {
      const r = await c.call(ctx, ["api", "notifications?per_page=50"], { timeout: 30_000 });
      if (r.code !== 0) throw new Error(r.stderr.trim().split(/\r?\n/).pop() || "gh api notifications failed");
      return {
        items: JSON.parse(r.stdout || "[]").map((n) => ({
          id: n.id, title: n.subject.title, url: webUrl(n), at: n.updated_at, unread: n.unread,
          detail: [REASONS[n.reason] ?? n.reason.replace(/_/g, " "), n.repository.full_name].join(" · "),
        })),
      };
    },
  },
};
export default c;
