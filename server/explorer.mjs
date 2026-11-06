import nodeFs from "node:fs";
import path from "node:path";

const fail = (status, message) => Object.assign(new Error(message), { status });
const SKIP = new Set([".git", "node_modules"]);

export function createExplorer({ fs = nodeFs } = {}) {
  const inside = (base, target) => { const r = path.relative(base, target); return r === "" || (!r.startsWith("..") && !path.isAbsolute(r)); };

  // Resolve rel under root; the nearest existing ancestor must stay inside root after symlinks.
  function resolve(root, rel) {
    if (typeof rel !== "string" || rel.includes("\0")) throw fail(400, "bad path");
    if (path.isAbsolute(rel)) throw fail(400, "path outside folder");
    const base = path.resolve(root);
    const target = path.resolve(base, rel);
    if (!inside(base, target)) throw fail(400, "path outside folder");
    let probe = target;
    while (!fs.existsSync(probe)) probe = path.dirname(probe);
    if (!inside(fs.realpathSync(base), fs.realpathSync(probe))) throw fail(400, "path outside folder");
    return target;
  }

  return {
    list(root, rel = "") {
      const dir = resolve(root, rel);
      let items;
      try { items = fs.readdirSync(dir, { withFileTypes: true }); }
      catch (err) { throw fail(err.code === "ENOENT" || err.code === "ENOTDIR" ? 404 : 500, err.message); }
      const real = fs.realpathSync(path.resolve(root));
      // A linked folder (symlink or junction) counts as a folder when it resolves to one inside the root.
      const linkedDir = (e) => {
        if (!e.isSymbolicLink()) return false;
        try { const t = path.join(dir, e.name); return fs.statSync(t).isDirectory() && inside(real, fs.realpathSync(t)); } catch { return false; }
      };
      const entries = items.filter((e) => !SKIP.has(e.name)).map((e) => ({ name: e.name, dir: e.isDirectory() || linkedDir(e) }))
        .sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
      return { entries };
    },
    create(root, rel, isDir) {
      if (!rel || path.resolve(root, rel) === path.resolve(root)) throw fail(400, "name required");
      const target = resolve(root, rel);
      try {
        if (isDir) fs.mkdirSync(target);
        else fs.writeFileSync(target, "", { flag: "wx" });
      } catch (err) {
        if (err.code === "EEXIST") throw fail(409, "already exists");
        if (err.code === "ENOENT") throw fail(404, "parent folder missing");
        throw fail(500, err.message);
      }
      return { ok: true };
    },
  };
}
