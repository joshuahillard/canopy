import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHandoff, createRunner, sshCommand, sshGitHubUrl } from "./handoff.mjs";
import { createSessionManager } from "./sessions.mjs";

const machines = [{ name: "A", label: "a", local: true }, { name: "B", label: "b", local: false, ssh: "b" }];
// Both machines are folders on this computer, so every step runs here.
const localRunner = () => createRunner(() => machines.map((m) => ({ ...m, local: true })));
const CLAUDE_ID = "0123abcd-1111-2222-3333-444455556666";
const slug = (p) => p.replace(/[^A-Za-z0-9]/g, "-");
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trimEnd();

/** A bare origin and two clones that stand in for two machines. Their homes are separate scratch folders. */
function rig(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "handoff-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = { A: path.join(root, "a").replace(/\\/g, "/"), B: path.join(root, "b").replace(/\\/g, "/") };
  const origin = path.join(root, "origin.git");
  git(root, "init", "-q", "--bare", "-b", "main", origin);
  const src = `${home.A}/proj`;
  const dst = `${home.B}/proj`;
  fs.mkdirSync(src, { recursive: true });
  git(src, "init", "-q", "-b", "main");
  git(src, "config", "user.email", "t@example.com");
  git(src, "config", "user.name", "T");
  git(src, "config", "core.autocrlf", "false");
  fs.writeFileSync(`${src}/a.txt`, "one\n");
  git(src, "add", "-A");
  git(src, "commit", "-q", "-m", "first");
  git(src, "remote", "add", "origin", origin);
  git(src, "push", "-q", "origin", "main");
  git(root, "clone", "-q", "-c", "core.autocrlf=false", origin, dst);
  git(dst, "config", "user.email", "t@example.com");
  git(dst, "config", "user.name", "T");
  git(dst, "config", "core.autocrlf", "false");

  const sessions = createSessionManager({ dir: path.join(root, "sessions"), machines: () => machines });
  const handoff = createHandoff({ sessions, machines: () => machines, projects: { view: () => ({ projects: [] }) }, homes: (h) => home[h], runner: localRunner() });
  const transcript = `${home.A}/.claude/projects/${slug(src)}`;
  fs.mkdirSync(`${transcript}/${CLAUDE_ID}`, { recursive: true });
  fs.writeFileSync(`${transcript}/${CLAUDE_ID}.jsonl`, '{"type":"user"}\n');
  fs.writeFileSync(`${transcript}/${CLAUDE_ID}/sub.txt`, "sub");
  const chat = () => sessions.adopt({ host: "A", cwd: src, claudeSessionId: CLAUDE_ID, title: "Fix the thing", note: null });
  return { root, home, origin, src, dst, sessions, handoff, chat };
}

test("dirty work arrives on the target as uncommitted changes and the source is stashed", async (t) => {
  const r = rig(t);
  fs.writeFileSync(`${r.src}/a.txt`, "two\n");
  fs.writeFileSync(`${r.src}/new.txt`, "fresh\n");
  const chat = r.chat();
  const moved = await r.handoff({ to: "B", id: chat.id });
  assert.equal(moved.host, "B");
  assert.equal(moved.cwd, r.dst);
  assert.equal(moved.id, chat.id);
  assert.match(moved.note, /^Moved from A to B; work staged on canopy-handoff\/0123abcd-\d{14}\.$/);
  assert.equal(fs.readFileSync(`${r.dst}/a.txt`, "utf8"), "two\n");
  assert.equal(fs.readFileSync(`${r.dst}/new.txt`, "utf8"), "fresh\n");
  assert.deepEqual(git(r.dst, "status", "--porcelain").split("\n").sort(), [" M a.txt", "?? new.txt"]);
  assert.equal(git(r.src, "status", "--porcelain"), "");
  assert.match(git(r.src, "stash", "list"), /canopy handoff canopy-handoff\/0123abcd-/);
  assert.match(git(r.origin, "branch", "--list", "canopy-handoff/*"), /canopy-handoff\/0123abcd-\d{14}/);
  assert.ok(!fs.readdirSync(path.join(r.src, ".git")).some((f) => f.startsWith("canopy-handoff-index")));
});

