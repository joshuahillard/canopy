import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Button, IconButton, Segmented } from '../ui';
import { Field, Hint, Row, Switch, call } from '../settings/ui';
import { saveVault, useVault, type AutoBoards, type AutoColumn } from '../vault/store';

type Status = AutoColumn['statuses'][number];
const STATUSES: { value: Status; label: string }[] = [
  { value: 'waiting', label: 'Waiting on you' },
  { value: 'working', label: 'Working' },
  { value: 'idle', label: 'Idle' },
  { value: 'stale', label: 'Stale' },
  { value: 'ended', label: 'Ended' },
];

// Mirrors PRESETS in server/autoBoards.mjs.
const PRESETS: { id: string; name: string; columns: AutoColumn[] }[] = [
  { id: 'tasks', name: 'Tasks', columns: [
    { title: 'To do', statuses: ['idle', 'stale'], done: false },
    { title: 'Doing', statuses: ['working'], done: false },
    { title: 'Waiting on you', statuses: ['waiting'], done: false },
    { title: 'Done', statuses: ['ended', 'done'], done: true },
  ] },
  { id: 'status', name: 'By chat status', columns: [
    { title: 'Waiting on you', statuses: ['waiting'], done: false },
    { title: 'Working', statuses: ['working'], done: false },
    { title: 'Idle', statuses: ['idle', 'stale'], done: false },
    { title: 'Done', statuses: ['ended'], done: true },
  ] },
  { id: 'simple', name: 'Simple', columns: [
    { title: 'Doing', statuses: ['working', 'waiting'], done: false },
    { title: 'Paused', statuses: ['idle', 'stale'], done: false },
    { title: 'Done', statuses: ['ended'], done: true },
  ] },
  { id: 'planning', name: 'Planning', columns: [
    { title: 'Backlog', statuses: ['working', 'waiting', 'idle', 'stale'], done: false },
    { title: 'Doing', statuses: [], done: false },
    { title: 'Review', statuses: [], done: false },
    { title: 'Done', statuses: ['ended'], done: true },
  ] },
];
// The server saves each column's statuses in its own fixed order, so statuses compare as sets.
const colSig = (cs: AutoColumn[]) => JSON.stringify(cs.map((c) => [c.title, c.done, [...c.statuses].sort()]));
const sameCols = (a: AutoColumn[], b: AutoColumn[]) => colSig(a) === colSig(b);

interface SyncResult { boards: unknown[]; archived?: unknown; projects?: string[] }
interface Archived { path: string; title: string }

