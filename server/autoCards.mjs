const shortModel = (m) => (m ? m.replace(/^claude-/, "").replace(/-\d{8}$/, "").replace(/\[.*\]$/, "") : null);
export const UNSORTED = "Unsorted";

/** The group a chat belongs to, or null when it was dropped. Project grouping uses only the topic project, never the folder. */
export function groupOf(s, groupBy) {
  if (groupBy === "machine") return s.host || "Unknown machine";
  if (groupBy === "model") return shortModel(s.model) || "Unknown model";
  if (groupBy === "single") return "All chats";
  if (s.topic_drop) return null;
  return String(s.content_project ?? "").trim() || UNSORTED;
}

const fileName = (t) => t.replace(/[\\/:*?"<>|#^[\]]/g, "-").replace(/^\.+/, "").trim() || "Board";
export { fileName };
const tagSafe = (t) => String(t).replace(/[^\p{L}\p{N}_/-]+/gu, "-").replace(/^-+|-+$/g, "");
const label = (t) => String(t).replace(/[\r\n]+/g, " ").replace(/[[\]]/g, "").trim().slice(0, 90) || "Untitled chat";

const PLACEHOLDER = "Untitled chat";
const cleanTitle = (t) => String(t ?? "").replace(/^\s*title:\s*/i, "").replace(/\s+/g, " ").trim();

/** A chat's card title: its title without a "Title:" lead; the first ask line when the title is empty or just the project name. */
export function titleOf(s, titles) {
  const project = String(s.content_project ?? "").trim().toLowerCase();
  const usable = (t) => t && t.toLowerCase() !== project;
  const named = cleanTitle(titles[s.key]);
  if (usable(named)) return named;
  const ask = cleanTitle(s.ask?.split("\n").find((l) => l.trim()));
  return usable(ask) ? ask : PLACEHOLDER;
}

const BRANCH_SKIP = new Set(["main", "master", "head", ""]);
const branchOf = (s) => { const b = String(s.git_branch ?? "").trim(); return BRANCH_SKIP.has(b.toLowerCase()) ? null : b; };
const STOP = new Set("a an and the of to in on for with is it at by from as or be this that my add fix make new use update test".split(" "));
const SAME = { push: "publish", ship: "publish", deploy: "publish", published: "publish", release: "release", releases: "release" };
const tokens = (t, project = "") => {
  const skip = new Set(String(project).toLowerCase().match(/[a-z0-9]+/g) ?? []);
  const words = (String(t).toLowerCase().match(/[a-z0-9][a-z0-9.]*/g) ?? []).map((w) => w.replace(/\.+$/, ""));
  return new Set(words.filter((w) => w && !STOP.has(w) && !skip.has(w) && !/^[\d.]+$/.test(w)).map((w) => SAME[w] ?? w));
};
const jaccard = (a, b) => {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / (a.size + b.size - n);
};
const URGENCY = { waiting: 0, working: 1, idle: 2, stale: 3, ended: 4, done: 4 };
const statusOf = (list) => list.map((s) => s.status).sort((a, b) => (URGENCY[a] ?? 5) - (URGENCY[b] ?? 5))[0];

/** Groups one board's chats into feature clusters: same branch, else same topic_feature, else similar titles. */
export function clusterChats(list, titles) {
  const parent = list.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const join = (i, j) => { parent[find(i)] = find(j); };
  const byName = new Map(), loose = [];
  list.forEach((s, i) => {
    const br = branchOf(s)?.toLowerCase(), ft = s.topic_feature ? String(s.topic_feature).trim().toLowerCase() : "";
    for (const n of new Set([br, ft].filter(Boolean))) { if (byName.has(n)) join(i, byName.get(n)); else byName.set(n, i); }
    const t = titleOf(s, titles);
    if (!br && !ft && t !== PLACEHOLDER) loose.push([i, tokens(t, s.content_project)]);
  });
  const shared = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n; };
  for (let x = 0; x < loose.length; x++) for (let y = 0; y < x; y++) if (jaccard(loose[x][1], loose[y][1]) >= 0.5 && shared(loose[x][1], loose[y][1]) >= 2) join(loose[x][0], loose[y][0]);
  const groups = new Map();
  list.forEach((s, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(s); });
  return [...groups.values()].map((chats) => {
    chats.sort((a, b) => String(a.started ?? "").localeCompare(String(b.started ?? "")));
    const keys = chats.map((c) => c.key).sort();
    return { id: keys[0], keys, chats, status: statusOf(chats) };
  });
}

export function cardTextFor(cluster, cfg, origin, titles) {
  const chats = cluster.chats;
  const first = chats[0];
  const title = label(chats.find((c) => c.topic_feature)?.topic_feature ?? chats.find((c) => branchOf(c))?.git_branch ?? titleOf(first, titles)).replace(/#/g, "");
  const tags = [];
  const add = (t) => { if (t && t !== "#" && !tags.includes(t)) tags.push(t); };
  for (const s of chats) {
    if (cfg.tags.machine && s.host) add(`#${tagSafe(s.host)}`);
    if (cfg.tags.model && shortModel(s.model)) add(`#${tagSafe(shortModel(s.model))}`);
    if (cfg.tags.branch && s.git_branch) add(`#${tagSafe(s.git_branch)}`);
  }
  const head = [title, ...tags].join(" ");
  return [head, ...chats.map((s) => `[${label(titleOf(s, titles))}](${origin}/?chat=${encodeURIComponent(s.key)})`)].join("\n");
}

/** Every chat a card links to (agent links do not count). */
export function chatKeysOf(text) {
  const keys = [];
  for (const m of String(text).matchAll(/\]\(([^)\s]+)\)/g)) {
    try {
      const u = new URL(m[1], "http://localhost");
      const k = u.searchParams.get("chat");
      if (k && !u.searchParams.has("agent") && !keys.includes(k)) keys.push(k);
    } catch {}
  }
  return keys;
}

/** The first chat a card links to, or null. */
export const chatKeyOf = (text) => chatKeysOf(text)[0] ?? null;
