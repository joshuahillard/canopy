// Lists subfolders on this machine for the new-chat folder browser. Directories only, never file contents.
import fs from "node:fs";
import { platform as realPlatform } from "./platform.mjs";

const CAP = 500;

export function createFsBrowse({ platform = realPlatform, readdir = fs.readdirSync, stat = fs.statSync, exists = fs.existsSync } = {}) {
  const p = platform.path;
  const roots = () => platform.win
    ? Array.from({ length: 26 }, (_, i) => `${String.fromCharCode(65 + i)}:\\`).filter((d) => exists(d))
    : ["/"];

  // Returns { status, body } so the route and the tests share one code path.
  function dirs(input) {
    const raw = typeof input === "string" ? input.trim() : "";
    const dev = p.join(platform.home, "Developer");
    const hasDev = () => { try { return stat(dev).isDirectory(); } catch { return false; } };
    if (/^(\\|\/){2}/.test(raw)) return { status: 400, body: { error: "network and device paths are not allowed" } };
    const target = raw === "" ? (hasDev() ? dev : platform.home) : raw;
    if (!p.isAbsolute(target)) return { status: 400, body: { error: "path must be absolute" } };
    const dir = p.resolve(target);
    let entries;
    try {
      if (!stat(dir).isDirectory()) return { status: 400, body: { error: "not a folder" } };
      entries = readdir(dir, { withFileTypes: true });
    } catch (err) {
      return { status: err.code === "ENOENT" || err.code === "ENOTDIR" ? 404 : 400, body: { error: err.code === "ENOENT" ? "folder not found" : "cannot read folder" } };
    }
    const list = entries
      .filter((e) => !e.name.startsWith("."))
      .filter((e) => { if (e.isDirectory()) return true; try { return e.isSymbolicLink() && stat(p.join(dir, e.name)).isDirectory(); } catch { return false; } })
      .map((e) => ({ name: e.name, path: p.join(dir, e.name) }))
      .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.name.localeCompare(b.name));
    const up = p.dirname(dir);
    return { status: 200, body: { path: dir, parent: up === dir ? null : up, home: platform.home, sep: p.sep, entries: list.slice(0, CAP), truncated: list.length > CAP, roots: roots(),
      suggestions: [{ name: p.basename(platform.home) || platform.home, path: platform.home }, ...(hasDev() ? [{ name: "Developer", path: dev }] : [])] } };
  }
  return { dirs };
}
