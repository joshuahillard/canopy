import fs from "node:fs";

// Scripted `claude -p` runs write "entrypoint":"sdk-cli" into their transcript; typed chats do not.
// Sessions Canopy started itself also run as sdk-cli, but they are chats.
const ENTRYPOINT = /"entrypoint"\s*:\s*"([\w-]+)"/;
const HEAD_BYTES = 256 * 1024;
const MISS_MS = 30_000;

export function readEntrypoint(file) {
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(HEAD_BYTES);
    const n = fs.readSync(fd, buf, 0, HEAD_BYTES, 0);
    return ENTRYPOINT.exec(buf.toString("utf8", 0, n))?.[1] ?? null;
  } catch { return null; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
}

/** Fixes `headless` in the served state: Canopy-started sessions are chats, and a session the tailer has not
 *  reported falls back to reading its transcript when that file exists on this machine. */
export function createHeadless({ read = readEntrypoint, now = Date.now } = {}) {
  const found = new Map();
  const missed = new Map();
  const lookup = (file) => {
    if (found.has(file)) return found.get(file);
    if (now() - (missed.get(file) ?? -Infinity) < MISS_MS) return null;
    const e = read(file);
    if (e) found.set(file, e); else missed.set(file, now());
    return e;
  };
  return {
    apply(state, canopyIds = []) {
      const own = new Set(canopyIds);
      let out = null;
      for (const [key, ses] of Object.entries(state.sessions)) {
        const entrypoint = ses.entrypoint ?? (ses.transcript_path ? lookup(ses.transcript_path) : null);
        const headless = entrypoint === "sdk-cli" && !own.has(ses.session_id);
        if (headless === ses.headless && entrypoint === ses.entrypoint) continue;
        out ??= { ...state, sessions: { ...state.sessions } };
        out.sessions[key] = { ...ses, entrypoint, headless };
      }
      return out ?? state;
    },
  };
}
