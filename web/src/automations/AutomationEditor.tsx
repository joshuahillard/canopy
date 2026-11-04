import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { LoaderCircle, MoreHorizontal, Play } from 'lucide-react';
import { Button, Menu } from '../ui';
import { MODELS } from '../models';
import { useProjects } from '../projects/projects';
import { Switch } from '../settings/ui';
import { deleteAutomation, runNow, saveAutomation } from './api';
import { PERMISSION_MODES, nextRunPreview, validate, type Automation, type Draft } from './model';
import { RunHistory } from './RunHistory';
import { TriggerEditor } from './TriggerEditor';

const GRACE = [
  { value: '0', label: 'Do not catch up' }, { value: '30', label: '30 minutes' }, { value: '120', label: '2 hours' },
  { value: '720', label: '12 hours' }, { value: '1440', label: '24 hours' },
];
const WORKSPACES = [
  { value: 'current', label: 'Current folder' }, { value: 'worktree', label: 'New git worktree' }, { value: 'existing', label: 'Existing worktree' },
];
const sel = 'st-input !w-auto min-w-44';

const SectionTitle = ({ children }: { children: ReactNode }) => <h2 className="px-1 text-[length:var(--fs-meta)] font-medium text-text-2">{children}</h2>;

function SettingsRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
      <span className="min-w-0">
        <span className="block text-[length:var(--fs-body)] text-text">{label}</span>
        {hint && <span className="mt-0.5 block text-[length:var(--fs-meta)] text-text-2">{hint}</span>}
      </span>
      <span className="shrink-0">{children}</span>
    </div>
  );
}

