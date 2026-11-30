import { cliCommand } from "./codexAdapter.mjs";
import { platform, killTree } from "./platform.mjs";
import { writeAtomic } from "./jsonFile.mjs";
// Short chat titles ("synopsis") written by Haiku from the chat's asks and latest reply, like a desktop chat sidebar.
// Runs headless with hooks off and no session file, so title calls never show up as chats.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

// Bump to retitle every chat once: cached entries without this version count as stale.
export const TITLE_VERSION = 3;
const CONCURRENCY = 2;

const PROMPT = "Write a ticket-style title for this chat: a noun phrase of 2 to 5 words, at most 28 characters, naming the task. Subject first, then the kind of work as a noun. Examples: \"Tab bar redesign\", \"Sidebar working bubbles\", \"Release build failure\", \"Q3 pricing brief\". First word capitalized, the rest sentence case except proper names and acronyms. Never start with a verb (fix, help, add, update, make, run, review, check, rework, create, build, debug, investigate, write, draft, implement). No generic words such as help, question, request, issue, discussion or chat. When the first message is a pasted log, error or slash command, title the user's intent, not the pasted text. Reply with the title only.\n\n";

const BLOB_LINE = /^\s*(at\s+\S+\s*\(|\d{4}-\d\d-\d\d|\[?(error|warn|info|debug|trace)\b|traceback|\$ |>>> |[{}\[\]<]|[A-Za-z]:[\/]|\/[\w.-]+\/|\s{4,}\S)/i;

/** The words that carry the user's intent: drops a leading slash command, image placeholders, fenced code and
 *  log or stack lines of a pasted blob. A blob with no intent line left keeps its first line. */
export function intentOf(text) {
  const t = String(text).replace(/```[\s\S]*?(```|$)/g, "\n").replace(/\[(Image|Pasted text)[^\]]*\]/gi, " ").replace(/^\s*\/[\w:-]+\s*/, "");
  const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const prose = lines.filter((l) => !BLOB_LINE.test(l) && /[a-z]{3}/i.test(l));
  return (prose.length ? prose : lines).slice(0, 3).join(" ").replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
}

const firstAskTs = (s) => (s.trail ?? []).find((t) => t.kind === "ask")?.ts;

