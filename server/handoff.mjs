// Moves a Claude chat to another machine: stages the work on GitHub, applies it there, copies the transcript.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { engineOf } from "./claudeAdapter.mjs";
import { machineHome, mapHome } from "./projects.mjs";

const conflict = (code, message) => Object.assign(new Error(message), { status: 409, code });
const bad = (message) => Object.assign(new Error(message), { status: 400 });

const isWin = (p) => /^[A-Za-z]:/.test(p);
const native = (p) => (isWin(p) ? p.replace(/\//g, "\\") : p);
const SAFE = /^[\w@+=:,./\\-]+$/;
// cmd.exe metacharacters are rejected, not escaped: no value that carries one is a real path, branch or env value.
const CMD_META = /["&%|<>^\r\n]/;
const CMD_ENV = new RegExp(`["%${String.fromCharCode(13, 10)}]`); // inside set "k=v" only a quote, % or a line break can break out
// cmd.exe takes double quotes; a POSIX shell expands $ and backticks inside them, so it gets single quotes.
const qWin = (s) => (SAFE.test(s) ? s : `"${s}"`);
const qSh = (s) => (/^[\w@+=:,./-]+$/.test(s) ? s : `'${String(s).replace(/'/g, `'\\''`)}'`);

/** One command line for the remote shell (cmd.exe on Windows): cd into cwd, set env, run argv. */
export function sshCommand(cwd, argv, env = {}) {
  const win = cwd ? isWin(cwd) : argv.some((a) => isWin(String(a)));
  const unsafe = (v, re) => v != null && re.test(String(v));
  if (win && ([cwd, ...argv, ...Object.keys(env)].some((v) => unsafe(v, CMD_META)) || Object.values(env).some((v) => unsafe(v, CMD_ENV)))) throw bad("A path, branch or value for a Windows machine has a character cmd.exe would run (quote, &, %, |, <, >, ^ or a line break).");
  const q = win ? qWin : qSh;
  const sets = Object.entries(env).map(([k, v]) => (win ? `set "${k}=${v}"&& ` : `${k}=${q(v)} `)).join("");
  const cd = cwd ? (win ? `cd /d "${native(cwd)}" && ` : `cd ${qSh(cwd)} && `) : "";
  return `${cd}${sets}${argv.map(q).join(" ")}`;
}

/** ssh options that make a dropped connection fail instead of hanging the move. */
export const SSH_OPTS = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=2"];

// A step that hangs (a stuck ssh connection was seen live) fails after five minutes.
const exec = (file, args, opts) => new Promise((resolve) => {
  execFile(file, args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 300_000, ...opts }, (err, stdout, stderr) => {
    resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout: String(stdout ?? ""), stderr: String(stderr || err?.message || "") });
  });
});

/** Runs argv on a host: locally, or through ssh when the machine has an ssh target. */
export function createRunner(machines) {
  const ssh = (host) => { const m = machines().find((x) => x.name === host); return m && !m.local ? m.ssh ?? null : null; };
  return {
    remote: ssh,
    run(host, argv, { cwd, env } = {}) {
      const target = ssh(host);
      if (!target) return exec(argv[0], argv.slice(1), { cwd, env: env ? { ...process.env, ...env } : undefined });
      return exec("ssh", ["-T", ...SSH_OPTS, target, sshCommand(cwd, argv, env)], {});
    },
  };
}

// git's own error, not the "hint:" lines it prints after it.
const lastLine = (r) => (r.stderr || r.stdout).trim().split(/\r?\n/).filter((l) => !l.startsWith("hint:")).pop() || "unknown error";
// Seconds keep two moves of one chat in the same minute from pushing to the same ref (seen live: rejected push).
const stamp = (d) => d.toISOString().replace(/\D/g, "").slice(0, 14);
const slugOf = (p) => p.replace(/[^A-Za-z0-9]/g, "-");
// Each move gets its own temp index, so two moves from one repo never share or delete each other's.
let moves = 0;
const under = (p, folder) => {
  const a = p.replace(/\\/g, "/").replace(/\/+$/, ""), b = folder.replace(/\\/g, "/").replace(/\/+$/, "");
  return a.toLowerCase() === b.toLowerCase() || a.toLowerCase().startsWith(b.toLowerCase() + "/") ? a.slice(b.length) : null;
};

/** SSH form of a github.com HTTPS URL, or null. Remote hosts have no HTTPS credentials but do have SSH keys. */
export function sshGitHubUrl(url) {
  const m = /^https:\/\/github\.com\/([\w./-]+?)(\.git)?\/?$/.exec(String(url).trim());
  return m ? `git@github.com:${m[1]}.git` : null;
}

export function createHandoff({ sessions, machines, projects, runner = createRunner(machines), homes, now = () => new Date() }) {
  const home = homes ?? ((host) => machineHome(machines().find((m) => m.name === host)));
  const git = (host, cwd, argv, env) => runner.run(host, ["git", ...argv], { cwd, env });
  const remoteFor = async (host, cwd) => {
    if (!runner.remote(host)) return "origin";
    return sshGitHubUrl((await git(host, cwd, ["remote", "get-url", "origin"])).stdout) ?? "origin";
  };

  const exists = async (host, p) => {
    if (!runner.remote(host)) return fs.existsSync(p);
    const r = await runner.run(host, isWin(p) ? ["if", "exist", native(p), "echo", "yes"] : ["test", "-e", p]);
    return isWin(p) ? r.stdout.includes("yes") : r.code === 0;
  };
  const mkdirp = async (host, dir) => {
    if (!runner.remote(host)) return void fs.mkdirSync(dir, { recursive: true });
    const r = await runner.run(host, isWin(dir) ? ["if", "not", "exist", native(dir), "mkdir", native(dir)] : ["mkdir", "-p", dir]);
    if (r.code) throw conflict("copy-failed", `Could not create ${dir} on ${host}: ${lastLine(r)}`);
  };
  const rm = (host, file) => (runner.remote(host) ? runner.run(host, isWin(file) ? ["del", "/q", native(file)] : ["rm", "-f", file]) : fs.rmSync(file, { force: true }));
  /** Copies `src` (file or folder) into the folder `dir`. Local to local is a plain copy; anything remote goes through scp. */
  const copyInto = async (from, src, to, dir) => {
    const [a, b] = [runner.remote(from), runner.remote(to)];
    if (!a && !b) return void fs.cpSync(src, path.join(dir, path.basename(src)), { recursive: true });
    // Remote ends use forward slashes: Git for Windows' scp sends backslashes doubled and the source is not found.
    const end = (ssh, p) => (ssh ? `${ssh}:${p.replace(/\\/g, "/")}` : p);
    const local = machines().find((m) => m.local).name;
    const r = await runner.run(local, ["scp", "-q", "-r", ...SSH_OPTS, end(a, src), end(b, dir)]);
    if (r.code) throw conflict("copy-failed", `Could not copy the transcript to ${to}: ${lastLine(r)}`);
  };

  /** The folder on `to` that matches `cwd` on `from`: through a project that lists both, else by home folder. */
  function targetCwd(from, to, cwd) {
    // The most specific project wins, so a nested project's own folder beats its parent's.
    const best = (projects?.view().projects ?? []).filter((x) => x.folders?.[from] && x.folders[to] && under(cwd, x.folders[from]) !== null)
      .sort((a, b) => b.folders[from].length - a.folders[from].length)[0];
    if (best) return best.folders[to].replace(/\\/g, "/").replace(/\/+$/, "") + under(cwd, best.folders[from]);
    const mapped = mapHome(cwd, home(from), home(to));
    if (!mapped) throw conflict("no-folder", `${cwd} has no matching folder on ${to}. Set this project's ${to} folder first.`);
    return mapped;
  }

  /** Builds a commit of the source tree (temp index, working tree untouched) and pushes it. Returns what apply needs. */
  async function stage({ from, cwd, claudeId, title }) {
    const g = (argv, env) => git(from, cwd, argv, env);
    const [gitDir, branch, status] = await Promise.all([g(["rev-parse", "--absolute-git-dir"]), g(["rev-parse", "--abbrev-ref", "HEAD"]), g(["status", "--porcelain"])]);
    const dirty = status.stdout.trim().length > 0;
    if (CMD_META.test(branch.stdout.trim())) throw bad("The branch name has a character a Windows machine cannot take.");
    const index = `${gitDir.stdout.trim()}/canopy-handoff-index-${process.pid}-${++moves}`;
    const env = { GIT_INDEX_FILE: index };
    let commit;
    try {
      for (const argv of [["read-tree", "HEAD"], ["add", "-A"]]) {
        const r = await g(argv, env);
        if (r.code) throw conflict("push-failed", `Could not stage the work: ${lastLine(r)}`);
      }
      const tree = await g(["write-tree"], env);
      const label = title.replace(/[^\w .,:-]/g, "").slice(0, 60);
      commit = await g(["commit-tree", tree.stdout.trim(), "-p", "HEAD", "-m", `Canopy handoff: ${label} from ${from}`]);
      if (tree.code || commit.code) throw conflict("push-failed", `Could not stage the work: ${lastLine(tree.code ? tree : commit)}`);
    } finally {
      await rm(from, index);
    }
    const ref = `canopy-handoff/${claudeId.slice(0, 8)}-${stamp(now())}`;
    const push = await g(["push", await remoteFor(from, cwd), `${commit.stdout.trim()}:refs/heads/${ref}`]);
    if (push.code) throw conflict("push-failed", `Could not push the work to GitHub: ${lastLine(push)}`);
    return { ref, dirty, branch: branch.stdout.trim() };
  }

  /** Target repo must exist and be clean. Checked before anything is staged. */
  async function checkTarget({ to, cwd, origin }) {
    const top = await git(to, cwd, ["rev-parse", "--show-toplevel"]);
    if (top.code) throw conflict("no-repo", `Clone ${origin || "the repository"} into ${cwd} on ${to} first.`);
    const status = await git(to, cwd, ["status", "--porcelain"]);
    if (status.stdout.trim()) throw conflict("target-dirty", `${cwd} on ${to} has uncommitted changes. Commit or stash them, then try again.`);
  }

  async function apply({ to, cwd, staged }) {
    const g = (argv) => git(to, cwd, argv);
    const step = async (argv, code, what) => {
      const r = await g(argv);
      if (r.code) throw conflict(code, `${what}: ${lastLine(r)} The work is on GitHub as ${staged.ref}.`);
      return r;
    };
    await step(["fetch", await remoteFor(to, cwd), `refs/heads/${staged.ref}`], "apply-failed", `Could not fetch from GitHub on ${to}`);
    const sha = (await g(["rev-parse", "FETCH_HEAD"])).stdout.trim();
    const base = (await step(["rev-parse", "FETCH_HEAD^"], "apply-failed", "Could not read the staged commit")).stdout.trim();
    const prior = (await g(["rev-parse", "--abbrev-ref", "HEAD"])).stdout.trim();
    const switched = staged.branch && staged.branch !== "HEAD" && staged.branch !== prior;
    if (staged.branch && staged.branch !== "HEAD") {
      const have = await g(["rev-parse", "--verify", "--quiet", `refs/heads/${staged.branch}`]);
      await step(have.code ? ["checkout", "-b", staged.branch, base] : ["checkout", staged.branch], "apply-failed", `Could not switch to ${staged.branch} on ${to}`);
    }
    try {
      await step(["merge", "--ff-only", base], "diverged", `${staged.branch || "The branch"} on ${to} has diverged from the source`);
    } catch (err) {
      if (switched && prior && prior !== "HEAD") await g(["checkout", prior]);
      throw err;
    }
    if (staged.dirty) {
      try {
        await step(["cherry-pick", "--no-commit", sha], "apply-failed", `Could not apply the work on ${to}`);
      } catch (err) {
        // checkTarget saw a clean tree, and --no-commit leaves nothing for cherry-pick --abort, so reset drops the half-applied work.
        await g(["reset", "-q", "--hard", "HEAD"]);
        throw err;
      }
      await g(["reset", "-q"]);
    }
  }

  async function copyTranscript({ from, to, fromCwd, toCwd, claudeId }) {
    const src = `${home(from)}/.claude/projects/${slugOf(fromCwd)}/${claudeId}`;
    const dir = `${home(to)}/.claude/projects/${slugOf(toCwd)}`;
    await mkdirp(to, dir);
    await copyInto(from, `${src}.jsonl`, to, dir);
    if (await exists(from, src)) await copyInto(from, src, to, dir);
  }

  return async function handoff({ to, id, source, skipGit = false } = {}) {
    if (typeof to !== "string" || !machines().some((m) => m.name === to)) throw bad("to must be a configured machine.");
    let from, cwd, claudeId, title, session;
    if (id !== undefined) {
      session = sessions.list().find((s) => s.id === id);
      if (!session) throw Object.assign(new Error("unknown session"), { status: 404 });
      if (session.busy || ["starting", "running", "waiting"].includes(session.status)) throw conflict("busy", "This chat is working. Wait for it to finish, then move it.");
      if (engineOf(session.model) !== "claude") throw conflict("engine", "Only Claude chats can run on another machine yet.");
      if (session.account != null && session.account !== engineOf(session.model)) throw conflict("account", "Other accounts only run on this machine yet.");
      if (!session.claudeSessionId) throw conflict("not-started", "This chat has not started yet, so there is nothing to move.");
      ({ host: from, cwd, claudeSessionId: claudeId, title } = session);
    } else if (source && typeof source === "object") {
      ({ host: from, cwd, session_id: claudeId } = source);
      title = typeof source.title === "string" ? source.title : "chat";
      if (typeof from !== "string" || !machines().some((m) => m.name === from)) throw bad("source.host must be a configured machine.");
      if (typeof cwd !== "string" || !cwd || typeof claudeId !== "string" || !/^[\w-]+$/.test(claudeId)) throw bad("source needs a cwd and a session_id.");
    } else throw bad("Give the id of a Canopy chat or a source chat.");
    if (from === to) throw conflict("same-host", `This chat is already on ${to}.`);
    for (const m of machines().filter((x) => (x.name === from || x.name === to) && !x.local && !x.ssh)) {
      throw conflict("no-ssh", `${m.name} has no ssh target in Canopy's setup. Add one in Settings, then move the chat.`);
    }

    const toCwd = targetCwd(from, to, cwd);
    for (const p of [cwd, toCwd]) if (isWin(p) && CMD_META.test(p)) throw bad("cwd has a character a Windows machine cannot take.");
    for (const h of [from, to]) if (!home(h)) throw conflict("no-home", `${h} has no home folder in Canopy's setup. Add one in Settings, then move the chat.`);
    const jsonl = `${home(from)}/.claude/projects/${slugOf(cwd)}/${claudeId}.jsonl`;
    if (!(await exists(from, jsonl))) throw conflict("no-transcript", `The conversation file for this chat is not on ${from}, so it cannot move.`);

    let staged = null;
    if (!skipGit) {
      const remote = await git(from, cwd, ["remote", "get-url", "origin"]);
      if (remote.code || !remote.stdout.trim()) throw conflict("no-remote", `${cwd} has no GitHub remote.`);
      await checkTarget({ to, cwd: toCwd, origin: remote.stdout.trim() });
      staged = await stage({ from, cwd, claudeId, title });
    }
    try {
      if (staged) await apply({ to, cwd: toCwd, staged });
      await copyTranscript({ from, to, fromCwd: cwd, toCwd, claudeId });
    } catch (err) {
      if (staged && !err.message.includes(staged.ref)) err.message += ` The work is on GitHub as ${staged.ref}.`;
      throw err;
    }
    // The source keeps its uncommitted work until the target has it.
    if (staged?.dirty) await git(from, cwd, ["stash", "push", "-u", "-m", `canopy handoff ${staged.ref}`]);
    const note = `Moved from ${from} to ${to}${staged ? `; work staged on ${staged.ref}` : ""}.`;
    return id !== undefined
      ? sessions.move(id, { host: to, cwd: toCwd, note })
      : sessions.adopt({ host: to, cwd: toCwd, claudeSessionId: claudeId, title, note });
  };
}
