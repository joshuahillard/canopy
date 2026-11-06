export type ScheduleKind = 'hourly' | 'daily' | 'weekdays' | 'weekly';
export type TriggerKind = 'time' | 'github' | 'linear' | 'jira' | 'gitlab' | 'azuredevops';
export interface AutomationTrigger {
  id: string; kind: TriggerKind; event: string; scheduleKind: ScheduleKind;
  minute: number; time: string; dayOfWeek: number; repo: string; branch: string; actor: string;
}
export interface Workspace { mode: 'current' | 'worktree' | 'existing'; path?: string }
export type RunStatusView = 'pending' | 'running' | 'waiting' | 'succeeded' | 'failed' | 'skipped' | 'cancelled';
export interface Run {
  id: string; automationId: string; status: 'pending' | 'running' | 'waiting' | 'done' | 'failed' | 'cancelled';
  sessionId: string | null; startedAt: string; endedAt: string | null; error: string | null; summary: string | null;
  posted: boolean; needsInput: boolean; source: { title: string; url: string } | null;
  trigger: 'scheduled' | 'manual' | 'event'; event: string | null; skipped?: boolean; url?: string | null; account?: string | null;
}
export const PERMISSION_MODES = [
  { id: 'acceptEdits', label: 'Accept edits' }, { id: 'default', label: 'Ask each time' }, { id: 'plan', label: 'Plan only' },
  { id: 'auto', label: 'Auto' }, { id: 'bypassPermissions', label: 'Bypass permissions' },
] as const;
export type PermissionMode = (typeof PERMISSION_MODES)[number]['id'];
export interface Automation {
  id: string; name: string; description?: string; prompt: string; cwd: string; model: string | null; agent?: string | null; canopy?: string | null; mode?: PermissionMode;
  enabled: boolean; triggers: AutomationTrigger[]; missedRunGraceMinutes: number; workspace: Workspace;
  created: string; lastError: string | null; nextDue: string | null; lastRun: Run | null;
}
export interface Draft {
  id?: string; name: string; description: string; prompt: string; cwd: string; canopy?: string | null; model: string; permissionMode: PermissionMode;
  workspaceMode: Workspace['mode']; workspacePath: string; triggers: AutomationTrigger[]; missedRunGraceMinutes: number; enabled: boolean;
}
export interface TemplateLike {
  name: string; description: string; prompt: string;
  trigger: Partial<AutomationTrigger> & Pick<AutomationTrigger, 'kind' | 'event'>;
}

export const MAX_AUTOMATIONS = 20;
export const MAX_TRIGGERS = 8;
export const DEFAULT_GRACE_MINUTES = 120;
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const pad = (n: number) => String(n).padStart(2, '0');

const UNSUPPORTED = 'No connector in Canopy';
export const TRIGGER_KINDS: { id: TriggerKind; label: string; supported: boolean; note?: string }[] = [
  { id: 'time', label: 'Schedule', supported: true },
  { id: 'github', label: 'GitHub', supported: true },
  { id: 'linear', label: 'Linear', supported: true },
  { id: 'jira', label: 'Jira', supported: false, note: UNSUPPORTED },
  { id: 'gitlab', label: 'GitLab', supported: false, note: UNSUPPORTED },
  { id: 'azuredevops', label: 'Azure DevOps', supported: false, note: UNSUPPORTED },
];
export const TRIGGER_EVENTS: Record<TriggerKind, { id: string; label: string }[]> = {
  time: [{ id: 'schedule', label: 'On a schedule' }],
  github: [
    { id: 'pull_request_opened', label: 'a pull request is opened' },
    { id: 'draft_opened', label: 'a draft pull request is opened' },
    { id: 'issue_opened', label: 'an issue is opened' },
  ],
  linear: [{ id: 'issue_created', label: 'an issue is created' }],
  jira: [{ id: 'issue_created', label: 'an issue is created' }],
  gitlab: [{ id: 'merge_request_opened', label: 'a merge request is opened' }],
  azuredevops: [{ id: 'pull_request_created', label: 'a pull request is created' }],
};

let seq = 0;
export function newTrigger(kind: TriggerKind = 'time'): AutomationTrigger {
  return {
    id: `t-${Date.now().toString(36)}${(seq++).toString(36)}`, kind, event: TRIGGER_EVENTS[kind][0].id,
    scheduleKind: 'daily', minute: 0, time: '09:00', dayOfWeek: 1, repo: '', branch: '', actor: '',
  };
}

