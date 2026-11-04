import { useCallback, useEffect, useState } from 'react';
import { Pause, Pencil, Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Button, IconButton, PageHeader, Panel } from '../ui';
import { liveKey } from '../api';
import { safeHref } from '../safeHref';
import { MODELS } from '../models';
import { useProjects } from '../projects/projects';
import { call } from '../settings/ui';
import {
  DAYS, EMPTY_FORM, MAX_AUTOMATIONS, PERMISSION_MODES, TEMPLATES, applyTemplate, fromAutomation, scheduleLabel, toPayload, validate,
  type Automation, type Form, type Run,
} from './model';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'None');
const input = 'st-input';

function RunHistory({ id, onOpenChat }: { id: string; onOpenChat: (key: string) => void }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const r = await call<{ runs: Run[] }>(`api/automations/${id}/runs`);
    if (r.ok) setRuns(r.data?.runs ?? []); else setErr(r.error ?? 'Could not load runs');
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  const cancel = async (runId: string) => { await call(`api/automation-runs/${runId}/cancel`, 'POST'); void load(); };
  if (err) return <p className="text-[length:var(--fs-meta)] text-[var(--stale)]" role="alert">{err}</p>;
  if (!runs) return <p className="text-[length:var(--fs-meta)] text-text-2">Loading runs</p>;
  if (!runs.length) return <p className="text-[length:var(--fs-meta)] text-text-2">No runs yet.</p>;
  return (
    <ul className="flex flex-col gap-1">
      {runs.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[length:var(--fs-meta)] text-text-2">
          <span className="w-[72px] font-medium text-text">{r.status}</span>
          <span>{when(r.startedAt)}</span>
          {r.source && <a className="text-accent-text underline underline-offset-2" href={safeHref(r.source.url)} target="_blank" rel="noreferrer noopener">{r.source.title}</a>}
          {(r.error ?? r.summary) && <span className="min-w-0 flex-1 truncate" title={r.error ?? r.summary!}>{r.error ?? r.summary}</span>}
          {r.sessionId && <button type="button" className="text-accent-text underline underline-offset-2" onClick={() => onOpenChat(liveKey(r.sessionId!))}>Open chat</button>}
          {(r.status === 'pending' || r.status === 'running' || r.status === 'waiting') && <button type="button" className="underline underline-offset-2" onClick={() => cancel(r.id)}>Cancel</button>}
        </li>
      ))}
    </ul>
  );
}

