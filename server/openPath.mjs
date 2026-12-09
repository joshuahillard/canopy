// Opens a file:/// link from a chat on this PC. A folder opens, a file that is only viewed (picture, PDF, text)
// opens in its default app, and any other file is shown selected in its folder. Nothing is ever run.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { platform } from "./platform.mjs";
import { fail } from "./http.mjs";

const VIEW = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".pdf", ".md", ".txt", ".log", ".json", ".csv"]);
const refuse = () => fail(400, "Only file links on this PC open here.");

export function pathFromHref(href, plat = platform) {
  let url;
  try { url = new URL(String(href)); } catch { throw fail(400, "Not a link."); }
  if (url.protocol !== "file:" || (url.host && url.host !== "localhost")) throw refuse();
  let p;
  try { p = fileURLToPath(url); } catch { throw refuse(); }
  // A network share, or a second colon after the drive (an alternate data stream such as evil.exe:.png), never opens.
  if (p.startsWith("\\\\") || p.startsWith("//") || (plat.win && p.slice(2).includes(":"))) throw refuse();
  return p;
}

/** Opens the path and resolves once the opener has started, so a missing opener is an error, not a crash. `reveal` only ever shows it selected in its folder. */
export function openPath(href, { spawn, plat = platform, reveal = false }) {
  const p = pathFromHref(href, plat);
  let stat;
  try { stat = fs.statSync(p); } catch { throw fail(404, `Not found: ${p}`); }
  const app = stat.isDirectory() && plat.mac && /\.app$/i.test(p.replace(/[\\/]+$/, ""));
  const view = !reveal && ((stat.isDirectory() && !app) || VIEW.has(path.extname(p).toLowerCase()));
  const [cmd, args, opts] = plat.openPathCommand(p, view);
  const how = app || reveal ? "revealed" : stat.isDirectory() ? "folder" : view ? "file" : "revealed";
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { detached: true, stdio: "ignore", ...opts });
    child.once("error", (err) => reject(fail(500, `Could not open it: ${err.message}`)));
    child.once("spawn", () => { child.unref(); resolve({ opened: how, path: p }); });
  });
}
