import fs from "node:fs";
import { isRunPrompt } from "../shared/reduce.mjs";

const HEAD_BYTES = 256 * 1024;
const MISS_MS = 30_000;

/** The first prompt typed into a transcript, or null. */
export function readFirstPrompt(file) {
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(HEAD_BYTES);
    const n = fs.readSync(fd, buf, 0, HEAD_BYTES, 0);
    for (const line of buf.toString("utf8", 0, n).split("\n")) {
      try {
        const record = JSON.parse(line);
        if (record.type !== "user") continue;
        const c = record.message?.content;
        const text = typeof c === "string" ? c : Array.isArray(c) ? c.find((p) => p?.type === "text")?.text : null;
        if (text) return text;
      } catch { /* a cut last line */ }
    }
    return null;
  } catch { return null; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
}

/** Fixes `headless` in the served state: Canopy-started sessions are chats, then `typedIn(id)` (what the chat app knows:
 *  true when a person typed, false when only agents did, undefined when unknown), then a session whose prompts the hooks
 *  missed falls back to the first prompt in its transcript when that file is on this machine. */
export function createHeadless({ read = readFirstPrompt, now = Date.now, typedIn = () => undefined } = {}) {
  const found = new Map();
  const missed = new Map();
  const lookup = (file) => {
    if (found.has(file)) return found.get(file);
    if (now() - (missed.get(file) ?? -Infinity) < MISS_MS) return null;
    const p = read(file);
    if (p) found.set(file, p); else missed.set(file, now());
    return p;
  };
  return {
    apply(state, canopyIds = [], hidden = []) {
      const own = new Set(canopyIds);
      const forced = new Set(hidden);
      let out = null;
      for (const [key, ses] of Object.entries(state.sessions)) {
        const unseen = !ses.typed && !ses.ran && !!ses.transcript_path;
        const typed = typedIn(ses.session_id);
        const headless = forced.has(ses.session_id) || (!own.has(ses.session_id) && (typed !== undefined ? !typed : ses.headless || (unseen && isRunPrompt(lookup(ses.transcript_path)))));
        if (headless === ses.headless) continue;
        out ??= { ...state, sessions: { ...state.sessions } };
        out.sessions[key] = { ...ses, headless };
      }
      return out ?? state;
    },
  };
}
