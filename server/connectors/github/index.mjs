import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fail } from "../../http.mjs";
import { cliConnector, resolveCli, SIGN_IN_MS } from "../cli.mjs";

const AUTH = /not logged in|auth login|authentication required|HTTP 401|invalid token|GH_TOKEN|no oauth token|requires authentication/i;

function ghErr(r, fallback) {
  const tail = r.stderr.trim().split(/\r?\n/).filter(Boolean).pop() || "";
  const blob = `${tail}\n${r.stderr}`;
  if (AUTH.test(blob)) throw fail(401, "Sign in to GitHub in Settings > Connections.");
  if (/timed out/i.test(r.stderr)) throw fail(504, "GitHub took too long. Try again.");
  throw fail(502, tail || fallback);
}

function wrapCliErr(err) {
  if (err.status) throw err;
  const m = String(err.message ?? "");
  if (/not installed/i.test(m)) throw fail(409, m);
  if (/timed out/i.test(m)) throw fail(504, "GitHub took too long. Try again.");
  throw fail(502, m.slice(0, 240) || "GitHub command failed");
}

async function ghCall(c, ctx, args, opts) {
  try { return await c.call(ctx, args, opts); } catch (err) { wrapCliErr(err); }
}

function ghJson(r, fallback, empty = "[]") {
  if (r.code !== 0) ghErr(r, fallback);
  try { return JSON.parse(r.stdout || empty); } catch { throw fail(502, "GitHub returned unreadable data."); }
}

const repo = (args) => {
  if (!args?.path || typeof args.path !== "string") throw Object.assign(new Error("path is required"), { status: 400 });
  return args.path;
};

// GitHub repos cloned on this device: owner/name from each clone's origin remote, for the Inbox's Repositories list.
// Looks one and two folders deep under each root; a worktree (a .git file, not a folder) is its main clone's repo.
const GITHUB_REMOTE = /^\s*url\s*=\s*(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?\s*$/m;
export function clonedRepos(roots = [path.join(os.homedir(), "Developer"), path.join(os.homedir(), "Documents")]) {
  const found = new Set();
  const dirs = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules").map((e) => path.join(d, e.name)); } catch { return []; } };
  const origin = (d) => {
    let text = "";
    try { text = fs.readFileSync(path.join(d, ".git", "config"), "utf8"); } catch { return null; }
    const section = /\[remote "origin"\]([^[]*)/.exec(text)?.[1] ?? "";
    return GITHUB_REMOTE.exec(section)?.[1] ?? null;
  };
  for (const root of roots) {
    for (const d of dirs(root)) {
      const r = origin(d);
      if (r) { found.add(r); continue; }
      for (const dd of dirs(d)) { const rr = origin(dd); if (rr) found.add(rr); }
    }
  }
  return [...found].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

const FIELDS = "number,title,url,state,repository,author,assignees,labels,updatedAt";
const bad = (m) => Object.assign(new Error(m), { status: 400 });
const checkRepo = (r) => { if (typeof r !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(r)) throw bad("repo must be owner/name"); return r; };
const checkNumber = (n) => { if (!Number.isInteger(n) || n <= 0) throw bad("number must be a positive integer"); return String(n); };
const checkKind = (k) => { if (k !== "pr" && k !== "issue") throw bad("kind must be pr or issue"); return k; };
// gh subcommand and flags for each PR action.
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
      const r = await ghCall(c, ctx, ["pr", "list", "--json", "number,title,url,state,baseRefName,author", "--limit", "20"], { cwd: repo(args), timeout: 30_000 });
      return { prs: ghJson(r, "gh pr list failed") };
    },
  },
  // Open issues or draft PRs in one repo by anyone, for automation triggers. repo is owner/name; without it, the repo at path.
  repoItems: {
    kind: "read", label: "Open issues or draft pull requests in a repo",
    async run(ctx, args = {}) {
      const draft = args.kind === "draft";
      if (!draft && args.kind !== "issue") throw bad("kind must be issue or draft");
      const where = args.repo ? { args: ["--repo", checkRepo(args.repo)], opts: {} } : { args: [], opts: { cwd: repo(args) } };
      const r = await ghCall(c, ctx, [draft ? "pr" : "issue", "list", ...where.args, "--state", "open", ...(draft ? ["--draft"] : []), "--limit", "50", "--json", "number,title,url,author"], { ...where.opts, timeout: 30_000 });
      return { items: ghJson(r, `gh ${draft ? "pr" : "issue"} list failed`).map((p) => ({ kind: draft ? "pr" : "issue", draft, number: p.number, title: p.title, url: p.url, author: p.author?.login ?? "" })) };
    },
  },
  repos: {
    kind: "read", label: "Repositories cloned on this device",
    async run() { return { repos: clonedRepos() }; },
  },
  // Pull requests and issues that involve you. Canopy has no per-project repo list, so this searches across repos where MonoCode lists one repo.
  items: {
    kind: "read", label: "Pull requests and issues",
    async run(ctx, { state = "open", mine = false } = {}) {
      if (!["open", "all"].includes(state)) throw bad("state must be open or all");
      const st = await c.status(ctx);
      if (!st.signedIn) throw fail(401, "Sign in to GitHub in Settings > Connections.");
      const search = async (kind, flags) => {
        const r = await ghCall(c, ctx, ["search", kind, "--involves=@me", ...(mine ? ["--assignee=@me"] : []), "--limit", "50", "--json", kind === "prs" ? `${FIELDS},isDraft` : FIELDS, ...flags], { timeout: 30_000 });
        return ghJson(r, `gh search ${kind} failed`);
      };
      const flag = state === "all" ? [] : ["--state", "open"];
      const [prs, issues, merged] = (await Promise.all([search("prs", flag), search("issues", flag), state === "open" ? [] : search("prs", ["--merged"])]));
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
      const r = await ghCall(c, ctx, [checkKind(kind), "view", checkNumber(number), "--repo", checkRepo(repo), "--json", "body,author,comments"], { timeout: 30_000 });
      const v = ghJson(r, `gh ${kind} view failed`, "{}");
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
      const r = await ghCall(c, ctx, [checkKind(kind), "comment", checkNumber(number), "--repo", checkRepo(repo), "--body-file", "-"], { timeout: 30_000, stdin: body.trim() });
      if (r.code !== 0) ghErr(r, `gh ${kind} comment failed`);
      return { url: r.stdout.trim().split(/\r?\n/).pop() ?? "" };
    },
  },
  prAction: {
    kind: "write", label: "Pull request action",
    async run(ctx, { repo, number, action } = {}) {
      const sub = Object.hasOwn(PR_ACTIONS, action) ? PR_ACTIONS[action] : null;
      if (!sub) throw bad("unknown pull request action");
      const r = await ghCall(c, ctx, ["pr", sub[0], checkNumber(number), "--repo", checkRepo(repo), ...sub.slice(1)], { timeout: 60_000 });
      if (r.code !== 0) ghErr(r, `gh pr ${action} failed`);
      return { ok: true };
    },
  },
};
export default c;