export function asksOf(session) {
  return (session.trail ?? [])
    .filter((t) => t.kind === "ask" && t.text && t.text !== "Continuing" && !t.text.trimStart().startsWith("<"))
    .map((t) => intentOf(t.text).slice(0, 400))
    .filter(Boolean);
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
// A chat whose model title and fallback are both generic stops asking after this many tries.
const MAX_GENERIC = 3;
// A safety cap only: the prompt asks for 28 characters, and tabs and rows fade a longer title.
const MAX_TITLE = 40;
const BANNED = /^(help|question|greeting|hello|hi|request|issue)\b|^(test|chat)$|\b(chat start|check-?in)$|no clear topic|no topic|general chat|untitled|\bunclear\b|new chat|chat about|^(confirming|continuing|checking)\b/i;

// A run or a single word names no task: "Scheduled daily run", "Nightly run on Main-PC", "Inbox".
const RUN_TITLE = /^((scheduled|daily|weekly|nightly|automated|hourly)\s+)*run(\s+(on|at|for|of)\b.*)?$/i;
export const isGenericTitle = (t) => BANNED.test(t) || !/\s/.test(t.trim()) || RUN_TITLE.test(t.trim());

/** Makes a title distinct from the other chats' titles with the chat's start date ("Daily inbox summary, Nov 22"), then a counter, all within MAX_TITLE. */
export function distinctTitle(title, taken, startTs) {
  const used = (t) => taken.has(t.toLowerCase().trim());
  if (!used(title)) return title;
  const d = new Date(startTs);
  const date = Number.isNaN(d.getTime()) ? "" : `, ${d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`;
  const fit = (suffix) => {
    const room = Math.max(1, MAX_TITLE - suffix.length);
    const at = title.slice(0, room + 1).lastIndexOf(" ");
    return (title.length <= room ? title : at > 0 ? title.slice(0, at) : title.slice(0, room)).replace(/[\s,;:.-]+$/, "") + suffix;
  };
  let out = date ? fit(date) : title;
  for (let i = 2; used(out); i++) out = fit(`${date} ${i}`);
  return out;
}

/** A chat is titled once, after its first ask, and keeps that title (Josh 2026-11-03: titles must not change mid chat).
 *  A chat with no title or a title from an older version titles again;
 *  after a failed call it waits for retryAt. */
export function needsTitle(cached, n, now = Date.now()) {
  if (!n) return false;
  if (!cached) return true;
  // A chat capped on generic titles waits for a new ask and titles it at once; any other retry waits for retryAt.
  if (!cached.title || cached.v !== TITLE_VERSION) return (cached.generic ?? 0) >= MAX_GENERIC ? n > cached.n : !(now < cached.retryAt);
  return false;
}

// Hooks stay off. The setting is passed as a file because a Windows .cmd launcher runs through cmd.exe, which takes no quotes.
const NO_HOOKS = path.join(os.tmpdir(), "canopy-title-settings.json");

export function runClaude(prompt, { command = cliCommand("claude"), timeoutMs = 45_000, model = "haiku" } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      fs.writeFileSync(NO_HOOKS, JSON.stringify({ disableAllHooks: true }));
      const [file, args, extra] = platform.runCommand(command[0], [
        ...command.slice(1), "-p", "--model", model, "--no-session-persistence", "--setting-sources", "",
        "--settings", NO_HOOKS, "--tools", "",
      ]);
      child = spawn(file, args, { stdio: "pipe", windowsHide: true, cwd: os.tmpdir(), ...extra });
    } catch (e) { reject(e); return; }
    let out = "";
    const timer = setTimeout(() => { killTree(child); reject(new Error("title timeout")); }, timeoutMs);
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
  const sentence = title.split(/(?<=[.!?])\s/)[0].replace(/[.!?]$/, "");
  if (sentence.length <= MAX_TITLE) return sentence;
  const head = title.slice(0, MAX_TITLE + 1);
  const at = head.lastIndexOf(" ");
  // A cut title never ends on a joining word ("steps 1-2 of", "crew on").
  const cut = (at > 0 ? head.slice(0, at) : title.slice(0, MAX_TITLE)).replace(/[\s,;:.-]+$/, "");
  return cut.replace(/(\s+(of|on|for|to|and|or|the|a|an|in|with|at|by|from|into|via))+$/i, "").replace(/[\s,;:.-]+$/, "") || cut || title.slice(0, MAX_TITLE);
};

const TRAIL = /(\s+(request|inquiry|question|discussion|chat|help|session|conversation|iteration|task|stuff|of|on|for|to|and|or|the|a|an|in|with|at|by|from|into|via))+$/i;
const LEAD = /^(help with|working on|fix|help|add|update|make|run|review|check|rework|create|build|debug|investigate|write|draft|implement|the|a|an)\s+/i;
const MAX_WORDS = 6;
const JOIN = /^(for|on|of|with|in|at|from|via|into|by|to|and|so|because|that)$/i;

/** Sentence case: when every long word is Capitalized (Title Case), plain Capitalized words after the first are lowercased; acronyms, digits and names with inner capitals stay. */
const sentenceCase = (title) => {
  const words = title.split(" ");
  const titleCased = words.length > 2 && words.filter((w) => w.length > 3).every((w) => /^[A-Z]/.test(w));
  return titleCased ? words.map((w, i) => (i > 0 && /^[A-Z][a-z]+$/.test(w) ? w.toLowerCase() : w)).join(" ") : title;
};