/** Settings section "Board": how Canopy builds one board per project from your chats. */
export function BoardSection({ onOpenBoard }: { onOpenBoard: (path: string) => void }) {
  const vault = useVault();
  const auto = vault.autoBoards;
  const [cols, setCols] = useState<AutoColumn[]>(auto?.columns ?? []);
  const [folder, setFolder] = useState(auto?.folder ?? '');
  const [err, setErr] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [projects, setProjects] = useState<string[]>([]);
  const [archived, setArchived] = useState<Archived[]>([]);
  const started = useRef(false);
  useEffect(() => { if (auto) { setCols(auto.columns); setFolder(auto.folder); } }, [auto?.columns, auto?.folder]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadArchived = async () => {
    const r = await call<{ boards: Archived[] }>('/api/vault/auto-archive');
    if (r.ok && r.data) setArchived(r.data.boards);
  };
  const sync = async (rebuild = false, report = false) => {
    setBusy(true);
    const r = await call<SyncResult>('/api/boards/auto/sync', 'POST', { rebuild });
    setBusy(false);
    if (r.ok && r.data) {
      setErr('');
      setProjects(r.data.projects ?? []);
      if (report) setStatus(`Updated ${r.data.boards.length} board${r.data.boards.length === 1 ? '' : 's'}`);
      void loadArchived();
    } else { setStatus(''); setErr(r.error ?? 'Could not update the boards.'); }
  };
  // Opening Settings only reads; it never writes boards.
  useEffect(() => {
    if (!vault.ok || !auto || started.current) return;
    started.current = true;
    void call<{ projects: string[] }>('/api/vault/auto-projects').then((r) => { if (r.ok && r.data) setProjects(r.data.projects); });
    void loadArchived();
  }, [vault.ok, auto]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!vault.ok || !auto) {
    return <Hint>Link an Obsidian vault first (Settings, Obsidian vault). Boards are notes in that vault.</Hint>;
  }

  const save = async (patch: Partial<AutoBoards>, rebuild = false) => {
    setErr(''); setStatus('');
    try { await saveVault({ autoBoards: patch }); } catch (e) { setErr((e as Error).message); return; }
    if ((patch.enabled ?? auto.enabled) && (rebuild || patch.groupBy || patch.folder || patch.tags || patch.skipProjects || patch.hideTrivial !== undefined || patch.hideScheduled !== undefined)) await sync(rebuild, true);
  };
  const saveCols = (next: AutoColumn[]) => { setCols(next); if (next.every((c) => c.title.trim())) void save({ columns: next }, true); };
  const editCol = (i: number, patch: Partial<AutoColumn>) => cols.map((c, j) => (j === i ? { ...c, ...patch } : c));
  const preset = PRESETS.find((p) => sameCols(p.columns, cols))?.id ?? 'custom';
  const skip = auto.skipProjects ?? [];
  const names = [...new Set([...projects, ...skip])].sort((a, b) => a.localeCompare(b));
  const setProject = (name: string, on: boolean) => void save({ skipProjects: on ? skip.filter((n) => n !== name) : [...skip, name] });

  return (
    <>
      {err && <p role="alert" className="text-[12px] text-stale">{err}</p>}

      <Row label="Auto boards" hint="One board per project, with cards grouped by feature.">
        <Switch on={auto.enabled} label="Auto boards" onChange={(enabled) => void save({ enabled }).then(() => { if (enabled) void sync(false, true); })} />
      </Row>

      <Field label="Detected projects">
        {names.length === 0
          ? <Hint>No projects found yet. Start a chat, then refresh.</Hint>
          : <>
            <Hint>Projects found in your chats, which can differ from the sidebar list. Checked ones get a board.</Hint>
            <ul className="flex flex-col gap-1" aria-label="Detected projects">
              {names.map((n) => (
                <li key={n}>
                  <label className="ab-done"><input type="checkbox" checked={!skip.includes(n)} onChange={(e) => setProject(n, e.target.checked)} />{n}</label>
                </li>
              ))}
            </ul>
          </>}
      </Field>

      <Row label="Group boards by">
        <Segmented label="Group boards by" value={auto.groupBy} onChange={(groupBy) => void save({ groupBy })}
          options={[{ value: 'project', label: 'Project' }, { value: 'machine', label: 'Machine' }, { value: 'model', label: 'Model' }, { value: 'single', label: 'One board' }]} />
      </Row>

      <Field label="Columns">
        <div role="radiogroup" aria-label="Columns" className="grid grid-cols-2 gap-2">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={preset === p.id} className="st-card" onClick={() => saveCols(p.columns)}>
              <span className="text-[13px] font-medium text-text">{p.name}</span>
              <span className="text-[12px] text-text-2">{p.columns.map((c) => c.title).join(', ')}</span>
            </button>
          ))}
          {preset === 'custom' && (
            <div role="radio" aria-checked="true" aria-disabled="true" className="st-card">
              <span className="text-[13px] font-medium text-text">Custom</span>
              <span className="text-[12px] text-text-2">{cols.map((c) => c.title).join(', ')}</span>
            </div>
          )}
        </div>
        <div><Button aria-expanded={editing} onClick={() => setEditing(!editing)}>{editing ? 'Hide column editor' : 'Edit columns'}</Button></div>
        {editing && (
          <>
            <Hint>Pick the chat statuses that put a card in each column. A column with none only gets cards you drag in. A done column checks off its cards.</Hint>
            <ol className="flex flex-col gap-2" aria-label="Board columns">
              {cols.map((c, i) => (
                <li key={i} className="ab-col">
                  <div className="flex items-center gap-2">
                    <input className="st-input" aria-label={`Column ${i + 1} name`} value={c.title}
                      onChange={(e) => setCols(editCol(i, { title: e.target.value }))}
                      onBlur={() => { if (!sameCols(cols, auto.columns)) saveCols(cols); }} />
                    <label className="ab-done"><input type="checkbox" checked={c.done} onChange={(e) => saveCols(editCol(i, { done: e.target.checked }))} />Done</label>
                    <IconButton icon={ArrowUp} label={`Move ${c.title} up`} disabled={i === 0} onClick={() => { const n = [...cols]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; saveCols(n); }} />
                    <IconButton icon={ArrowDown} label={`Move ${c.title} down`} disabled={i === cols.length - 1} onClick={() => { const n = [...cols]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; saveCols(n); }} />
                    <IconButton icon={Trash2} label={`Remove ${c.title}`} disabled={cols.length === 1} onClick={() => saveCols(cols.filter((_, j) => j !== i))} />
                  </div>
                  <div className="ab-chips" role="group" aria-label={`Statuses for ${c.title}`}>
                    {STATUSES.map((s) => {
                      const on = c.statuses.includes(s.value);
                      return <button key={s.value} type="button" className="ab-chip" aria-pressed={on}
                        onClick={() => saveCols(cols.map((x, j) => ({ ...x, statuses: j === i ? (on ? x.statuses.filter((v) => v !== s.value) : [...x.statuses, s.value]) : x.statuses.filter((v) => on || v !== s.value) })))}>{s.label}</button>;
                    })}
                  </div>
                </li>
              ))}
            </ol>
            <div><Button icon={Plus} disabled={cols.length >= 12} onClick={() => saveCols([...cols, { title: `Column ${cols.length + 1}`, statuses: [], done: false }])}>Add column</Button></div>
          </>
        )}
      </Field>

      <Row label="Include chats from the last">
        <select className="st-input vt-short" aria-label="Include chats from the last" value={auto.days} onChange={(e) => void save({ days: Number(e.target.value) })}>
          {[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} day{d === 1 ? '' : 's'}</option>)}
        </select>
      </Row>

      <Row label="Hide test and trivial chats">
        <Switch on={auto.hideTrivial} label="Hide test and trivial chats" onChange={(hideTrivial) => void save({ hideTrivial })} />
      </Row>
      <Row label="Hide scheduled agent runs">
        <Switch on={auto.hideScheduled} label="Hide scheduled agent runs" onChange={(hideScheduled) => void save({ hideScheduled })} />
      </Row>
      <Row label="Cards move with chat status" hint="Off keeps a card where you put it.">
        <Switch on={auto.follow === 'status'} label="Cards move with chat status" onChange={(on) => void save({ follow: on ? 'status' : 'manual' })} />
      </Row>

      <Field label="Show on cards">
        <Row label="Machine"><Switch on={auto.tags.machine} label="Machine tag" onChange={(machine) => void save({ tags: { ...auto.tags, machine } })} /></Row>
        <Row label="Model"><Switch on={auto.tags.model} label="Model tag" onChange={(model) => void save({ tags: { ...auto.tags, model } })} /></Row>
        <Row label="Git branch"><Switch on={auto.tags.branch} label="Branch tag" onChange={(branch) => void save({ tags: { ...auto.tags, branch } })} /></Row>
      </Field>

      <Row label="Folder" hint="Inside the vault.">
        <input className="st-input vt-short" aria-label="Folder" value={folder} onChange={(e) => setFolder(e.target.value)}
          onBlur={() => folder.trim() && folder !== auto.folder && void save({ folder: folder.trim() })} />
      </Row>

      <Field label="Archived boards">
        {archived.length === 0
          ? <Hint>None.</Hint>
          : <div className="flex flex-col gap-1">
            {archived.map((b) => (
              <button key={b.path} type="button" className="ab-result" onClick={() => onOpenBoard(b.path)}>
                <span className="text-text">{b.title}</span>
              </button>
            ))}
          </div>}
      </Field>

      <div className="flex items-center gap-2">
        <Button variant="primary" disabled={busy} onClick={() => void sync(false, true)}>{busy ? 'Refreshing...' : 'Refresh now'}</Button>
        {status && <span role="status" className="text-[length:var(--fs-meta)] text-text-2">{status}</span>}
      </div>
    </>
  );
}
