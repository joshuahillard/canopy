export type ScheduleKind = 'hourly' | 'daily' | 'weekdays' | 'weekly';
/** 'time', 'github', 'linear', a placeholder id, or the id of a connector that declares events. */
export type TriggerKind = string;
export type PermissionMode = 'acceptEdits' | 'default' | 'plan' | 'auto' | 'bypassPermissions';
export type RunStatusView = 'pending' | 'running' | 'waiting' | 'succeeded' | 'failed' | 'skipped' | 'cancelled';

export interface AutomationTrigger {
  id: string;
  kind: TriggerKind;
  event: string;
  scheduleKind: ScheduleKind;
  minute: number;
  time: string;
  dayOfWeek: number;
  repo: string;
  branch: string;
  actor: string;
}

export interface Workspace { mode: 'current' | 'worktree' | 'existing'; path?: string }

export interface Run {
  id: string;
  automationId: string;
  status: 'pending' | 'running' | 'waiting' | 'done' | 'failed' | 'cancelled';
  sessionId: string | null;
  startedAt: string;
  endedAt: string | null;
  error: string | null;
  summary: string;
  posted: boolean;
  needsInput: boolean;
  source: { title: string; url: string } | null;
  trigger: 'scheduled' | 'manual' | 'event';
  event: string | null;
  skipped?: boolean;
  url?: string;
  account?: string;
}

export interface Automation {
  id: string;
  name: string;
  description?: string;
  prompt: string;
  cwd: string;
  model: string | null;
  agent?: string;
  canopy?: string | null;
  mode?: PermissionMode;
  enabled: boolean;
  triggers: AutomationTrigger[];
  missedRunGraceMinutes: number;
  workspace: Workspace;
  created: string;
  lastError: string | null;
  nextDue: string | null;
  lastRun: Run | null;
}

export interface Draft {
  id?: string;
  name: string;
  description: string;
  prompt: string;
  cwd: string;
  canopy?: string | null;
  model: string;
  permissionMode: PermissionMode;
  workspaceMode: Workspace['mode'];
  workspacePath: string;
  triggers: AutomationTrigger[];
  missedRunGraceMinutes: number;
  enabled: boolean;
}

interface TemplateLike {
  name: string;
  description: string;
  prompt: string;
  trigger: Partial<AutomationTrigger> & Pick<AutomationTrigger, 'kind' | 'event'>;
}

export const MAX_AUTOMATIONS = 20;
export const MAX_TRIGGERS = 8;
export const DEFAULT_GRACE_MINUTES = 120;
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const NO_CONNECTOR = 'There is no connector for it in Canopy.';
export const TRIGGER_KINDS: { id: TriggerKind; label: string; supported: boolean; note?: string }[] = [
  { id: 'time', label: 'Schedule', supported: true },
  { id: 'github', label: 'GitHub', supported: true },
  { id: 'linear', label: 'Linear', supported: true },
  { id: 'jira', label: 'Jira', supported: false, note: NO_CONNECTOR },
  { id: 'gitlab', label: 'GitLab', supported: false, note: NO_CONNECTOR },
  { id: 'azuredevops', label: 'Azure DevOps', supported: false, note: NO_CONNECTOR },
];

export const TRIGGER_EVENTS: Record<string, { id: string; phrase: string }[]> = {
  time: [{ id: 'schedule', phrase: 'the clock reaches the set time' }],
  github: [
    { id: 'pull_request_opened', phrase: 'a pull request is opened' },
    { id: 'draft_opened', phrase: 'a draft pull request is opened' },
    { id: 'issue_opened', phrase: 'an issue is opened' },
  ],
  linear: [{ id: 'issue_created', phrase: 'an issue is created' }],
  jira: [{ id: 'issue_created', phrase: 'an issue is created' }],
  gitlab: [{ id: 'merge_request_opened', phrase: 'a merge request is opened' }],
  azuredevops: [{ id: 'pull_request_created', phrase: 'a pull request is created' }],
};

