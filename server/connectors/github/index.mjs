import { cliConnector, resolveCli, SIGN_IN_MS } from "../cli.mjs";

const repo = (args) => {
  if (!args?.path || typeof args.path !== "string") throw Object.assign(new Error("path is required"), { status: 400 });
  return args.path;
};

// Maven work never reaches a personal device: GitHub items from these owners are dropped on the server.
export const BLOCKED_OWNERS = /^mavenagi/i;
const ownerOf = (s) => /^(?:https:\/\/github\.com\/)?([^/]+)\//.exec(String(s ?? ""))?.[1] ?? "";
export const blockedRepo = (s) => BLOCKED_OWNERS.test(ownerOf(s));
const allowed = (s) => { if (blockedRepo(s)) throw Object.assign(new Error("This repository is hidden on this device."), { status: 403 }); return s; };

const FIELDS = "number,title,url,state,repository,author,assignees,labels,updatedAt";
const bad = (m) => Object.assign(new Error(m), { status: 400 });
const checkRepo = (r) => { if (typeof r !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(r)) throw bad("repo must be owner/name"); return r; };
const checkNumber = (n) => { if (!Number.isInteger(n) || n <= 0) throw bad("number must be a positive integer"); return String(n); };
const checkKind = (k) => { if (k !== "pr" && k !== "issue") throw bad("kind must be pr or issue"); return k; };
// Same mapping as MonoCode's github_pr_action_args.
const PR_ACTIONS = { merge: ["merge", "--merge"], squash: ["merge", "--squash"], rebase: ["merge", "--rebase"], draft: ["ready", "--undo"], ready: ["ready"], close: ["close"], reopen: ["reopen"] };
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
      return { prs: JSON.parse(r.stdout || "[]").filter((p) => !blockedRepo(p.url)) };
    },
  },
  // Pull requests and issues that involve you. Canopy has no per-project repo list, so this searches across repos where MonoCode lists one repo.
  items: {
    kind: "read", label: "Pull requests and issues",
    async run(ctx, { state = "open", mine = false } = {}) {
      if (!["open", "all"].includes(state)) throw bad("state must be open or all");
      const search = async (kind, flags) => {
        const r = await c.call(ctx, ["search", kind, "--involves=@me", ...(mine ? ["--assignee=@me"] : []), "--limit", "50", "--json", kind === "prs" ? `${FIELDS},isDraft` : FIELDS, ...flags], { timeout: 30_000 });
        if (r.code !== 0) throw new Error(r.stderr.trim().split(/\r?\n/).pop() || `gh search ${kind} failed`);
        return JSON.parse(r.stdout || "[]");
      };
      const flag = state === "all" ? [] : ["--state", "open"];
      const [prs, issues, merged] = (await Promise.all([search("prs", flag), search("issues", flag), state === "open" ? [] : search("prs", ["--merged"])]))
        .map((list) => list.filter((p) => !blockedRepo(p.repository?.nameWithOwner)));
      const done = new Set(merged.map((p) => p.url));
      const pool = [...prs, ...merged.filter((p) => !prs.some((q) => q.url === p.url))];
      const items = [...pool.map((p) => ({ p, kind: "pr" })), ...issues.map((p) => ({ p, kind: "issue" }))].map(({ p, kind }) => ({
        provider: "github", kind, id: p.url, number: p.number, title: p.title, url: p.url,
        state: done.has(p.url) ? "merged" : String(p.state).toLowerCase() === "open" ? "open" : "closed",
        updatedAt: p.updatedAt, labels: (p.labels ?? []).map((l) => ({ name: l.name, color: l.color ?? "" })),
        assignees: (p.assignees ?? []).map((a) => ({ login: a.login })), draft: kind === "pr" && !!p.isDraft,
        repo: p.repository.nameWithOwner, author: p.author?.login ?? "",
      }));
      return { items: items.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)) };
    },
  },
  details: {
    kind: "read", label: "Item body and comments",
    async run(ctx, { kind, repo, number } = {}) {
      const r = await c.call(ctx, [checkKind(kind), "view", checkNumber(number), "--repo", allowed(checkRepo(repo)), "--json", "body,author,comments"], { timeout: 30_000 });
      if (r.code !== 0) throw new Error(r.stderr.trim().split(/\r?\n/).pop() || `gh ${kind} view failed`);
      const v = JSON.parse(r.stdout || "{}");
      return {
        body: v.body ?? "", author: v.author?.login ?? "",
        comments: (v.comments ?? []).map((m) => ({ id: String(m.id ?? ""), author: m.author?.login ?? "", body: m.body ?? "", createdAt: m.createdAt ?? "", url: m.url ?? "", replies: [] })),
      };
    },
  },
  comment: {
    kind: "write", label: "Post a comment",
    async run(ctx, { kind, repo, number, body } = {}) {
      if (typeof body !== "string" || !body.trim()) throw bad("The comment is empty.");
      const r = await c.call(ctx, [checkKind(kind), "comment", checkNumber(number), "--repo", allowed(checkRepo(repo)), "--body", body.trim()], { timeout: 30_000 });
      if (r.code !== 0) throw new Error(r.stderr.trim().split(/\r?\n/).pop() || `gh ${kind} comment failed`);
      return { url: r.stdout.trim().split(/\r?\n/).pop() ?? "" };
    },
  },
  prAction: {
    kind: "write", label: "Pull request action",
    async run(ctx, { repo, number, action } = {}) {
      const sub = Object.hasOwn(PR_ACTIONS, action) ? PR_ACTIONS[action] : null;
      if (!sub) throw bad("unknown pull request action");
      const r = await c.call(ctx, ["pr", sub[0], checkNumber(number), "--repo", allowed(checkRepo(repo)), ...sub.slice(1)], { timeout: 60_000 });
      if (r.code !== 0) throw new Error(r.stderr.trim().split(/\r?\n/).pop() || `gh pr ${action} failed`);
      return { ok: true };
    },
  },
};
export default c;
