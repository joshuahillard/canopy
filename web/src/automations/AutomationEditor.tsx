import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { LoaderCircle, MoreHorizontal, Play, Trash2 } from 'lucide-react';
import { Button, Menu, Segmented } from '../ui';
import { Row, Switch } from '../settings/ui';
import { MODELS } from '../models';
import { useProjects } from '../projects/projects';
import { deleteAutomation, reloadAutomations, runNow, saveAutomation } from './api';
import { RunHistory } from './RunHistory';
import { TriggerEditor } from './TriggerEditor';
import {
  PAUSED, PERMISSION_MODES, DEFAULT_GRACE_MINUTES, nextRunPreview, validate, withServerEnabled,
  type Automation, type Draft, type PermissionMode, type Workspace,
} from './model';

const GRACE = [
  { value: '0', label: 'Do not catch up' }, { value: '30', label: '30 minutes' }, { value: '120', label: '2 hours' },
  { value: '720', label: '12 hours' }, { value: '1440', label: '24 hours' },
];
const WORKSPACES: { value: Workspace['mode']; label: string }[] = [
  { value: 'current', label: 'Project folder' }, { value: 'worktree', label: 'New git worktree' }, { value: 'existing', label: 'Existing worktree' },
];

interface Props {
  initial: Draft;
  automation: Automation | null;
  timeZone?: string;
  onSaved?: (a: Automation) => void;
  onDeleted: () => void;
  onOpenChat: (key: string) => void;
  onDirty: (dirty: boolean) => void;
}

const Heading = ({ children }: { children: string }) => <h2 className="mb-2 text-[length:var(--fs-meta)] font-medium text-text-2">{children}</h2>;

