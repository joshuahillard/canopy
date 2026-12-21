/** 'github', 'linear', or the id of any connector that declares an inbox. */
export type InboxProvider = string;
export type InboxKind = string;
export type GithubPrAction = 'merge' | 'squash' | 'rebase' | 'draft' | 'ready' | 'close' | 'reopen';

export interface InboxLabel { name: string; color: string }
export interface InboxAssignee { login: string; avatarUrl?: string }

export interface InboxItem {
  provider: InboxProvider;
  kind: InboxKind;
  id: string;
  identifier?: string;
  number: number;
  title: string;
  url: string;
  state: string;
  stateType?: 'triage' | 'backlog' | 'unstarted' | 'started' | 'completed' | 'canceled';
  updatedAt: string;
  labels: InboxLabel[];
  assignees: InboxAssignee[];
  draft: boolean;
  repo: string;
  author?: string;
  teamId?: string;
  teamName?: string;
  projectId?: string;
  projectName?: string;
  /** A queued Linear comment draft (kind 'draft'): the proposed comment and why it was drafted. */
  body?: string;
  reason?: string;
  /** A vault finding: the customer folder to open the chat in, the prompt that starts the work and the agent that runs it. */
  cwd?: string | null;
  prompt?: string;
  agent?: string;
  /** An email thread: who wrote last, a preview and how many messages it holds. */
  mail?: { from: string; snippet: string; messages: number; unread: boolean };
  /** A calendar meeting. Times are ISO; all-day meetings carry dates. */
  meeting?: { start: string; end: string; allDay: boolean; attendees: string[]; location: string; joinUrl: string };
}

export interface LinearTeam { id: string; key: string; name: string }

export interface InboxComment {
  id: string;
  author: string;
  authorAvatarUrl?: string;
  body: string;
  createdAt: string;
  url: string;
  replies: InboxComment[];
}

export interface InboxDetails {
  body: string;
  author: string;
  authorAvatarUrl?: string;
  comments: InboxComment[];
  /** Web link from the details call, for sources whose list has none (Granola). */
  url?: string;
}

export interface InboxSeenState {
  seeded: boolean;
  items: Record<string, number>;
  hiddenLinearTeams: string[];
  hiddenLinearProjects: string[];
}

