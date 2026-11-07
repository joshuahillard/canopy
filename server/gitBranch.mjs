// Lists and switches the local git branches of a project folder. Arguments go to git as an array, never through a shell.
import { execFile } from "node:child_process";

const fail = (status, message) => Object.assign(new Error(message), { status });

const run = (folder, args) => new Promise((resolve, reject) => {
  execFile("git", ["-C", folder, ...args], { timeout: 10_000, windowsHide: true }, (err, stdout) => err ? reject(err) : resolve(stdout.trim()));
});

export async function branches(folder, git = run) {
  try {
    const list = await git(folder, ["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads"]);
    const current = await git(folder, ["symbolic-ref", "--short", "HEAD"]).catch(() => git(folder, ["rev-parse", "--abbrev-ref", "HEAD"]));
    return { current, branches: list.split(/\r?\n/).filter(Boolean) };
  } catch {
    throw fail(409, "This folder is not a git repository.");
  }
}

export async function checkout(folder, name, git = run) {
  const found = await branches(folder, git);
  if (typeof name !== "string" || !found.branches.includes(name)) throw fail(400, "That branch does not exist in this folder.");
  if (await git(folder, ["status", "--porcelain"])) throw fail(409, "This folder has uncommitted changes. Commit or stash them before switching branches.");
  try { await git(folder, ["switch", name]); } catch (err) { throw fail(409, `Could not switch branches: ${String(err.stderr || err.message).trim()}`); }
  return branches(folder, git);
}
