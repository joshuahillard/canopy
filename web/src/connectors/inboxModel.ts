// Inbox item shapes ported from MonoCode src/features/inbox/model/githubTasks.ts and linear.ts.
// The server's github `items` and linear `issues` actions return these shapes.

export type InboxProvider = 'github' | 'linear';
export type InboxKind = 'issue' | 'pr' | 'linear';
export type GithubPrAction = 'merge' | 'squash' | 'rebase' | 'draft' | 'ready' | 'close' | 'reopen';

export interface InboxLabel { name: string; color: string }
export interface InboxAssignee { login: string; avatarUrl?: string }

export interface InboxItem {
  provider: InboxProvider;
  kind: InboxKind;
  /** GitHub: the item URL. Linear: the issue id. */
  id: string;
  /** Linear identifier such as ENG-12. */
  identifier?: string;
  number: number;
  title: string;
  url: string;
  /** GitHub: open, closed or merged. Linear: the workflow state name. */
  state: string;
  /** Linear workflow state type: triage, backlog, unstarted, started, completed, canceled. */
  stateType?: string;
  updatedAt: string;
  labels: InboxLabel[];
  assignees: InboxAssignee[];
  draft: boolean;
  /** GitHub owner/name. Linear: the team name. */
  repo: string;
  author?: string;
  teamId?: string;
  teamName?: string;
  /** Linear project. Empty when the issue is in no project. */
  projectId?: string;
  projectName?: string;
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

export interface InboxDetails { body: string; author: string; authorAvatarUrl?: string; comments: InboxComment[] }

/** Seen state kept on the server so every device that uses this server agrees. */
export interface InboxSeenEntry { key: string; updatedAt: string }
export interface InboxSeenState { seeded: boolean; items: Record<string, number>; hiddenLinearTeams: string[]; hiddenLinearProjects: string[] }
