import fs from "node:fs";
import path from "node:path";
import { claudeProjects, codexSessions } from "./homes.mjs";
import { platform } from "./platform.mjs";

const fail = (status, error) => Object.assign(new Error(error), { status });
const fold = (p) => (platform.win ? p.toLowerCase() : p);
export const sameHost = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

/** True when `target` is strictly inside `root` (both already real paths). */
function isInside(root, target) {
  const rel = path.relative(fold(root), fold(target));
  return !!rel && rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel);
}

/** Real path of a transcript that is a .jsonl file under one of the roots; throws 400 otherwise, null if missing. */
export function guardTranscript(file, roots = [claudeProjects(), codexSessions()]) {
  if (typeof file !== "string" || path.extname(file).toLowerCase() !== ".jsonl") throw fail(400, "transcript is not a .jsonl file");
  let real;
  try { real = fs.realpathSync(file); } catch { return null; }
  if (path.extname(real).toLowerCase() !== ".jsonl") throw fail(400, "transcript is not a .jsonl file");
  for (const r of roots) {
    let rr;
    try { rr = fs.realpathSync(r); } catch { continue; }
    if (isInside(rr, real)) return { real, root: rr };
  }
  throw fail(400, "transcript is outside the allowed folders");
}

export function deleteChat({ key, state, sessions, localName, roots }) {
  if (typeof key !== "string" || !key) throw fail(400, "key required");
  const live = key.startsWith("live:") ? key.slice(5) : null;
  let hosted = live;
  let ses = live ? null : state.sessions[key];
  if (live) {
    let meta;
    try { meta = sessions.get(live, 0).session; } catch { throw fail(404, "unknown chat"); }
    ses = Object.values(state.sessions).find((s) => s.session_id && s.session_id === meta.claudeSessionId && sameHost(s.host, meta.host)) ?? null;
  } else {
    if (!ses) throw fail(404, "unknown chat");
    // A moved chat keeps its Claude session id on the new machine, so the host must match too.
    hosted = sessions.list().find((s) => s.claudeSessionId && s.claudeSessionId === ses.session_id && sameHost(s.host, ses.host))?.id ?? null;
  }
  const removed = [];
  const local = !!ses && sameHost(ses.host, localName);
  if (local && ses.transcript_path) {
    const g = guardTranscript(ses.transcript_path, roots);
    if (g) {
      fs.rmSync(g.real, { force: true });
      removed.push(g.real);
      const dir = path.join(path.dirname(g.real), String(ses.session_id));
      if (/^[\w-]+$/.test(String(ses.session_id))) {
        let rd;
        try { rd = fs.realpathSync(dir); } catch { rd = null; }
        if (rd && isInside(g.root, rd) && fs.statSync(rd).isDirectory()) { fs.rmSync(rd, { recursive: true, force: true }); removed.push(rd); }
      }
    }
  }
  if (hosted) { try { sessions.remove(hosted); removed.push(`session:${hosted}`); } catch { /* already gone */ } }
  // A local transcript that is already gone counts as deleted.
  if (!removed.length && !local) throw fail(409, "transcript is not on this machine");
  // key: the hook key now gone, so the server can stop listing it.
  return { ok: true, removed, key: live ? (ses ? `${ses.host}:${ses.session_id}` : null) : key };
}
