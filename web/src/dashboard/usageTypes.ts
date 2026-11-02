// Contract between server/usage.mjs, server/repos.mjs and the dashboard widgets.
// Days are local calendar days, 'YYYY-MM-DD'. Range filtering happens in the client.

export type ModelDay = { tokens: number; cost: number; msgs: number };

export type UsageDay = {
  day: string;
  /** Model id, e.g. 'claude-opus-5-5' or 'gpt-6-astra'. */
  byModel: Record<string, ModelDay>;
  /** Working folder (cwd) of the chat. */
  byFolder: Record<string, { tokens: number; cost: number }>;
  /** Subagent type dispatched through the Agent or Task tool, with returned results. */
  agents: Record<string, { ok: number; failed: number }>;
  /** Distinct (session, minute) pairs that had an assistant message. */
  activeMinutes: number;
  /** Per chat: Claude session id (transcript file name) or Codex rollout id. Optional for old caches. */
  bySession?: Record<string, { tokens: number; cost: number; /** Minutes in which this chat wrote a message. Optional for old caches. */ minutes?: number; engine: 'claude' | 'codex'; folder: string; /** Chat started before Start fresh: counted in totals, left out of chat lists. */ old?: boolean }>;
  /** Active minutes per local hour 0..23. Optional for old caches. */
  hours?: number[];
  /** Tool calls by tool name, with calls whose result was an error. Optional for old caches. */
  tools?: Record<string, { calls: number; errors: number }>;
  /** Cache reads per model and what they saved versus paying the full input price, in USD. Optional for old caches. */
  cache?: Record<string, { reads: number; saved: number }>;
};

export type UsageResponse = {
  generatedAt: number;
  /** True while the first scan is still running; days hold partial data. */
  scanning: boolean;
  sources: { engine: 'claude' | 'codex'; files: number; scanned: number }[];
  days: UsageDay[];
};

export type RepoGraph = {
  path: string;
  name: string;
  /** Commits per local day over the past year. */
  days: Record<string, number>;
  total: number;
};

export type ReposResponse = { generatedAt: number; repos: RepoGraph[] };