const connectorTriggers = new Map<string, { name: string; events: { name: string; label: string }[] }>();
/** Called when the connector list loads, so connectors with events show up as trigger kinds. */
export function setConnectorTriggers(list: { id: string; name: string; events?: { name: string; label: string }[] }[]) {
  connectorTriggers.clear();
  for (const c of list) if (c.events?.length && c.id !== 'github' && c.id !== 'linear') connectorTriggers.set(c.id, { name: c.name, events: c.events });
}
/** The built-in kinds, with a connector replacing a placeholder of the same id, then the other connectors. */
export const triggerKinds = (): typeof TRIGGER_KINDS => {
  const out = TRIGGER_KINDS.map((k) => (connectorTriggers.has(k.id) ? { id: k.id, label: connectorTriggers.get(k.id)!.name, supported: true } : k));
  for (const [id, c] of connectorTriggers) if (!out.some((k) => k.id === id)) out.push({ id, label: c.name, supported: true });
  return out;
};
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
export const triggerEvents = (kind: TriggerKind): { id: string; phrase: string }[] =>
  connectorTriggers.get(kind)?.events.map((e) => ({ id: e.name, phrase: lower(e.label) })) ?? TRIGGER_EVENTS[kind] ?? [];

export const PERMISSION_MODES: { id: PermissionMode; label: string; hint: string }[] = [
  { id: 'acceptEdits', label: 'Accept edits', hint: 'File edits go through without asking.' },
  { id: 'default', label: 'Ask each time', hint: 'Every edit and command waits for approval.' },
  { id: 'plan', label: 'Plan only', hint: 'Claude writes a plan and changes nothing.' },
  { id: 'auto', label: 'Auto', hint: 'A classifier approves safe actions.' },
  { id: 'bypassPermissions', label: 'Bypass', hint: 'Nothing is checked. Use with care.' },
];