export function triggerLabel(t: AutomationTrigger): string {
  if (t.kind === 'time') {
    if (t.scheduleKind === 'hourly') return `Every hour at :${pad(t.minute)}`;
    if (t.scheduleKind === 'daily') return `Every day at ${t.time}`;
    if (t.scheduleKind === 'weekdays') return `Every weekday at ${t.time}`;
    return `Every ${DAYS[t.dayOfWeek] ?? 'week'} at ${t.time}`;
  }
  const what = TRIGGER_EVENTS[t.kind]?.find((e) => e.id === t.event)?.label ?? t.event;
  return `When ${what}${t.repo ? ` in ${t.repo}` : ''}${t.branch ? ` on ${t.branch}` : ''}${t.actor ? ` by ${t.actor}` : ''}`;
}

export function automationScheduleLabel(a: Pick<Automation, 'triggers'>): string {
  if (!a.triggers.length) return 'No triggers';
  const first = triggerLabel(a.triggers[0]);
  return a.triggers.length > 1 ? `${first} +${a.triggers.length - 1}` : first;
}

export const newDraft = (cwd = ''): Draft => ({
  name: '', description: '', prompt: '', cwd, model: '', permissionMode: 'acceptEdits', workspaceMode: 'current', workspacePath: '',
  triggers: [newTrigger('time')], missedRunGraceMinutes: DEFAULT_GRACE_MINUTES, enabled: false,
});

export function draftFromTemplate(tpl: TemplateLike, cwd = ''): Draft {
  return {
    ...newDraft(cwd), name: tpl.name, description: tpl.description, prompt: tpl.prompt,
    triggers: [{ ...newTrigger(tpl.trigger.kind), ...tpl.trigger }],
  };
}

export function draftFromAutomation(a: Automation): Draft {
  return {
    id: a.id, name: a.name, description: a.description ?? '', prompt: a.prompt, cwd: a.cwd, canopy: a.canopy, model: a.model ?? '',
    permissionMode: a.mode ?? 'acceptEdits', workspaceMode: a.workspace.mode, workspacePath: a.workspace.path ?? '',
    triggers: a.triggers.map((t) => ({ ...t })), missedRunGraceMinutes: a.missedRunGraceMinutes, enabled: a.enabled,
  };
}

/** The server's enabled value becomes the saved one; the draft takes it too unless it holds an unsaved enabled change. */
export const withServerEnabled = (draft: Draft, base: Draft, enabled: boolean): [Draft, Draft] =>
  [draft.enabled === base.enabled ? { ...draft, enabled } : draft, { ...base, enabled }];

function validateTrigger(t: AutomationTrigger): string | null {
  const spec = TRIGGER_KINDS.find((k) => k.id === t.kind);
  if (!spec?.supported) return `${spec?.label ?? t.kind}: ${UNSUPPORTED}.`;
  if (t.kind !== 'time') return null;
  if (t.scheduleKind === 'hourly') {
    if (!Number.isInteger(t.minute) || t.minute < 0 || t.minute > 59) return 'Minute must be 0 to 59.';
  } else if (!TIME.test(t.time)) return 'Time must be HH:MM (24 hour).';
  if (t.scheduleKind === 'weekly' && !(Number.isInteger(t.dayOfWeek) && t.dayOfWeek >= 0 && t.dayOfWeek <= 6)) return 'Pick a weekday.';
  return null;
}

export function validate(d: Draft): string | null {
  if (!d.name.trim()) return 'Name is required.';
  if (!d.prompt.trim()) return 'Prompt is required.';
  if (!d.cwd.trim()) return 'Pick a project or enter a folder path.';
  if (!d.triggers.length) return 'Add at least one trigger.';
  if (d.triggers.length > MAX_TRIGGERS) return `At most ${MAX_TRIGGERS} triggers.`;
  for (const t of d.triggers) { const e = validateTrigger(t); if (e) return e; }
  if (!Number.isInteger(d.missedRunGraceMinutes) || d.missedRunGraceMinutes < 0) return 'Missed-run grace must be 0 or more minutes.';
  if (d.workspaceMode === 'existing' && !d.workspacePath.trim()) return 'Enter the worktree path.';
  return null;
}