function PageTab({ id, controls, label, selected, onSelect }: { id: string; controls: string; label: string; selected: boolean; onSelect: () => void }) {
  return (
    <button id={id} type="button" role="tab" aria-selected={selected} aria-controls={controls} onClick={onSelect}
      className={`relative flex h-9 items-center text-[length:var(--fs-body)] leading-none ${selected ? 'text-text' : 'text-text-2 hover:text-text'}`}>
      {label}
      {selected && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[var(--accent-text)]" />}
    </button>
  );
}

export function AutomationEditor({ initial, automation, onSaved, onDeleted, onOpenChat }: {
  initial: Draft; automation: Automation | null; onSaved: (a: Automation) => void; onDeleted: () => void; onOpenChat: (key: string) => void;
}) {
  const [draft, setDraft] = useState<Draft>(initial);
  const [base, setBase] = useState<Draft>(initial);
  const [tab, setTab] = useState<'settings' | 'history'>('settings');
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const projects = useProjects();
  const folders = projects.projects.filter((p) => p.isLocal && p.folder && !p.archived).map((p) => ({ name: p.name, folder: p.folder! }));
  const settingsId = useId();
  const historyId = useId();
  const panelId = useId();

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(base), [draft, base]);
  const id = automation?.id ?? draft.id;
  const showingHistory = Boolean(id) && tab === 'history';
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const bad = validate(draft);
    if (bad) { setError(bad); return; }
    setSaving(true);
    const r = await saveAutomation(draft);
    setSaving(false);
    if (!r.ok || !r.data) { setError(r.error ?? 'Save failed'); return; }
    setBase(draft);
    setError('');
    onSaved(r.data);
  };
  const run = async () => {
    if (!id) return;
    setRunning(true);
    const r = await runNow(id);
    setRunning(false);
    if (r.ok) { setError(''); setTab('history'); } else setError(r.error ?? 'Could not start the run');
  };
  const remove = async () => {
    if (!id) return;
    const r = await deleteAutomation(id);
    if (r.ok) onDeleted(); else { setError(r.error ?? 'Delete failed'); setConfirming(false); }
  };

  const meta = automation?.enabled && automation.nextDue ? nextRunPreview(automation.nextDue) : null;

  return (
    <form className="flex min-h-0 min-w-0 flex-1 flex-col" onSubmit={submit}>
      <div className="w-full shrink-0 border-b border-border">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-2.5 px-8 pt-5">
          <div className="flex items-start gap-6">
            <input autoFocus={!id} aria-label="Automation name" value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="Untitled"
              className="min-w-0 flex-1 bg-transparent text-[length:var(--fs-page)] font-semibold leading-tight text-text outline-none placeholder:text-text-3" />
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
              {id && (
                <Button onClick={run} disabled={running} icon={running ? LoaderCircle : Play}>Run now</Button>
              )}
              <Button type="submit" variant="primary" disabled={saving || (Boolean(id) && !dirty)}>{id ? 'Save' : 'Create'}</Button>
            </div>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[length:var(--fs-meta)] text-text-2">
            <Switch on={draft.enabled} label={draft.enabled ? 'Pause automation' : 'Enable automation'} onChange={(v) => set('enabled', v)} />
            <span>{draft.enabled ? 'Active' : 'Inactive'}</span>
            {draft.cwd && <span className="min-w-0 max-w-[24rem] truncate" title={draft.cwd}>{draft.cwd}</span>}
            {meta && <span>{meta}</span>}
            {automation?.lastError && <span className="text-[var(--stale)]">{automation.lastError}</span>}
            {id && (
              <Menu label="Automation actions" trigger={<MoreHorizontal size={14} aria-hidden />} entries={[{ value: 'delete', label: 'Delete automation' }]}
                onSelect={() => setConfirming(true)} width={200} className="!min-h-7 !px-1.5" />
            )}
          </div>
          {confirming && (
            <div role="alertdialog" aria-label="Confirm delete" className="flex flex-wrap items-center gap-3 rounded-md border border-[var(--stale)] px-3 py-2 text-[length:var(--fs-body)] text-text">
              <span className="min-w-0 flex-1">Delete "{draft.name || 'Untitled'}"? Its run history goes with it.</span>
              <Button onClick={() => setConfirming(false)}>Cancel</Button>
              <Button onClick={remove} className="!text-[var(--stale)]">Delete</Button>
            </div>
          )}
          {error && <p className="text-[length:var(--fs-body)] text-[var(--stale)]" role="alert">{error}</p>}
          {id ? (
            <div role="tablist" aria-label="Automation view" className="flex h-9 items-stretch gap-4">
              <PageTab id={settingsId} controls={panelId} label="Editor" selected={!showingHistory} onSelect={() => setTab('settings')} />
              <PageTab id={historyId} controls={panelId} label="Run history" selected={showingHistory} onSelect={() => setTab('history')} />
            </div>
          ) : <div className="pb-5" />}
        </div>
      </div>

      <div id={id ? panelId : undefined} role={id ? 'tabpanel' : undefined} aria-labelledby={id ? (showingHistory ? historyId : settingsId) : undefined}
        className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-none">
        {showingHistory ? (
          <section className="mx-auto w-full max-w-5xl px-8 py-5 pb-10">
            <SectionTitle>Run history</SectionTitle>
            <div className="mt-3"><RunHistory automationId={id!} onOpenChat={onOpenChat} /></div>
          </section>
        ) : (
          <div className="mx-auto w-full max-w-5xl space-y-8 px-8 py-5 pb-10">
            <section>
              <SectionTitle>Triggers</SectionTitle>
              <div className="mt-3"><TriggerEditor triggers={draft.triggers} onChange={(t) => set('triggers', t)} /></div>
            </section>

            <section>
              <SectionTitle>Instructions</SectionTitle>
              <textarea aria-label="Instructions" rows={8} value={draft.prompt} onChange={(e) => set('prompt', e.target.value)}
                placeholder="What should Claude do each time this runs?" className="st-input mt-3 !py-2 leading-relaxed" />
            </section>

            <section>
              <SectionTitle>Session</SectionTitle>
              <div className="mt-3 divide-y divide-[var(--border)] rounded-md border border-border">
                <SettingsRow label="Project" hint="Runs start in this folder">
                  <span className="flex flex-wrap justify-end gap-2">
                    <select aria-label="Project" className={sel} value={folders.some((p) => p.folder === draft.cwd) ? draft.cwd : ''} onChange={(e) => e.target.value && set('cwd', e.target.value)}>
                      <option value="">Choose a project</option>
                      {folders.map((p) => <option key={p.folder} value={p.folder}>{p.name}</option>)}
                    </select>
                    <input aria-label="Folder path" className={`${sel} !w-56`} placeholder="~/code/repo" value={draft.cwd} onChange={(e) => set('cwd', e.target.value)} />
                  </span>
                </SettingsRow>
                <SettingsRow label="Model">
                  <select aria-label="Model" className={sel} value={draft.model} onChange={(e) => set('model', e.target.value)}>
                    <option value="">Default</option>
                    {MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select>
                </SettingsRow>
                <SettingsRow label="Workspace" hint="This folder, or a git worktree">
                  <span className="flex flex-wrap justify-end gap-2">
                    <select aria-label="Workspace" className={sel} value={draft.workspaceMode} onChange={(e) => set('workspaceMode', e.target.value as Draft['workspaceMode'])}>
                      {WORKSPACES.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}
                    </select>
                    {draft.workspaceMode === 'existing' && (
                      <input aria-label="Worktree path" className={`${sel} !w-56`} placeholder="Worktree path" value={draft.workspacePath} onChange={(e) => set('workspacePath', e.target.value)} />
                    )}
                  </span>
                </SettingsRow>
                <SettingsRow label="Permission mode" hint="How much a run may do without asking">
                  <select aria-label="Permission mode" className={sel} value={draft.permissionMode} onChange={(e) => set('permissionMode', e.target.value as Draft['permissionMode'])}>
                    {PERMISSION_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select>
                </SettingsRow>
                <SettingsRow label="Missed-run grace" hint="Catch up if a scheduled run was missed">
                  <select aria-label="Missed-run grace" className={sel} value={String(draft.missedRunGraceMinutes)} onChange={(e) => set('missedRunGraceMinutes', Number(e.target.value))}>
                    {GRACE.some((g) => g.value === String(draft.missedRunGraceMinutes)) ? null : <option value={String(draft.missedRunGraceMinutes)}>{draft.missedRunGraceMinutes} minutes</option>}
                    {GRACE.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
                  </select>
                </SettingsRow>
              </div>
            </section>
          </div>
        )}
      </div>
    </form>
  );
}