test("a clean tree with an unpushed commit fast-forwards the target", async (t) => {
  const r = rig(t);
  fs.writeFileSync(`${r.src}/b.txt`, "later\n");
  git(r.src, "add", "-A");
  git(r.src, "commit", "-q", "-m", "second");
  const moved = await r.handoff({ to: "B", id: r.chat().id });
  assert.equal(moved.host, "B");
  assert.equal(git(r.dst, "rev-parse", "HEAD"), git(r.src, "rev-parse", "HEAD"));
  assert.equal(git(r.dst, "status", "--porcelain"), "");
  assert.equal(git(r.src, "stash", "list"), "");
});

test("a dirty target is refused before anything is staged", async (t) => {
  const r = rig(t);
  fs.writeFileSync(`${r.src}/a.txt`, "two\n");
  fs.writeFileSync(`${r.dst}/a.txt`, "other\n");
  const chat = r.chat();
  await assert.rejects(r.handoff({ to: "B", id: chat.id }), { status: 409, code: "target-dirty" });
  assert.equal(r.sessions.list().find((s) => s.id === chat.id).host, "A");
  assert.equal(git(r.src, "status", "--porcelain"), " M a.txt");
  assert.equal(git(r.origin, "branch", "--list", "canopy-handoff/*"), "");
});

test("a missing target repo is refused and names the folder", async (t) => {
  const r = rig(t);
  fs.rmSync(r.dst, { recursive: true, force: true });
  await assert.rejects(r.handoff({ to: "B", id: r.chat().id }), (err) => err.code === "no-repo" && err.message.includes(r.dst) && err.message.includes(r.origin));
});

test("no remote is refused, and skipGit moves the chat without staging", async (t) => {
  const r = rig(t);
  git(r.src, "remote", "remove", "origin");
  fs.writeFileSync(`${r.src}/a.txt`, "two\n");
  const chat = r.chat();
  await assert.rejects(r.handoff({ to: "B", id: chat.id }), { status: 409, code: "no-remote" });
  const moved = await r.handoff({ to: "B", id: chat.id, skipGit: true });
  assert.equal(moved.host, "B");
  assert.equal(moved.note, "Moved from A to B.");
  assert.equal(git(r.src, "status", "--porcelain"), " M a.txt");
  assert.equal(fs.readFileSync(`${r.dst}/a.txt`, "utf8"), "one\n");
  assert.ok(fs.existsSync(`${r.home.B}/.claude/projects/${slug(r.dst)}/${CLAUDE_ID}.jsonl`));
});

test("a failed push leaves the chat and the source tree as they were", async (t) => {
  const r = rig(t);
  git(r.src, "remote", "set-url", "origin", path.join(r.root, "gone.git"));
  fs.writeFileSync(`${r.src}/a.txt`, "two\n");
  const chat = r.chat();
  await assert.rejects(r.handoff({ to: "B", id: chat.id }), { status: 409, code: "push-failed" });
  const after = r.sessions.list().find((s) => s.id === chat.id);
  assert.deepEqual([after.host, after.cwd, after.note], ["A", r.src, null]);
  assert.equal(git(r.src, "status", "--porcelain"), " M a.txt");
  assert.equal(git(r.src, "stash", "list"), "");
  assert.ok(!fs.existsSync(`${r.home.B}/.claude`));
});

test("the transcript lands in the target's slug folder, subfolder included", async (t) => {
  const r = rig(t);
  await r.handoff({ to: "B", id: r.chat().id });
  const dir = `${r.home.B}/.claude/projects/${slug(r.dst)}`;
  assert.equal(fs.readFileSync(`${dir}/${CLAUDE_ID}.jsonl`, "utf8"), '{"type":"user"}\n');
  assert.equal(fs.readFileSync(`${dir}/${CLAUDE_ID}/sub.txt`, "utf8"), "sub");
});

test("an observed chat becomes an idle Canopy chat on the target", async (t) => {
  const r = rig(t);
  const moved = await r.handoff({ to: "B", source: { host: "A", session_id: CLAUDE_ID, cwd: r.src, title: "Terminal chat" } });
  assert.deepEqual([moved.host, moved.cwd, moved.status, moved.claudeSessionId, moved.title], ["B", r.dst, "idle", CLAUDE_ID, "Terminal chat"]);
  assert.equal(r.sessions.list().find((s) => s.id === moved.id).host, "B");
});

