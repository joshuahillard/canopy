// Short chat titles ("synopsis") written by Haiku from the user's asks, like a desktop chat sidebar.
// Runs headless with hooks off and no session file, so title calls never show up as chats.
import fs from "node:fs";
import { spawn } from "node:child_process";

const PROMPT = "Write a 3 to 5 word title, at most 34 characters, that sums up this chat for a sidebar list. Plain words, no quotes, no ending period. Reply with the title only.\n\nThe user's messages, oldest first:\n";

export function asksOf(session) {
  return (session.trail ?? [])
    .filter((t) => t.kind === "ask" && t.text && t.text !== "Continuing" && !t.text.trimStart().startsWith("<"))
    .map((t) => t.text.replace(/\s+/g, " ").trim().slice(0, 400));
}

const RETRY_MS = 10 * 60_000;
// The chat list fits about 36 characters of title on one line at its narrowest width.
const MAX_TITLE = 36;

/** Title again while a chat is young (asks 1 to 3), then every 5 asks. A chat with no title, or a title too long for one
 *  list line (stored before the cap), titles again; after a failed call it waits for retryAt. */
export function needsTitle(cached, n, now = Date.now()) {
  if (!n) return false;
  if (!cached) return true;
  if (!cached.title || cached.title.length > MAX_TITLE) return !(now < cached.retryAt);
  return (cached.n < 3 && n > cached.n) || n >= cached.n + 5;
}

export function runClaude(prompt, { command = process.env.AGENT_WATCH_CLAUDE || "claude", timeoutMs = 45_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [
      "-p", "--model", "haiku", "--no-session-persistence", "--setting-sources", "",
      "--settings", '{"disableAllHooks":true}', "--tools", "",
    ], { stdio: "pipe", windowsHide: true, cwd: process.env.TEMP || undefined });
    let out = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error("title timeout")); }, timeoutMs);
    child.stdout.on("data", (d) => { out += d; });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}`));
      resolve(out);
    });
    child.stdin.end(prompt);
  });
}

/** Keeps whole words up to MAX_TITLE characters, so every synopsis is one line in the chat list. */
export const fitTitle = (title) => {
  if (title.length <= MAX_TITLE) return title;
  const head = title.slice(0, MAX_TITLE + 1);
  const at = head.lastIndexOf(" ");
  return (at > 0 ? head.slice(0, at) : title.slice(0, MAX_TITLE)).replace(/[\s,;:.-]+$/, "") || title.slice(0, MAX_TITLE);
};

export const cleanTitle = (raw) =>
  fitTitle(String(raw).split(/\r?\n/).map((l) => l.trim()).find(Boolean)?.replace(/^["'#*\s]+|["'.*\s]+$/g, "") ?? "");

export function createTitler({ file, run = runClaude, retryMs = RETRY_MS } = {}) {
  let cache = {};
  let last = null;
  let retry = null;
  try { cache = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
  const queue = new Map();
  let busy = false;

  const save = () => { try { fs.writeFileSync(file, JSON.stringify(cache)); } catch {} };

  async function drain() {
    if (busy) return;
    busy = true;
    while (queue.size) {
      const [key, asks] = queue.entries().next().value;
      queue.delete(key);
      const picked = asks.length > 4 ? [asks[0], ...asks.slice(-3)] : asks;
      // Record the ask count and the retry time before the call so a scan during it, or soon after a failure, does not queue the chat again.
      cache[key] = { title: cache[key]?.title ?? "", n: asks.length, retryAt: Date.now() + retryMs };
      save();
      let title = "";
      try { title = cleanTitle(await run(PROMPT + picked.map((a) => `- ${a}`).join("\n"))); } catch {}
      if (title) { cache[key] = { title, n: asks.length }; save(); }
      else if (!cache[key].title && !retry) {
        retry = setTimeout(() => { retry = null; if (last) api.scan(last); }, retryMs + 50);
        retry.unref();
      }
    }
    busy = false;
  }

  const api = {
    /** Queue every session whose asks changed enough to need a new title. A failed call scans again after the retry wait. */
    scan(state) {
      last = state;
      for (const [key, s] of Object.entries(state.sessions ?? {})) {
        const asks = asksOf(s);
        if (!asks.length) { delete cache[key]; continue; }
        if (needsTitle(cache[key], asks.length)) queue.set(key, asks);
      }
      void drain();
    },
    titles() {
      return Object.fromEntries(Object.entries(cache).filter(([, v]) => v.title).map(([k, v]) => [k, v.title]));
    },
    idle: () => !busy && !queue.size,
  };
  return api;
}
