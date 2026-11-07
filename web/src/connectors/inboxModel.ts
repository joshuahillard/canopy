export type InboxProvider = 'github' | 'linear';
export type InboxKind = 'issue' | 'pr' | 'linear';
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
}

export interface InboxSeenState {
  seeded: boolean;
  items: Record<string, number>;
  hiddenLinearTeams: string[];
  hiddenLinearProjects: string[];
}

export interface InboxSeenEntry { key: string; updatedAt: number }