function FormPanel({ initial, folders, onSave, onCancel }: {
  initial: Form; folders: { name: string; folder: string }[]; onSave: (f: Form) => Promise<string | null>; onCancel: () => void;
}) {
  const [f, setF] = useState(initial);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const bad = validate(f);
    if (bad) { setErr(bad); return; }
    setBusy(true);
    const msg = await onSave(f);
    setBusy(false);
    if (msg) setErr(msg);
  };
  const lbl = 'flex flex-col gap-1 text-[length:var(--fs-meta)] text-text-2';
  return (
    <Panel title="Automation">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label className={lbl}>Name<input className={input} value={f.name} onChange={(e) => set('name', e.target.value)} /></label>
        <label className={lbl}>Prompt<textarea className={input} rows={4} value={f.prompt} onChange={(e) => set('prompt', e.target.value)} /></label>
        <label className={lbl}>Trigger
          <select className={input} value={f.triggerKind} onChange={(e) => set('triggerKind', e.target.value as Form['triggerKind'])}>
            <option value="time">On a schedule</option><option value="github">New GitHub PR</option><option value="linear">New Linear issue</option>
          </select>
        </label>
        {f.triggerKind === 'time' && (
          <div className="flex flex-wrap items-end gap-3">
            <label className={lbl}>Repeats
              <select className={input} value={f.scheduleKind} onChange={(e) => set('scheduleKind', e.target.value as Form['scheduleKind'])}>
                <option value="hourly">Hourly</option><option value="daily">Daily</option><option value="weekdays">Weekdays</option><option value="weekly">Weekly</option>
              </select>
            </label>
            {f.scheduleKind === 'weekly' && (
              <label className={lbl}>Day
                <select className={input} value={f.dayOfWeek} onChange={(e) => set('dayOfWeek', Number(e.target.value))}>
                  {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
                </select>
              </label>
            )}
            {f.scheduleKind === 'hourly'
              ? <label className={lbl}>Minute<input className={input} type="number" min={0} max={59} value={f.minute} onChange={(e) => set('minute', Number(e.target.value))} /></label>
              : <label className={lbl}>Time<input className={input} type="time" value={f.time} onChange={(e) => set('time', e.target.value)} /></label>}
          </div>
        )}
        <label className={lbl}>Project
          <select className={input} value={folders.some((p) => p.folder === f.cwd) ? f.cwd : ''} onChange={(e) => e.target.value && set('cwd', e.target.value)}>
            <option value="">Choose a project</option>
            {folders.map((p) => <option key={p.folder} value={p.folder}>{p.name}</option>)}
          </select>
        </label>
        <label className={lbl}>Folder path<input className={input} placeholder="~/code/repo" value={f.cwd} onChange={(e) => set('cwd', e.target.value)} /></label>
        <label className={lbl}>Model
          <select className={input} value={f.model} onChange={(e) => set('model', e.target.value)}>
            <option value="">Default</option>
            {MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
        <label className={lbl}>Permission mode
          <select className={input} value={f.permissionMode} onChange={(e) => set('permissionMode', e.target.value as Form['permissionMode'])}>
            {PERMISSION_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
        <label className={lbl}>Workspace
          <select className={input} value={f.workspaceMode} onChange={(e) => set('workspaceMode', e.target.value as Form['workspaceMode'])}>
            <option value="current">Current folder</option><option value="worktree">New git worktree</option><option value="existing">Existing worktree</option>
          </select>
        </label>
        {f.workspaceMode === 'existing' && <label className={lbl}>Worktree path<input className={input} value={f.workspacePath} onChange={(e) => set('workspacePath', e.target.value)} /></label>}
        {err && <p className="text-[length:var(--fs-meta)] text-[var(--stale)]" role="alert">{err}</p>}
        <div className="flex gap-2"><Button type="submit" variant="primary" disabled={busy}>Save</Button><Button onClick={onCancel}>Cancel</Button></div>
      </form>
    </Panel>
  );
}

export function AutomationsPage({ onOpenChat }: { onOpenChat: (key: string) => void }) {
  const [list, setList] = useState<Automation[] | null>(null);
  const [max, setMax] = useState(MAX_AUTOMATIONS);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<{ id: string | null; form: Form } | null>(null);
  const [openRuns, setOpenRuns] = useState<string | null>(null);
  const projects = useProjects();
  const folders = projects.projects.filter((p) => p.isLocal && p.folder && !p.archived).map((p) => ({ name: p.name, folder: p.folder! }));

  const load = useCallback(async () => {
    const r = await call<{ automations: Automation[]; max: number }>('api/automations');
    if (r.ok && r.data) { setList(r.data.automations); setMax(r.data.max); setError(''); } else setError(r.error ?? 'Could not load automations');
  }, []);
  useEffect(() => { void load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);

  const act = async (url: string, method: string, body?: unknown) => {
    const r = await call(url, method, body);
    if (!r.ok) setError(r.error ?? 'Request failed'); else setError('');
    await load();
    return r;
  };
  const save = async (f: Form): Promise<string | null> => {
    const id = editing?.id;
    const r = await call(id ? `api/automations/${id}` : 'api/automations', id ? 'PATCH' : 'POST', toPayload(f));
    if (!r.ok) return r.error ?? 'Save failed';
    setEditing(null); await load();
    return null;
  };
  const full = (list?.length ?? 0) >= max;

  return (
    <div className="hl-page">
      <div className="hl-wrap">
        <PageHeader title="Automations" subtitle={`${list?.length ?? 0} of ${max}`}
          actions={<><Button icon={RefreshCw} onClick={load}>Refresh</Button><Button variant="primary" icon={Plus} disabled={full} title={full ? `Limit of ${max} reached` : undefined} onClick={() => setEditing({ id: null, form: EMPTY_FORM })}>New</Button></>} />
        {error && <p className="text-[length:var(--fs-body)] text-[var(--stale)]" role="alert">{error}</p>}
        {editing && <FormPanel key={editing.id ?? 'new'} initial={editing.form} folders={folders} onSave={save} onCancel={() => setEditing(null)} />}
        {!editing && !full && (
          <div className="flex flex-wrap items-center gap-2 text-[length:var(--fs-meta)] text-text-2">
            {TEMPLATES.map((t) => <Button key={t.id} onClick={() => setEditing({ id: null, form: applyTemplate(t.id) })}>{t.label}</Button>)}
          </div>
        )}
        {list && !list.length && !editing && <p className="text-[length:var(--fs-body)] text-text-2">No automations yet. Pick a template above or press New.</p>}
        {list?.map((a) => (
          <Panel key={a.id} title={a.name} actions={<>
            <IconButton icon={Play} label="Run now" onClick={() => act(`api/automations/${a.id}/run`, 'POST')} />
            <IconButton icon={a.enabled ? Pause : Play} label={a.enabled ? 'Pause' : 'Resume'} onClick={() => act(`api/automations/${a.id}`, 'PATCH', { enabled: !a.enabled })} />
            <IconButton icon={Pencil} label="Edit" onClick={() => setEditing({ id: a.id, form: fromAutomation(a) })} />
            <IconButton icon={Trash2} label="Delete" onClick={() => { if (confirm(`Delete "${a.name}"?`)) void act(`api/automations/${a.id}`, 'DELETE'); }} />
          </>}>
            <div className="flex flex-col gap-2 text-[length:var(--fs-meta)] text-text-2">
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <span>{scheduleLabel(a.schedule, a.trigger)}</span>
                <span>{a.enabled ? (a.trigger.kind === 'time' ? `Next ${when(a.nextDue)}` : 'Watching') : 'Paused'}</span>
                <span>Last: {a.lastRun ? `${a.lastRun.status}, ${when(a.lastRun.startedAt)}` : 'never'}</span>
                <span className="truncate" title={a.cwd}>{a.cwd}</span>
              </div>
              {a.lastError && <p className="text-[var(--stale)]">{a.lastError}</p>}
              <button type="button" className="w-fit underline underline-offset-2" aria-expanded={openRuns === a.id} onClick={() => setOpenRuns(openRuns === a.id ? null : a.id)}>
                {openRuns === a.id ? 'Hide runs' : 'Show runs'}
              </button>
              {openRuns === a.id && <RunHistory id={a.id} onOpenChat={onOpenChat} />}
            </div>
          </Panel>
        ))}
      </div>
    </div>
  );
}
