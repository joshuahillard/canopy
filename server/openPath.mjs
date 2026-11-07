// Opens a file:/// link from a chat on this PC. A folder opens, a file that is only viewed (picture, PDF, text)
// opens in its default app, and any other file is shown selected in its folder. Nothing is ever run.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { platform } from "./platform.mjs";

const VIEW = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".pdf", ".md", ".txt", ".log", ".json", ".csv"]);
const fail = (status, message) => Object.assign(new Error(message), { status });

export function pathFromHref(href) {
  let url;
  try { url = new URL(String(href)); } catch { throw fail(400, "Not a link."); }
  if (url.protocol !== "file:" || (url.host && url.host !== "localhost")) throw fail(400, "Only file links on this PC open here.");
  return fileURLToPath(url);
}

/** [command, args, how] for a path. Windows paths cannot hold quotes, so the verbatim quoting is safe. */
export function openCommand(p, isDir, plat = platform) {
  const view = isDir || VIEW.has(path.extname(p).toLowerCase());
  if (plat.win) return ["explorer.exe", [view ? `"${p}"` : `/select,"${p}"`], view ? (isDir ? "folder" : "file") : "revealed"];
  if (plat.mac) return ["open", view ? [p] : ["-R", p], view ? (isDir ? "folder" : "file") : "revealed"];
  return ["xdg-open", [view ? p : path.dirname(p)], view ? (isDir ? "folder" : "file") : "revealed"];
}

export function openPath(href, { spawn, plat = platform }) {
  const p = pathFromHref(href);
  let stat;
  try { stat = fs.statSync(p); } catch { throw fail(404, `Not found: ${p}`); }
  const [cmd, args, how] = openCommand(p, stat.isDirectory(), plat);
  spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: false, windowsVerbatimArguments: plat.win }).unref();
  return { opened: how, path: p };
}