let counter = 0;
export function newTrigger(kind: TriggerKind = 'time'): AutomationTrigger {
  return {
    id: `t${Date.now().toString(36)}${(counter++).toString(36)}`,
    kind,
    event: triggerEvents(kind)[0]?.id ?? '',
    scheduleKind: 'daily',
    minute: 0,
    time: '09:00',
    dayOfWeek: 1,
    repo: '',
    branch: '',
    actor: '',
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

export function triggerLabel(t: AutomationTrigger): string {
  if (t.kind === 'time') {
    if (t.scheduleKind === 'hourly') return `Every hour at :${pad(t.minute)}`;
    if (t.scheduleKind === 'weekdays') return `Every weekday at ${t.time}`;
    if (t.scheduleKind === 'weekly') return `Every ${DAYS[t.dayOfWeek] ?? 'week'} at ${t.time}`;
    return `Every day at ${t.time}`;
  }
  const phrase = triggerEvents(t.kind).find((e) => e.id === t.event)?.phrase ?? t.event;
  return `When ${phrase}${t.repo ? ` in ${t.repo}` : ''}${t.branch ? ` on ${t.branch}` : ''}${t.actor ? ` by ${t.actor}` : ''}`;
}

export function automationScheduleLabel(a: { triggers: AutomationTrigger[] }): string {
  if (!a.triggers.length) return 'No triggers';
  const first = triggerLabel(a.triggers[0]);
  return a.triggers.length > 1 ? `${first} +${a.triggers.length - 1}` : first;
}

export function newDraft(cwd = ''): Draft {
  return {
    name: '', description: '', prompt: '', cwd, model: '', permissionMode: 'acceptEdits',
    workspaceMode: 'current', workspacePath: '', triggers: [newTrigger()],
    missedRunGraceMinutes: DEFAULT_GRACE_MINUTES, enabled: false,
  };
}

export function draftFromTemplate(template: TemplateLike, cwd = ''): Draft {
  return {
    ...newDraft(cwd),
    name: template.name,
    description: template.description,
    prompt: template.prompt,
    triggers: [{ ...newTrigger(template.trigger.kind), ...template.trigger }],
  };
}

export function draftFromAutomation(a: Automation): Draft {
  return {
    id: a.id,
    name: a.name,
    description: a.description ?? '',
    prompt: a.prompt,
    cwd: a.cwd,
    canopy: a.canopy,
    model: a.model ?? '',
    permissionMode: a.mode ?? 'acceptEdits',
    workspaceMode: a.workspace.mode,
    workspacePath: a.workspace.path ?? '',
    triggers: a.triggers.map((t) => ({ ...t })),
    missedRunGraceMinutes: a.missedRunGraceMinutes,
    enabled: a.enabled,
  };
}

/** A pause from the list must survive Save, but an unsaved toggle in the editor must survive the refresh. */
export function withServerEnabled(draft: Draft, base: Draft, enabled: boolean): [Draft, Draft] {
  const edited = draft.enabled !== base.enabled;
  return [edited ? draft : { ...draft, enabled }, { ...base, enabled }];
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const whole = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

export function validate(d: Draft): string | null {
  if (!d.name.trim()) return 'Name is required.';
  if (!d.prompt.trim()) return 'Prompt is required.';
  if (!d.cwd.trim()) return 'Pick a project folder.';
  if (!d.triggers.length) return 'Add at least one trigger.';
  if (d.triggers.length > MAX_TRIGGERS) return `Use at most ${MAX_TRIGGERS} triggers.`;
  for (const t of d.triggers) {
    const kind = triggerKinds().find((k) => k.id === t.kind);
    if (!kind?.supported) return `${kind?.label ?? t.kind} is not available. No connector exists for it in Canopy.`;
    if (t.kind !== 'time') continue;
    if (t.scheduleKind === 'hourly') {
      if (!whole(t.minute, 0, 59)) return 'Minute must be a whole number from 0 to 59.';
    } else {
      if (!CLOCK.test(t.time ?? '')) return 'Time must look like HH:MM, from 00:00 to 23:59.';
      if (t.scheduleKind === 'weekly' && !whole(t.dayOfWeek, 0, 6)) return 'Pick a weekday.';
    }
  }
  if (!whole(d.missedRunGraceMinutes, 0, Infinity)) return 'Catch-up window must be a whole number of minutes, zero or more.';
  if (d.workspaceMode === 'existing' && !d.workspacePath.trim()) return 'Enter the worktree path.';
  return null;
}

export function toPayload(d: Draft) {
  return {
    name: d.name.trim(),
    description: d.description.trim(),
    prompt: d.prompt.trim(),
    cwd: d.cwd.trim(),
    canopy: d.canopy ?? null,
    model: d.model || null,
    mode: d.permissionMode,
    workspace: d.workspaceMode === 'existing' ? { mode: 'existing', path: d.workspacePath.trim() } : { mode: d.workspaceMode },
    triggers: d.triggers,
    missedRunGraceMinutes: d.missedRunGraceMinutes,
    enabled: d.enabled,
  };
}

/** Accepts current records and older ones that stored one `trigger` plus a `schedule`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function normalize(raw: any): Automation {
  const { trigger, schedule, ...rest } = raw;
  let triggers: AutomationTrigger[];
  if (Array.isArray(raw.triggers)) {
    triggers = raw.triggers.map((t: Partial<AutomationTrigger>) => ({ ...newTrigger(t.kind ?? 'time'), ...t }));
  } else {
    const kind: TriggerKind = trigger?.kind ?? 'time';
    const t = newTrigger(kind);
    if (kind === 'time') {
      if (schedule) {
        const { kind: scheduleKind, ...fields } = schedule;
        Object.assign(t, fields, { scheduleKind });
      }
    } else if (trigger?.event && trigger.event !== 'pr') t.event = trigger.event;
    else if (kind === 'github') t.event = 'pull_request_opened';
    triggers = [t];
  }
  return { ...rest, triggers, missedRunGraceMinutes: raw.missedRunGraceMinutes ?? DEFAULT_GRACE_MINUTES, workspace: raw.workspace ?? { mode: 'current' }, lastRun: raw.lastRun ?? null };
}

export function runStatus(run: Pick<Run, 'status'> & { skipped?: boolean }): RunStatusView {
  return run.status === 'done' ? (run.skipped ? 'skipped' : 'succeeded') : run.status;
}

export const runChatShown = (run: Pick<Run, 'sessionId' | 'posted' | 'needsInput'>): boolean => Boolean(run.sessionId) && (run.posted || run.needsInput);

export function runTriggerLabel(run: Pick<Run, 'trigger' | 'source'>): string {
  if (run.trigger === 'manual') return 'Manual';
  if (run.trigger === 'event') return run.source?.title ? `Event: ${run.source.title}` : 'Event';
  return 'Scheduled';
}

const DASH = '—';

export function formatRunAt(at: string | number | null | undefined): string {
  const ms = typeof at === 'number' ? at : at ? Date.parse(at) : NaN;
  if (!Number.isFinite(ms) || ms <= 0) return DASH;
  const d = new Date(ms);
  return `${d.getDate()} ${d.toLocaleString(undefined, { month: 'short' })}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatRunDuration(run: Pick<Run, 'status' | 'startedAt' | 'endedAt'>, now = Date.now()): string {
  const start = Date.parse(run.startedAt);
  const end = run.status === 'pending' || run.status === 'running' || run.status === 'waiting' ? now : run.endedAt ? Date.parse(run.endedAt) : NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return DASH;
  const minutes = Math.floor((end - start) / 60_000);
  if (minutes < 1) return '< 1m';
  if (minutes < 60) return `${minutes}m`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)}h ${rest}m` : `${Math.floor(minutes / 60)}h`;
}

export function nextRunPreview(at: string): string {
  const d = new Date(at);
  const day = d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/,/g, '');
  const zone = d.toLocaleTimeString(undefined, { timeZoneName: 'short' }).split(' ').pop();
  return `Next run ${day}, ${pad(d.getHours())}:${pad(d.getMinutes())} ${zone}`;
}

export function ownerOf(
  a: { canopy?: string | null; agent?: string; cwd: string },
  canopies: { id: string; cwd?: string; projects?: string[] }[],
  folderOf: (projectId: string) => string | undefined = () => undefined,
): string | null {
  const known = (id: string | null | undefined) => (id && canopies.some((c) => c.id === id) ? id : null);
  return known(a.canopy) ?? known(a.agent)
    ?? canopies.find((c) => c.cwd === a.cwd || c.projects?.some((p) => folderOf(p) === a.cwd))?.id
    ?? canopies[0]?.id ?? null;
}

export interface FailureStreak { count: number; since: string; error: string }
export const FAILURE_STREAK_MIN = 3;

/**
 * Consecutive failed runs from the newest (runs come newest first). Active runs at the head, and skipped or
 * cancelled runs anywhere, are passed over: they neither count nor end the streak. A succeeded run ends it.
 * Null below FAILURE_STREAK_MIN.
 */
export function failureStreak(runs: Run[]): FailureStreak | null {
  const failed: Run[] = [];
  for (const run of runs) {
    const s = runStatus(run);
    if (s === 'failed') failed.push(run);
    else if (s === 'succeeded') break;
  }
  if (failed.length < FAILURE_STREAK_MIN) return null;
  const tally = new Map<string, number>();
  for (const run of failed) {
    const line = (run.error ?? '').split('\n')[0].trim();
    tally.set(line, (tally.get(line) ?? 0) + 1);
  }
  let error = '';
  let best = 0;
  for (const [line, n] of tally) if (n > best) { best = n; error = line; } // Map keeps insertion order, so ties go to the newest
  return { count: failed.length, since: failed[failed.length - 1].startedAt, error };
}
