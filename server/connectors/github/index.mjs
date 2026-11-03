import { cliConnector } from "../cli.mjs";

const repo = (args) => {
  if (!args?.path || typeof args.path !== "string") throw Object.assign(new Error("path is required"), { status: 400 });
  return args.path;
};

const c = cliConnector({
  id: "github", name: "GitHub", icon: "github", bin: "gh", group: "Tools",
  signIn: ["auth", "login", "--web", "--hostname", "github.com"], signOut: ["auth", "logout", "--hostname", "github.com"],
  statusArgs: ["auth", "status"],
  parse(r) {
    const m = /Logged in to \S+ account (\S+)/.exec(r.stdout + r.stderr);
    return r.code === 0 ? { signedIn: true, detail: m ? `Signed in as ${m[1]}` : "Signed in" } : { signedIn: false, detail: "Not signed in" };
  },
});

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
};
export default c;