test("busy chats, same-host moves, non-Claude chats and unknown machines are refused", async (t) => {
  const r = rig(t);
  const chat = r.chat();
  await assert.rejects(r.handoff({ to: "A", id: chat.id }), { status: 409, code: "same-host" });
  await assert.rejects(r.handoff({ to: "Z", id: chat.id }), { status: 400 });
  const busy = { ...r.sessions, list: () => r.sessions.list().map((s) => ({ ...s, busy: true })) };
  const h = createHandoff({ sessions: busy, machines: () => machines, homes: (x) => r.home[x] });
  await assert.rejects(h({ to: "B", id: chat.id }), { status: 409, code: "busy" });
  const gpt = { ...r.sessions, list: () => r.sessions.list().map((s) => ({ ...s, model: "gpt-5" })) };
  await assert.rejects(createHandoff({ sessions: gpt, machines: () => machines, homes: (x) => r.home[x] })({ to: "B", id: chat.id }), { status: 409, code: "engine" });
  // B140: a chat on a second account is refused before anything is staged.
  const other = { ...r.sessions, list: () => r.sessions.list().map((s) => ({ ...s, account: "claude-work" })) };
  await assert.rejects(createHandoff({ sessions: other, machines: () => machines, homes: (x) => r.home[x] })({ to: "B", id: chat.id }), { status: 409, code: "account" });
  assert.equal(git(r.src, "stash", "list"), "");
});

test("the remote command line cds, sets env and quotes", () => {
  assert.equal(sshCommand("C:/Users/josh/My Repo", ["git", "commit-tree", "abc", "-m", "a b"], { GIT_INDEX_FILE: "C:/x/idx" }),
    'cd /d "C:\\Users\\josh\\My Repo" && set "GIT_INDEX_FILE=C:/x/idx"&& git commit-tree abc -m "a b"');
  assert.equal(sshCommand("/home/j", ["claude", "--x"]), "cd /home/j && claude --x");
});

test("a POSIX remote gets single quotes, so $, backticks and quotes stay literal", () => {
  assert.equal(sshCommand("/home/j/$HOME `id`", ["git", "-m", "it's"], { K: "a $b" }),
    "cd '/home/j/$HOME `id`' && K='a $b' git -m 'it'\\''s'");
});

test("a Windows remote quotes set values with spaces and &", () => {
  assert.equal(sshCommand("C:/r", ["git", "status"], { GIT_INDEX_FILE: "C:/My Repo/.git/i & j" }),
    'cd /d "C:\\r" && set "GIT_INDEX_FILE=C:/My Repo/.git/i & j"&& git status');
});

test("a move to a machine with no ssh target is refused before any git step", async (t) => {
  const r = rig(t);
  const list = [...machines, { name: "C", label: "c", local: false, ip: "10.0.0.9" }];
  fs.writeFileSync(`${r.src}/a.txt`, "two\n");
  const h = createHandoff({ sessions: r.sessions, machines: () => list, projects: { view: () => ({ projects: [] }) }, homes: (x) => r.home[x] ?? r.home.B, runner: localRunner() });
  await assert.rejects(h({ to: "C", id: r.chat().id }), { status: 409, code: "no-ssh" });
  assert.equal(git(r.origin, "branch", "--list", "canopy-handoff/*"), "");
  assert.equal(git(r.src, "status", "--porcelain"), " M a.txt");
});

test("a move that fails on the target leaves the uncommitted work in the source tree", async (t) => {
  const r = rig(t);
  fs.writeFileSync(`${r.dst}/c.txt`, "target only\n");
  git(r.dst, "add", "-A");
  git(r.dst, "commit", "-q", "-m", "diverge");
  fs.writeFileSync(`${r.src}/b.txt`, "source only\n");
  git(r.src, "add", "-A");
  git(r.src, "commit", "-q", "-m", "second");
  fs.writeFileSync(`${r.src}/a.txt`, "two\n");
  await assert.rejects(r.handoff({ to: "B", id: r.chat().id }), { status: 409, code: "diverged" });
  assert.equal(git(r.src, "status", "--porcelain"), " M a.txt");
  assert.equal(git(r.src, "stash", "list"), "");
});

test("a chat in a nested project moves to that project's own folder on the target", async (t) => {
  const r = rig(t);
  const projects = [
    { folders: { A: r.home.A, B: `${r.home.B}/elsewhere` } },
    { folders: { A: r.src, B: r.dst } },
  ];
  const h = createHandoff({ sessions: r.sessions, machines: () => machines, projects: { view: () => ({ projects }) }, homes: (x) => r.home[x], runner: localRunner() });
  const moved = await h({ to: "B", id: r.chat().id, skipGit: true });
  assert.equal(moved.cwd, r.dst);
});

