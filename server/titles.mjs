import { envVar } from "./platform.mjs";
// Short chat titles ("synopsis") written by Haiku from the chat's asks and latest reply, like a desktop chat sidebar.
// Runs headless with hooks off and no session file, so title calls never show up as chats.
import fs from "node:fs";
import { spawn } from "node:child_process";

// Bump to retitle every chat once: cached entries without this version count as stale.
export const TITLE_VERSION = 2;
const CONCURRENCY = 2;

const PROMPT = "Write a sidebar title for this chat, like a good email subject. It names the main subject and the current work: 3 to 6 words, at most 34 characters. Use concrete nouns (the project, feature, file or system). No filler verbs such as Confirming, Continuing or Checking, and never \"chat about\". Plain words, no quotes, no ending period. Reply with the title only.\n\n";

export function asksOf(session) {
  return (session.trail ?? [])
    .filter((t) => t.kind === "ask" && t.text && t.text !== "Continuing" && !t.text.trimStart().startsWith("<"))
    .map((t) => t.text.replace(/\s+/g, " ").trim().slice(0, 400));
}

const FILLER = /^(stop|pause|cancel|yes|yep|yeah|no|nope|ok|okay|sure|continue|go|go on|go ahead|proceed|do it|keep going|next|again|retry|done|thanks?|thank you|is that it|is that all|that it|what now)( (it|that|please|now|on))?$/;
/** True when an ask says nothing about the topic: "stop", "yes", "is that it?", or a bare pasted path. */
export function isFiller(text) {
  const t = text.toLowerCase().replace(/[^a-z0-9/\\:._\s-]/g, " ").replace(/\s+/g, " ").trim();
  if (!/[a-z]/.test(t)) return true;
  if (FILLER.test(t)) return true;
  return !t.includes(" ") && /[/\\]/.test(t);
}

const firstSentence = (text) => (text.replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s/)[0] ?? "").slice(0, 200);

/** The first ask always, the latest three asks that carry a topic, and the first sentence of the latest reply. */
export function promptFor(session) {
  const asks = asksOf(session);
  const rest = asks.slice(1).filter((a) => !isFiller(a)).slice(-3);
  const say = [...(session.trail ?? [])].reverse().find((t) => t.kind === "say" && t.text);
  let out = PROMPT + `First message:\n- ${asks[0].slice(0, 300)}\n`;
  if (rest.length) out += `\nLatest messages, oldest first:\n${rest.map((a) => `- ${a.slice(0, 250)}`).join("\n")}\n`;
  if (say) out += `\nLatest assistant reply, first sentence:\n${firstSentence(say.text)}\n`;
  return out;
}

const RETRY_MS = 10 * 60_000;
// The chat list fits about 36 characters of title on one line at its narrowest width.
const MAX_TITLE = 36;
const BANNED = /no clear topic|no topic|general chat|untitled|\bunclear\b|new chat|chat about|^(confirming|continuing|checking)\b/i;

/** Title after asks 1, 2 and 3, then after every third ask, and when an idle chat has 3 or more new asks.
 *  A chat with no title, a title too long for one list line, or a title from an older version titles again;
 *  after a failed call it waits for retryAt. */
export function needsTitle(cached, n, now = Date.now(), idle = false) {
  if (!n) return false;
  if (!cached) return true;
  if (!cached.title || cached.title.length > MAX_TITLE || cached.v !== TITLE_VERSION) return !(now < cached.retryAt);
  if (n <= cached.n) return false;
  return n <= 3 || n % 3 === 0 || (idle && n - cached.n >= 3);
}

export function runClaude(prompt, { command = envVar("CLAUDE") || "claude", timeoutMs = 45_000 } = {}) {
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
  // A cut title never ends on a joining word ("steps 1-2 of", "crew on").
  const cut = (at > 0 ? head.slice(0, at) : title.slice(0, MAX_TITLE)).replace(/[\s,;:.-]+$/, "");
  return cut.replace(/(\s+(of|on|for|to|and|or|the|a|an|in|with|at|by|from|into|via))+$/i, "").replace(/[\s,;:.-]+$/, "") || cut || title.slice(0, MAX_TITLE);
};

export const cleanTitle = (raw) =>
  fitTitle(String(raw).split(/\r?\n/).map((l) => l.trim()).find(Boolean)?.replace(/^["'#*\s]+|["'.*\s]+$/g, "") ?? "");

export function createTitler({ file, run = runClaude, retryMs = RETRY_MS } = {}) {
  let cache = {};
  let last = null;
  let retry = null;
  let workers = 0;
  try { cache = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
  const queue = new Map();

  const save = () => { try { fs.writeFileSync(file, JSON.stringify(cache)); } catch {} };

  async function work() {
    while (queue.size) {
      const [key, job] = queue.entries().next().value;
      queue.delete(key);
      const old = cache[key]?.title ?? "";
      // Record the ask count and the retry time before the call so a scan during it, or soon after a failure, does not queue the chat again.
      cache[key] = { title: old, n: job.n, v: cache[key]?.v, retryAt: Date.now() + retryMs };
      save();
      let title = "";
      try { title = cleanTitle(await run(job.prompt)); } catch {}
      if (!title) {
        if (!retry) {
          retry = setTimeout(() => { retry = null; if (last) api.scan(last); }, retryMs + 50);
          retry.unref();
        }
        continue;
      }
      if (BANNED.test(title)) title = old || fitTitle(job.first);
      cache[key] = { title, n: job.n, v: TITLE_VERSION };
      save();
    }
  }

  function drain() {
    while (workers < CONCURRENCY && queue.size) {
      workers++;
      work().finally(() => { workers--; if (queue.size) drain(); });
    }
  }

  const api = {
    /** Queue every session whose asks changed enough to need a new title. Old-version titles are queued too, two calls at a time.
     *  A failed call scans again after the retry wait. */
    scan(state) {
      last = state;
      for (const [key, s] of Object.entries(state.sessions ?? {})) {
        const asks = asksOf(s);
        if (!asks.length) { delete cache[key]; continue; }
        const idle = s.status !== "working" && s.status !== "waiting";
        if (needsTitle(cache[key], asks.length, Date.now(), idle)) queue.set(key, { n: asks.length, prompt: promptFor(s), first: asks[0] });
      }
      drain();
    },
    titles() {
      return Object.fromEntries(Object.entries(cache).filter(([, v]) => v.title).map(([k, v]) => [k, v.title]));
    },
    idle: () => !workers && !queue.size,
  };
  return api;
}