export function toPayload(d: Draft) {
  const workspace: Workspace = d.workspaceMode === 'existing' ? { mode: 'existing', path: d.workspacePath.trim() } : { mode: d.workspaceMode };
  return {
    name: d.name.trim(), description: d.description.trim(), prompt: d.prompt.trim(), cwd: d.cwd.trim(), canopy: d.canopy ?? null, model: d.model || null,
    mode: d.permissionMode, workspace, triggers: d.triggers, missedRunGraceMinutes: d.missedRunGraceMinutes, enabled: d.enabled,
  };
}

/** Accepts a server record, including legacy ones with only `trigger` and `schedule`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function normalize(raw: any): Automation {
  let triggers: AutomationTrigger[];
  if (Array.isArray(raw.triggers)) triggers = raw.triggers.map((t: Partial<AutomationTrigger>) => ({ ...newTrigger(t.kind ?? 'time'), ...t }));
  else {
    const kind: TriggerKind = raw.trigger?.kind ?? 'time';
    const t = newTrigger(kind);
    if (kind === 'time' && raw.schedule) { const { kind: sk, ...s } = raw.schedule; Object.assign(t, s, { scheduleKind: sk }); }
    else if (raw.trigger?.event && raw.trigger.event !== 'pr') t.event = raw.trigger.event;
    else if (kind === 'github') t.event = 'pull_request_opened';
    triggers = [t];
  }
  const { trigger: _t, schedule: _s, ...rest } = raw;
  return {
    ...rest, triggers, missedRunGraceMinutes: raw.missedRunGraceMinutes ?? DEFAULT_GRACE_MINUTES,
    workspace: raw.workspace ?? { mode: 'current' }, lastRun: raw.lastRun ?? null,
  };
}

export function runStatus(run: Pick<Run, 'status' | 'skipped'>): RunStatusView {
  if (run.status === 'done') return run.skipped ? 'skipped' : 'succeeded';
  return run.status;
}

/** The server lists a run's chat only once it posted or asked for input; quiet, running and failed runs keep theirs hidden. */
export const runChatShown = (run: Pick<Run, 'sessionId' | 'posted' | 'needsInput'>) => !!run.sessionId && (run.posted || run.needsInput);

export function runTriggerLabel(run: Pick<Run, 'trigger' | 'source'>): string {
  if (run.trigger === 'manual') return 'Manual';
  if (run.trigger === 'event') return run.source?.title ? `Event: ${run.source.title}` : 'Event';
  return 'Scheduled';
}

export function formatRunAt(at: string | number | null | undefined): string {
  const ms = typeof at === 'number' ? at : at ? Date.parse(at) : NaN;
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const d = new Date(ms);
  return `${d.getDate()} ${d.toLocaleDateString(undefined, { month: 'short' })}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatRunDuration(run: Pick<Run, 'status' | 'startedAt' | 'endedAt'>, now = Date.now()): string {
  const live = run.status === 'pending' || run.status === 'running';
  const start = Date.parse(run.startedAt);
  const end = run.endedAt ? Date.parse(run.endedAt) : live ? now : NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return '—';
  const minutes = Math.floor((end - start) / 60_000);
  if (minutes < 1) return '< 1m';
  if (minutes < 60) return `${minutes}m`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)}h ${rest}m` : `${minutes / 60}h`;
}

export function nextRunPreview(at: string | number): string {
  const d = new Date(at);
  const day = d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/,/g, '');
  const zone = new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? '';
  return `Next run ${day}, ${pad(d.getHours())}:${pad(d.getMinutes())} ${zone}`.trim();
}

export function ownerOf(
  a: { canopy?: string | null; agent?: string | null; cwd?: string },
  canopies: { id: string; cwd?: string; projects?: string[] }[],
  folderOf: (projectId: string) => string | undefined = () => undefined,
): string | null {
  const known = (id?: string | null) => (id && canopies.some((c) => c.id === id) ? id : null);
  return known(a.canopy) ?? known(a.agent)
    ?? canopies.find((c) => a.cwd && (c.cwd === a.cwd || c.projects?.some((p) => folderOf(p) === a.cwd)))?.id
    ?? canopies[0]?.id ?? null;
}
