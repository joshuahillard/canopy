export type SessionStatus = "working" | "idle" | "waiting" | "ended" | "stale";
/** cacheWrite contains 5-minute writes (or legacy writes with unknown TTL), excluding cacheWrite1h. */
export interface Tokens { input: number; output: number; cacheRead: number; cacheWrite: number; cacheWrite1h: number }

export interface Trail {
  ts: string;
  kind: "ask" | "tool" | "tool_done" | "dispatch" | "message" | "start" | "end" | "say";
  text: string;
  tool_name?: string;
  tool_use_id?: string;
  agent_id?: string;
  /** Session iterations value when the entry was recorded (0 before the first ask). */
  iteration: number;
}

export interface CurrentTool {
  name: string;
  summary: string;
  /** The full first line of a Bash command, so a permission request shows what will run. */
  command?: string | null;
  tool_use_id: string | null;
  since: string;
}

export interface Subagent {
  model: string | null;
  tokens: Tokens;
  tokensByModel: Record<string, Tokens>;
  usageMessageIds: string[];
  agent_id: string;
  agent_type: string | null;
  /** Model a Codex or Cursor wrapper ran, from its transcript. */
  engine_model?: string;
  /** Tokens the wrapper's engine reported in its output (codex "tokens used", cursor-agent JSON usage). */
  engine_tokens?: number;
  /** agent_id of the dispatching subagent for crew, else the session key. */
  parent: string;
  prompt: string | null;
  description: string | null;
  /** First line of the dispatch prompt when it starts with "Reason:", prefix removed. */
  reason: string | null;
  started: string;
  last_seen?: string;
  ended: string | null;
  status: "working" | "waiting" | "done";
  current_tool: CurrentTool | null;
  tool_count: number;
  last_message: string | null;
  trail: Trail[];
  /** Set when /api/state cut trail to its last entries; the full trail is at /api/trail. */
  trail_summary?: TrailSummary;
}

export interface TrailSummary {
  tools: number;
  edits: number;
  last: { ts: string; text: string } | null;
  files: string[];
  total: number;
}

export interface PendingDispatch {
  tool_use_id: string | null;
  agent_type: string | null;
  prompt: string;
  description: string | null;
  reason: string | null;
  /** agent_id of the subagent that dispatched this, or null when the session did. */
  by: string | null;
}

export interface Session {
  key: string;
  host: string;
  session_id: string;
  /** Claude account id whose config folder holds the transcript; the server sets it for chats started elsewhere. */
  account?: string | null;
  cwd: string | null;
  project: string | null;
  /** Content project (git repo or vault area) from usage facts, when known. */
  content_project?: string | null;
  /** Folder the content project was resolved to, when known. */
  content_root?: string | null;
  /** Why the chat sits in that project, for example "edits in canopy repo". */
  project_why?: string;
  /** True for test, ping and mode-folder chats that boards skip. */
  topic_drop?: boolean;
  /** Short feature label from the topic model, when it has answered. */
  topic_feature?: string | null;
  model: string | null;
  tokens: Tokens;
  tokensByModel: Record<string, Tokens>;
  usageMessageIds: string[];
  git_branch?: string | null;
  /** Actual main-session result cost, when supplied by the session engine. */
  costUsd?: number;
  permission_mode: string | null;
  source: string | null;
  started: string;
  last_seen: string;
  status: SessionStatus;
  ask: string | null;
  ask_at: string | null;
  current_tool: CurrentTool | null;
  tool_count: number;
  last_message: string | null;
  subagents: Record<string, Subagent>;
  pending_dispatches: PendingDispatch[];
  trail: Trail[];
  /** Count of non-agent UserPromptSubmit events. */
  iterations: number;
  /** Notification message while status is waiting, else null. */
  waiting_reason: string | null;
  /** Notification type of the wait ("permission_prompt", "idle_prompt"); a permission wait ends when the tool finishes. */
  waiting_type?: string | null;
  waiting_tool?: string | null;
}

export interface State {
  sessions: Record<string, Session>;
  updated: string;
}

/** Raw stored event: Claude hook JSON plus the fields the server adds. */
export interface HookEvent {
  ts: string;
  host: string;
  event: string;
  hook_event_name?: string;
  session_id: string;
  transcript_path?: string;
  cwd?: string;
  permission_mode?: string;
  model?: string;
  git_branch?: string;
  message_id?: string | null;
  usage?: {
    input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number;
    cache_creation?: { ephemeral_1h_input_tokens?: number; ephemeral_5m_input_tokens?: number };
  };
  source?: string;
  reason?: string;
  prompt?: string;
  tool_name?: string;
  tool_input?: unknown;
  tool_use_id?: string;
  tool_response?: unknown;
  agent_id?: string;
  agent_type?: string;
  last_assistant_message?: string;
  /** AssistantText */
  text?: string;
  /** Notification */
  message?: string;
  notification_type?: string;
}

export function emptyState(): State;
export function reduce(state: State, event: HookEvent): State;
export function reduceAll(state: State, events: Iterable<HookEvent>, options?: { maxTrail?: number }): State;
export function markStale(state: State, nowIso: string): State;
