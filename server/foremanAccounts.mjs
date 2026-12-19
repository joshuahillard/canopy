// Foreman customers workspaces: ~/.foreman/workspaces.json lists roots whose direct subfolders holding task.md are customer accounts.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };

/** {workspace:false}, or {workspace:true, root, accounts:[{key, folder}]} when `folder` is a registered root. Accounts are sorted A to Z. */
export function foremanAccounts(folder, env = process.env) {
  const target = typeof folder === "string" && folder ? real(folder) : null;
  if (!target) return { workspace: false };
  let roots = [];
  try {
    const reg = JSON.parse(fs.readFileSync(path.join(env.FOREMAN_HOME || path.join(os.homedir(), ".foreman"), "workspaces.json"), "utf8"));
    roots = Array.isArray(reg?.workspaces) ? reg.workspaces.map((w) => (typeof w?.root === "string" ? real(w.root) : null)) : [];
  } catch {}
  if (!roots.includes(target)) return { workspace: false };
  const accounts = fs.readdirSync(target, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(target, e.name, "task.md")))
    .map((e) => ({ key: e.name, folder: path.join(target, e.name) }))
    .sort((a, b) => a.key.localeCompare(b.key));
  return { workspace: true, root: target, accounts };
}
