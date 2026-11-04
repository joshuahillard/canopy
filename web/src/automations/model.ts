export type Schedule =
  | { kind: 'hourly'; minute: number }
  | { kind: 'daily' | 'weekdays'; time: string }
  | { kind: 'weekly'; dayOfWeek: number; time: string };
export type Trigger = { kind: 'time' } | { kind: 'github'; event: 'pr' } | { kind: 'linear' };
export interface Workspace { mode: 'current' | 'worktree' | 'existing'; path?: string }
export type RunStatus = 'pending' | 'running' | 'waiting' | 'done' | 'failed' | 'cancelled';
export interface Run {
  id: string; automationId: string; status: RunStatus; sessionId: string | null; startedAt: string; endedAt: string | null;
  error: string | null; summary: string | null; posted: boolean; needsInput: boolean; source: { title: string; url: string } | null;
}
export const PERMISSION_MODES = [
  { id: 'acceptEdits', label: 'Accept edits' }, { id: 'default', label: 'Ask each time' }, { id: 'plan', label: 'Plan only' },
  { id: 'auto', label: 'Auto' }, { id: 'bypassPermissions', label: 'Bypass permissions' },
] as const;
export type PermissionMode = (typeof PERMISSION_MODES)[number]['id'];
export interface Automation {
  id: string; name: string; prompt: string; cwd: string; model: string | null; mode?: PermissionMode; enabled: boolean;
  schedule: Schedule | null; trigger: Trigger; workspace: Workspace; created: string; lastError: string | null;
  nextDue: string | null; lastRun: Run | null;
}
export type TriggerKind = Trigger['kind'];
export interface Form {
  name: string; prompt: string; cwd: string; model: string; triggerKind: TriggerKind;
  scheduleKind: Schedule['kind']; minute: number; time: string; dayOfWeek: number;
  workspaceMode: Workspace['mode']; workspacePath: string; permissionMode: PermissionMode;
}

export const MAX_AUTOMATIONS = 20;
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function scheduleLabel(s: Schedule | null, t: Trigger = { kind: 'time' }): string {
  if (t.kind === 'github') return 'On each new GitHub PR';
  if (t.kind === 'linear') return 'On each new Linear issue';
  if (!s) return 'No schedule';
  if (s.kind === 'hourly') return `Hourly at :${String(s.minute).padStart(2, '0')}`;
  if (s.kind === 'daily') return `Daily at ${s.time}`;
  if (s.kind === 'weekdays') return `Weekdays at ${s.time}`;
  return `${DAYS[(s as { dayOfWeek: number }).dayOfWeek] ?? '?'}s at ${s.time}`;
}

export function validate(f: Form): string | null {
  if (!f.name.trim()) return 'Name is required.';
  if (!f.prompt.trim()) return 'Prompt is required.';
  if (!f.cwd.trim()) return 'Pick a project or enter a folder path.';
  if (f.triggerKind === 'time') {
    if (f.scheduleKind === 'hourly') {
      if (!Number.isInteger(f.minute) || f.minute < 0 || f.minute > 59) return 'Minute must be 0 to 59.';
    } else if (!TIME.test(f.time)) return 'Time must be HH:MM (24 hour).';
    if (f.scheduleKind === 'weekly' && !(Number.isInteger(f.dayOfWeek) && f.dayOfWeek >= 0 && f.dayOfWeek <= 6)) return 'Pick a weekday.';
  }
  if (f.workspaceMode === 'existing' && !f.workspacePath.trim()) return 'Enter the worktree path.';
  return null;
}

export function toPayload(f: Form) {
  const schedule: Schedule = f.scheduleKind === 'hourly' ? { kind: 'hourly', minute: f.minute }
    : f.scheduleKind === 'weekly' ? { kind: 'weekly', dayOfWeek: f.dayOfWeek, time: f.time }
    : { kind: f.scheduleKind, time: f.time };
  const trigger: Trigger = f.triggerKind === 'github' ? { kind: 'github', event: 'pr' } : f.triggerKind === 'linear' ? { kind: 'linear' } : { kind: 'time' };
  const workspace: Workspace = f.workspaceMode === 'existing' ? { mode: 'existing', path: f.workspacePath.trim() } : { mode: f.workspaceMode };
  return { name: f.name.trim(), prompt: f.prompt.trim(), cwd: f.cwd.trim(), model: f.model || null, mode: f.permissionMode, schedule, trigger, workspace };
}

export function fromAutomation(a: Pick<Automation, 'name' | 'prompt' | 'cwd' | 'model' | 'mode' | 'schedule' | 'trigger' | 'workspace'>): Form {
  const s = a.schedule ?? EMPTY_SCHEDULE;
  return {
    name: a.name, prompt: a.prompt, cwd: a.cwd, model: a.model ?? '', triggerKind: a.trigger.kind,
    scheduleKind: s.kind, minute: s.kind === 'hourly' ? s.minute : 0, time: s.kind === 'hourly' ? '09:00' : s.time,
    dayOfWeek: s.kind === 'weekly' ? s.dayOfWeek : 1, workspaceMode: a.workspace.mode, workspacePath: a.workspace.path ?? '',
    permissionMode: a.mode ?? 'acceptEdits',
  };
}

const EMPTY_SCHEDULE: Schedule = { kind: 'daily', time: '09:00' };

export const EMPTY_FORM: Form = {
  name: '', prompt: '', cwd: '', model: '', triggerKind: 'time', scheduleKind: 'daily', minute: 0, time: '09:00', dayOfWeek: 1,
  workspaceMode: 'current', workspacePath: '', permissionMode: 'acceptEdits',
};

export const TEMPLATES: { id: string; label: string; form: Partial<Form> }[] = [
  { id: 'repo-summary', label: 'Daily repo summary', form: {
    name: 'Daily repo summary', triggerKind: 'time', scheduleKind: 'daily', time: '08:00',
    prompt: 'Summarize what changed in this repo in the last 24 hours: commits, merged and open PRs, failing checks. Keep it under 200 words.' } },
  { id: 'pr-review', label: 'PR review on a new PR', form: {
    name: 'PR review', triggerKind: 'github', workspaceMode: 'worktree',
    prompt: 'Review the new pull request. Check correctness, tests and risky changes. Report findings, most severe first.' } },
  { id: 'linear-triage', label: 'Linear issue triage', form: {
    name: 'Linear issue triage', triggerKind: 'linear',
    prompt: 'Triage the new Linear issue: restate the problem, find the likely code area in this repo, and suggest a priority and first step.' } },
];

export const applyTemplate = (id: string): Form => ({ ...EMPTY_FORM, ...TEMPLATES.find((t) => t.id === id)?.form });