export function AutomationEditor({ initial, automation, timeZone, onSaved, onDeleted, onOpenChat, onDirty }: Props) {
  const [draft, setDraft] = useState(initial);
  const [base, setBase] = useState(initial);
  const [tab, setTab] = useState<'settings' | 'history'>('settings');
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const projects = useProjects();
  const folders = useMemo(() => projects.projects.filter((p) => p.isLocal && !p.archived && p.folder), [projects.projects]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const id = automation?.id ?? draft.id;
  const saved = Boolean(automation?.id);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  useEffect(() => { onDirty(dirty); }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onDirty(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  const enabledFromList = useRef(automation?.enabled);
  useEffect(() => {
    if (!automation || automation.enabled === enabledFromList.current) return;
    enabledFromList.current = automation.enabled;
    const [d, b] = withServerEnabled(draft, base, automation.enabled);
    setDraft(d);
    setBase(b);
  }, [automation?.enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  const submitting = useRef(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = validate(draft);
    if (problem) { setError(problem); return; }
    if (submitting.current) return;
    submitting.current = true;
    setSaving(true);
    const r = await saveAutomation(draft).finally(() => { submitting.current = false; });
    setSaving(false);
    if (!r.ok || !r.data) { setError(r.error || 'Could not save the season.'); return; }
    setBase(draft);
    setError('');
    onSaved?.(r.data);
    reloadAutomations();
  };

  const start = async () => {
    if (!id) return;
    setRunning(true);
    const r = await runNow(id);
    setRunning(false);
    if (r.ok) { setError(''); setTab('history'); reloadAutomations(); } else setError(r.error || 'Could not start the run.');
  };

  const remove = async () => {
    if (!id) return;
    const r = await deleteAutomation(id);
    setConfirming(false);
    if (r.ok) { onDeleted(); reloadAutomations(); } else setError(r.error || 'Could not delete the season.');
  };

  const known = folders.some((p) => p.folder === draft.cwd);
  const grace = GRACE.some((g) => Number(g.value) === draft.missedRunGraceMinutes)
    ? GRACE : [{ value: String(draft.missedRunGraceMinutes), label: `${draft.missedRunGraceMinutes} minutes` }, ...GRACE];
  const label = (list: { value: string; label: string }[], v: string, fallback: string) => list.find((x) => x.value === v)?.label ?? fallback;
  const models = [{ value: '', label: 'Default model' }, ...MODELS.map((m) => ({ value: m.id, label: m.label }))];
  const project = [{ value: '', label: 'Choose a project' }, ...folders.map((p) => ({ value: p.folder!, label: p.name }))];

  return (
    <form onSubmit={submit} className="flex h-full min-h-0 flex-col">
      <div className="mx-auto w-full max-w-5xl px-8 pt-6">
        <div className="flex items-center gap-3">
          <input aria-label="Season name" placeholder="Untitled season" autoFocus={!saved} value={draft.name} onChange={(e) => set({ name: e.target.value })}
            className="min-w-0 flex-1 border-0 bg-transparent text-[length:var(--fs-page)] font-semibold text-text outline-none placeholder:text-text-3" />
          {saved && <Button icon={running ? LoaderCircle : Play} disabled={running || dirty} title={dirty ? 'Save your changes first. A run uses the saved version.' : 'Run once now'} onClick={() => void start()}>Run now</Button>}
          <Button type="submit" variant="primary" disabled={saved ? !dirty || saving : saving}>{saved ? 'Save' : 'Create'}</Button>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-[length:var(--fs-meta)] text-text-2">
          <Switch on={draft.enabled} label={draft.enabled ? 'Pause season' : 'Enable season'} onChange={(on) => set({ enabled: on })} />
          <span>{draft.enabled ? 'Active' : PAUSED}</span>
          <span className="min-w-0 truncate" title={draft.cwd}>{draft.cwd}</span>
          {automation?.enabled && automation.nextDue && <span>{nextRunPreview(automation.nextDue)}</span>}
          {automation?.lastError && <span className="text-[var(--stale)]">{automation.lastError}</span>}
          {saved && (
            <Menu label="Season actions" width={180} trigger={<MoreHorizontal size={16} />} entries={[{ value: 'delete', label: 'Delete', icon: <Trash2 size={14} /> }]} onSelect={() => setConfirming(true)} />
          )}
        </div>
        {confirming && (
          <div role="alertdialog" aria-label="Delete automation" className="cg-glass-sm mt-3 flex flex-wrap items-center gap-3 rounded-[var(--r-card)] border border-[var(--stale)] p-3 text-[length:var(--fs-body)] text-text">
            <span className="min-w-0 flex-1">Delete {draft.name.trim() || 'this untitled season'}? Its run history goes with it.</span>
            <Button onClick={() => setConfirming(false)}>Cancel</Button>
            <Button onClick={() => void remove()}>Delete</Button>
          </div>
        )}
        {error && <p role="alert" className="mt-3 text-[length:var(--fs-meta)] text-[var(--stale)]">{error}</p>}
        {saved && <Segmented className="mt-4" label="Automation view" value={tab} onChange={setTab} options={[{ value: 'settings', label: 'Settings' }, { value: 'history', label: 'Run history' }]} />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-8 py-6">
          {tab === 'history' && id ? (
            <section><Heading>Run history</Heading><RunHistory automationId={id} onOpenChat={onOpenChat} /></section>
          ) : (
            <>
              <section>
                <Heading>What it does</Heading>
                <textarea className="st-input w-full" rows={2} aria-label="Description" placeholder="One line on what this season does, shown in the list." value={draft.description} onChange={(e) => set({ description: e.target.value })} />
              </section>
              <section><Heading>Triggers</Heading><TriggerEditor triggers={draft.triggers} timeZone={timeZone} onChange={(triggers) => set({ triggers })} /></section>
              <section>
                <Heading>Instructions</Heading>
                <textarea className="st-input w-full" rows={Math.min(40, Math.max(8, draft.prompt.split('\n').length + 1))} aria-label="Instructions" placeholder="What should Claude do on each run?" value={draft.prompt} onChange={(e) => set({ prompt: e.target.value })} />
              </section>
              <section>
                <Heading>Session</Heading>
                <div className="glass rounded-[var(--r-card)] border border-border">
                  <Row label="Project" hint="The folder Claude works in.">
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="whitespace-nowrap"><Menu label="Project" width={220} trigger={known ? label(project, draft.cwd, '') : 'Choose a project'} value={draft.cwd} entries={project} onSelect={(v) => v && set({ cwd: v })} /></span>
                      <input className="st-input w-56" title={draft.cwd} aria-label="Folder path" value={draft.cwd} onChange={(e) => set({ cwd: e.target.value })} />
                    </div>
                  </Row>
                  <Row label="Model" hint="Which model answers each run.">
                    <Menu label="Model" width={220} trigger={label(models, draft.model, 'Default model')} value={draft.model} entries={models} onSelect={(v) => set({ model: v })} />
                  </Row>
                  <Row label="Workspace" hint="Where the files are edited.">
                    <div className="flex items-center gap-2">
                      {draft.workspaceMode === 'existing' && <input className="st-input w-56" aria-label="Worktree path" value={draft.workspacePath} onChange={(e) => set({ workspacePath: e.target.value })} />}
                      <Menu label="Workspace" width={220} trigger={label(WORKSPACES, draft.workspaceMode, '')} value={draft.workspaceMode} entries={WORKSPACES} onSelect={(v) => set({ workspaceMode: v as Workspace['mode'] })} />
                    </div>
                  </Row>
                  <Row label="Permissions" hint="How much Claude may do without asking.">
                    <Menu label="Permissions" width={220} trigger={PERMISSION_MODES.find((m) => m.id === draft.permissionMode)?.label ?? ''} value={draft.permissionMode}
                      entries={PERMISSION_MODES.map((m) => ({ value: m.id, label: m.label, secondary: m.hint }))} onSelect={(v) => set({ permissionMode: v as PermissionMode })} />
                  </Row>
                  <Row label="Catch-up window" hint="How late a missed run may still start.">
                    <Menu label="Catch-up window" width={220} trigger={label(grace, String(draft.missedRunGraceMinutes), `${DEFAULT_GRACE_MINUTES} minutes`)} value={String(draft.missedRunGraceMinutes)} entries={grace} onSelect={(v) => set({ missedRunGraceMinutes: Number(v) })} />
                  </Row>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </form>
  );
}
