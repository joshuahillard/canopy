import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { LoaderCircle, MoreHorizontal, Play } from 'lucide-react';
import { Button, Menu, Segmented } from '../ui';
import { MODELS } from '../models';
import { useProjects } from '../projects/projects';
import { Row, Switch } from '../settings/ui';
import { deleteAutomation, runNow, saveAutomation } from './api';
import { PERMISSION_MODES, nextRunPreview, validate, withServerEnabled, type Automation, type Draft } from './model';
import { RunHistory } from './RunHistory';
import { TriggerEditor } from './TriggerEditor';

const GRACE = [
  { value: '0', label: 'Do not catch up' }, { value: '30', label: '30 minutes' }, { value: '120', label: '2 hours' },
  { value: '720', label: '12 hours' }, { value: '1440', label: '24 hours' },
];
const WORKSPACES = [
  { value: 'current', label: 'Current folder' }, { value: 'worktree', label: 'New git worktree' }, { value: 'existing', label: 'Existing worktree' },
];

const SectionTitle = ({ children }: { children: ReactNode }) => <h2 className="px-1 text-[length:var(--fs-meta)] font-medium text-text-2">{children}</h2>;

function Pick({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  const shown = options.find((o) => o.value === value)?.label ?? value;
  return <Menu label={label} trigger={<span>{shown}</span>} entries={options} value={value} onSelect={onChange} width={220} />;
}

export function AutomationEditor({ initial, automation, timeZone, onSaved, onDeleted, onOpenChat, onDirty }: {
  initial: Draft; automation: Automation | null; timeZone?: string; onSaved: (a: Automation) => void; onDeleted: () => void; onOpenChat: (key: string) => void;
  onDirty: (dirty: boolean) => void;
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
  const panelId = useId();

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(base), [draft, base]);
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty]);
  // The list switch pauses or resumes on the server; take that value so Save does not undo it.
  const serverEnabled = automation?.enabled;
  useEffect(() => {
    if (serverEnabled === undefined) return;
    const [d, b] = withServerEnabled(draft, base, serverEnabled);
    setDraft(d);
    setBase(b);
  }, [serverEnabled]);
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
      <div className="w-full shrink-0">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-2.5 px-8 pb-3 pt-5">
          <div className="flex items-start gap-6">
            <input autoFocus={!id} aria-label="Automation name" value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="Untitled"
              className="min-w-0 flex-1 bg-transparent text-[length:var(--fs-page)] font-semibold leading-tight text-text outline-none placeholder:text-text-3" />
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
              {id && (
                <Button onClick={run} disabled={running || dirty} title={dirty ? 'Save your changes first. Run now runs the saved automation.' : undefined} icon={running ? LoaderCircle : Play}>Run now</Button>
              )}
              <Button type="submit" variant="primary" disabled={saving || (Boolean(id) && !dirty)}>{id ? 'Save' : 'Create'}</Button>
            </div>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[length:var(--fs-meta)] text-text-2">
            <Switch on={draft.enabled} label={draft.enabled ? 'Pause automation' : 'Enable automation'} onChange={(v) => set('enabled', v)} />
            <span>{draft.enabled ? 'Active' : 'Inactive'}</span>
            {draft.cwd && <span className="min-w-0 max-w-[24rem] truncate" title={draft.cwd}>{draft.cwd}</span>}
            {meta && <span>{meta}</span>}
            {automation?.lastError && <span className="text-text">{automation.lastError}</span>}
            {id && (
              <Menu label="Automation actions" trigger={<MoreHorizontal size={14} aria-hidden />} entries={[{ value: 'delete', label: 'Delete automation' }]}
                onSelect={() => setConfirming(true)} width={200} className="!px-1.5" />
            )}
          </div>
          {confirming && (
            <div role="alertdialog" aria-label="Confirm delete" className="cg-glass-sm flex flex-wrap items-center gap-3 rounded-[var(--r-control)] !border-[var(--stale)] px-3 py-2 text-[length:var(--fs-body)] text-text">
              <span className="min-w-0 flex-1">Delete "{draft.name || 'Untitled'}"? Its run history goes with it.</span>
              <Button onClick={() => setConfirming(false)}>Cancel</Button>
              <Button onClick={remove} className="!border-[var(--stale)]">Delete</Button>
            </div>
          )}
          {error && <p className="text-[length:var(--fs-body)] text-text" role="alert">{error}</p>}
          {id ? (
            <Segmented className="self-start" label="Automation view" value={showingHistory ? 'history' : 'settings'}
              options={[{ value: 'settings', label: 'Editor' }, { value: 'history', label: 'Run history' }]} onChange={setTab} />
          ) : <div className="pb-5" />}
        </div>
      </div>

      <div id={id ? panelId : undefined} className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-none">
        {showingHistory ? (
          <section className="mx-auto w-full max-w-5xl px-8 py-5 pb-10">
            <SectionTitle>Run history</SectionTitle>
            <div className="mt-3"><RunHistory automationId={id!} onOpenChat={onOpenChat} /></div>
          </section>
        ) : (
          <div className="mx-auto w-full max-w-5xl space-y-8 px-8 py-5 pb-10">
            <section>
              <SectionTitle>Triggers</SectionTitle>
              <div className="mt-3"><TriggerEditor triggers={draft.triggers} timeZone={timeZone} onChange={(t) => set('triggers', t)} /></div>
            </section>

            <section>
              <SectionTitle>Instructions</SectionTitle>
              <textarea aria-label="Instructions" rows={8} value={draft.prompt} onChange={(e) => set('prompt', e.target.value)}
                placeholder="What should Claude do each time this runs?" className="st-input mt-3 !py-2 leading-relaxed" />
            </section>

            <section>
              <SectionTitle>Session</SectionTitle>
              <div className="glass mt-3 rounded-[var(--r-card)] px-4">
                <Row label="Project" hint="Runs start in this folder">
                  <span className="flex flex-wrap justify-end gap-2">
                    <Pick label="Project" value={folders.some((p) => p.folder === draft.cwd) ? draft.cwd : ''} onChange={(v) => v && set('cwd', v)}
                      options={[{ value: '', label: 'Choose a project' }, ...folders.map((p) => ({ value: p.folder, label: p.name }))]} />
                    <input aria-label="Folder path" className="st-input !w-56" placeholder="~/code/repo" value={draft.cwd} onChange={(e) => set('cwd', e.target.value)} />
                  </span>
                </Row>
                <Row label="Model">
                  <Pick label="Model" value={draft.model} onChange={(v) => set('model', v)} options={[{ value: '', label: 'Default' }, ...MODELS.map((m) => ({ value: m.id, label: m.label }))]} />
                </Row>
                <Row label="Workspace" hint="This folder, or a git worktree">
                  <span className="flex flex-wrap justify-end gap-2">
                    <Pick label="Workspace" value={draft.workspaceMode} onChange={(v) => set('workspaceMode', v as Draft['workspaceMode'])} options={WORKSPACES} />
                    {draft.workspaceMode === 'existing' && (
                      <input aria-label="Worktree path" className="st-input !w-56" placeholder="Worktree path" value={draft.workspacePath} onChange={(e) => set('workspacePath', e.target.value)} />
                    )}
                  </span>
                </Row>
                <Row label="Permission mode" hint="How much a run may do without asking">
                  <Pick label="Permission mode" value={draft.permissionMode} onChange={(v) => set('permissionMode', v as Draft['permissionMode'])} options={PERMISSION_MODES.map((m) => ({ value: m.id, label: m.label }))} />
                </Row>
                <Row label="Missed-run grace" hint="Catch up if a scheduled run was missed">
                  <Pick label="Missed-run grace" value={String(draft.missedRunGraceMinutes)} onChange={(v) => set('missedRunGraceMinutes', Number(v))}
                    options={GRACE.some((g) => g.value === String(draft.missedRunGraceMinutes)) ? GRACE : [{ value: String(draft.missedRunGraceMinutes), label: `${draft.missedRunGraceMinutes} minutes` }, ...GRACE]} />
                </Row>
              </div>
            </section>
          </div>
        )}
      </div>
    </form>
  );
}