test("sshGitHubUrl maps GitHub HTTPS URLs to SSH and ignores others", () => {
  assert.equal(sshGitHubUrl("https://github.com/joshuahillard/x"), "git@github.com:joshuahillard/x.git");
  assert.equal(sshGitHubUrl("https://github.com/joshuahillard/x/"), "git@github.com:joshuahillard/x.git");
  assert.equal(sshGitHubUrl("git@github.com:joshuahillard/x.git"), null);
  assert.equal(sshGitHubUrl("https://example.com/a/b"), null);
});

/** Wraps the local runner: records every call and fails the ones `fail` matches. */
const spyRunner = (fail = () => false) => {
  const inner = localRunner();
  const calls = [];
  return { calls, remote: inner.remote, run(host, argv, o) {
    calls.push(argv.join(" "));
    // A matched step still runs, then reports failure, so a half-done step is left behind like a real one.
    return fail(argv) ? inner.run(host, argv, o).then(() => ({ code: 1, stdout: "", stderr: "fatal: boom" })) : inner.run(host, argv, o);
  } };
};

test("a spawn failure keeps its error text", async () => {
  const r = await createRunner(() => machines.map((m) => ({ ...m, local: true }))).run("A", ["canopy-no-such-binary-xyz"]);
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /ENOENT|not found|spawn/i);
});

test("a remote machine with no home is refused before any runner call", async (t) => {
  const r = rig(t);
  const list = [machines[0], { name: "r", label: "r", local: false, ssh: "r" }];
  const projects = [{ folders: { A: r.src, r: "/srv/proj" } }];
  const spy = spyRunner();
  const h = createHandoff({ sessions: r.sessions, machines: () => list, projects: { view: () => ({ projects }) }, homes: (x) => (x === "A" ? r.home.A : null), runner: spy });
  await assert.rejects(h({ to: "r", source: { host: "A", cwd: r.src, session_id: CLAUDE_ID } }), { status: 409, code: "no-home" });
  assert.deepEqual(spy.calls, []);
});

test("a failed cherry-pick leaves the target clean so it can be retried", async (t) => {
  const r = rig(t);
  fs.writeFileSync(`${r.src}/a.txt`, "two\n");
  const spy = spyRunner((argv) => argv[1] === "cherry-pick" && argv[2] === "--no-commit");
  const h = createHandoff({ sessions: r.sessions, machines: () => machines, projects: { view: () => ({ projects: [] }) }, homes: (x) => r.home[x], runner: spy });
  await assert.rejects(h({ to: "B", id: r.chat().id }), { status: 409, code: "apply-failed", message: /boom/ });
  assert.equal(git(r.dst, "status", "--porcelain"), "");
});

test("a failed fast-forward returns the target to the branch it was on", async (t) => {
  const r = rig(t);
  git(r.src, "checkout", "-q", "-b", "feat");
  fs.writeFileSync(`${r.src}/a.txt`, "two\n");
  const spy = spyRunner((argv) => argv[1] === "merge" && argv[2] === "--ff-only");
  const h = createHandoff({ sessions: r.sessions, machines: () => machines, projects: { view: () => ({ projects: [] }) }, homes: (x) => r.home[x], runner: spy });
  await assert.rejects(h({ to: "B", id: r.chat().id }), { status: 409, code: "diverged" });
  assert.equal(git(r.dst, "rev-parse", "--abbrev-ref", "HEAD"), "main");
});

test("sshCommand rejects cmd.exe metacharacters for a Windows target", () => {
  for (const bad of ['C:/x" & calc & "', "C:/x%PATH%", "C:/x|y", "C:/x\nwhoami"]) {
    assert.throws(() => sshCommand(bad, ["git", "status"]), (e) => e.status === 400);
  }
  assert.throws(() => sshCommand("C:/x", ["git", "checkout", 'a"&calc']), (e) => e.status === 400);
  assert.equal(sshCommand("C:/x y", ["git", "status"]), "cd /d \"C:\\x y\" && git status");
  assert.doesNotThrow(() => sshCommand("/home/a&b", ["ls"]));
});

test("sshGitHubUrl ignores URLs with shell characters", () => {
  assert.equal(sshGitHubUrl('https://github.com/a/b" & calc'), null);
});