export const cleanTitle = (raw) => {
  let t = String(raw).split(/\r?\n/).map((l) => l.trim()).find(Boolean)?.replace(/^["'#*\s]+|["'.*\s]+$/g, "") ?? "";
  t = t.replace(/^title:\s*/i, "");
  // A leading verb or article goes, as long as two words remain.
  for (let m; (m = LEAD.exec(t)) && t.slice(m[0].length).split(/\s+/).length >= 2;) t = t.slice(m[0].length);
  let words = t.split(/\s+/);
  // Too long: end the title before its first trailing clause ("Tab bar redesign for the new theme") instead of mid-phrase.
  if (words.length > MAX_WORDS || t.length > MAX_TITLE) {
    const at = words.findIndex((w, i) => i >= 2 && JOIN.test(w));
    if (at > 0) words = words.slice(0, at);
  }
  const out = fitTitle(sentenceCase(words.slice(0, MAX_WORDS).join(" ").replace(TRAIL, "").trim())).replace(TRAIL, "");
  return out.charAt(0).toUpperCase() + out.slice(1);
};

/** Fallback when the model gives nothing usable: the first ask cut to six words, no leading politeness or verbs. */
export const fallbackTitle = (ask) => cleanTitle(intentOf(ask).replace(/^((please|can you|could you|i want you to|i need you to|i want to|let'?s|rework|the whole)\s+)+/i, ""));

export function createTitler({ file, run = runClaude, retryMs = RETRY_MS } = {}) {
  let cache = {};
  let last = null;
  let retry = null;
  let workers = 0;
  try { cache = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
  const queue = new Map();

  const save = () => { try { writeAtomic(file, JSON.stringify(cache)); } catch {} };

  // One timer, aimed at the earliest retryAt among chats still waiting on a title whose asks are still in the trail.
  function rearm() {
    const due = Object.entries(cache).filter(([k, v]) => (!v.title || v.v !== TITLE_VERSION) && (v.generic ?? 0) < MAX_GENERIC && v.retryAt
      && (!last || asksOf(last.sessions?.[k] ?? {}).length)).map(([, v]) => v.retryAt);
    clearTimeout(retry);
    retry = null;
    if (!due.length) return;
    retry = setTimeout(() => { retry = null; if (last) api.scan(last); if (api.idle()) rearm(); }, Math.max(0, Math.min(...due) - Date.now()) + 50);
    retry.unref();
  }

  async function work() {
    while (queue.size) {
      const [key, job] = queue.entries().next().value;
      queue.delete(key);
      const old = cache[key]?.title ?? "";
      // Record the ask count and the retry time before the call so a scan during it, or soon after a failure, does not queue the chat again.
      cache[key] = { title: old, n: job.n, v: cache[key]?.v, retryAt: Date.now() + retryMs, generic: job.n > (cache[key]?.n ?? 0) ? 0 : cache[key]?.generic };
      save();
      let title = "";
      try { title = cleanTitle(await run(job.prompt)); } catch {}
      const modelGeneric = !!title && isGenericTitle(title);
      if (modelGeneric) title = old || fallbackTitle(job.first);
      // No title, or only a generic one: the entry keeps its retryAt and the retry timer scans again.
      if (!title || isGenericTitle(title)) {
        if (modelGeneric) { cache[key].generic = (cache[key].generic ?? 0) + 1; save(); }
        rearm();
        continue;
      }
      title = distinctTitle(title, new Set(Object.entries(cache).filter(([k]) => k !== key).map(([, v]) => v.title?.toLowerCase().trim())), job.start);
      cache[key] = { title, n: job.n, v: TITLE_VERSION };
      save();
      // The timer may have fired for this chat; aim it at the next chat still waiting.
      rearm();
    }
  }

  function drain() {
    while (workers < CONCURRENCY && queue.size) {
      workers++;
      work().finally(() => { workers--; if (queue.size) drain(); });
    }
  }

  const api = {
    /** Queue every session that has no title yet. Old-version titles are queued too, two calls at a time.
     *  A failed call scans again after the retry wait. */
    scan(state) {
      last = state;
      for (const [key, s] of Object.entries(state.sessions ?? {})) {
        const asks = asksOf(s);
        // A long turn can push every ask out of the trail; the saved title stays.
        if (!asks.length) continue;
        if (needsTitle(cache[key], asks.length)) queue.set(key, { n: asks.length, prompt: promptFor(s), first: asks[0], start: firstAskTs(s) });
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
