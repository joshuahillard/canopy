// Which MonoCode chats a person typed in. MonoCode tags each message an agent sends with appRequestId, and an
// automation's chat opens with the automation's prompt, so a chat with neither of those left over was typed in.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const defaultFile = () => process.env.CANOPY_MONOCODE_DB ?? (process.platform === "win32"
  ? path.join(process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"), "com.monocode.desktop", "monocode.db")
  : process.platform === "darwin"
    ? path.join(os.homedir(), "Library", "Application Support", "com.monocode.desktop", "monocode.db")
    : path.join(os.homedir(), ".local", "share", "com.monocode.desktop", "monocode.db"));

const SQL = `SELECT provider_session_id AS id, updated_at AS at,
  (SELECT count(*) FROM json_each(blocks_json) WHERE json_extract(value, '$.role') = 'user' AND json_extract(value, '$.appRequestId') IS NULL)
    - (automation_id IS NOT NULL) AS typed
  FROM sessions WHERE provider_session_id IS NOT NULL AND updated_at >= ?`;

/** Returns lookup(sessionId): true when typed in, false when only agents or an automation wrote to it, undefined when MonoCode does not know it. */
export function createMonocodeChats({ file = defaultFile(), every = 10_000, now = Date.now } = {}) {
  const typed = new Map();
  let since = 0, checked = -Infinity;
  // Opened per read and closed, so Windows never sees MonoCode's file held open.
  const refresh = () => {
    if (!fs.existsSync(file)) return;
    let db;
    try {
      db = new (process.getBuiltinModule("node:sqlite").DatabaseSync)(file, { readOnly: true });
      for (const r of db.prepare(SQL).all(since)) {
        typed.set(r.id, r.typed > 0);
        since = Math.max(since, r.at);
      }
    } catch {} finally { db?.close(); }
  };
  return (id) => {
    if (now() - checked >= every) { checked = now(); refresh(); }
    return typed.get(id);
  };
}
