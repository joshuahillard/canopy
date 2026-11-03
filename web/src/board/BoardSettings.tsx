import { useEffect, useState } from 'react';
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
const PRESETS: { id: string; name: string; text: string; columns: AutoColumn[] }[] = [
  { id: 'status', name: 'By chat status', text: 'Waiting on you, Working, Idle, Done. Cards follow each chat.', columns: [
    { title: 'Waiting on you', statuses: ['waiting'], done: false },
    { title: 'Working', statuses: ['working'], done: false },
    { title: 'Idle', statuses: ['idle', 'stale'], done: false },
    { title: 'Done', statuses: ['ended'], done: true },
  ] },
  { id: 'simple', name: 'Simple', text: 'Doing, Paused, Done.', columns: [
    { title: 'Doing', statuses: ['working', 'waiting'], done: false },
    { title: 'Paused', statuses: ['idle', 'stale'], done: false },
    { title: 'Done', statuses: ['ended'], done: true },
  ] },
  { id: 'planning', name: 'Planning', text: 'Backlog, Doing, Review, Done. New chats land in Backlog; you drag them on.', columns: [
    { title: 'Backlog', statuses: ['working', 'waiting', 'idle', 'stale'], done: false },
    { title: 'Doing', statuses: [], done: false },
    { title: 'Review', statuses: [], done: false },
    { title: 'Done', statuses: ['ended'], done: true },
  ] },
];
const sameCols = (a: AutoColumn[], b: AutoColumn[]) => JSON.stringify(a) === JSON.stringify(b);

interface SyncResult { boards: { path: string; title: string; cards: number; created: boolean; changed: boolean; conflict?: boolean }[] }

/** Settings section "Board": how Canopy builds boards from the chats you are working on. */
export function BoardSection({ onOpenBoard }: { onOpenBoard: (path: string) => void }) {
  const vault = useVault();
  const auto = vault.autoBoards;
  const [cols, setCols] = useState<AutoColumn[]>(auto?.columns ?? []);
  const [folder, setFolder] = useState(auto?.folder ?? '');
  const [err, setErr] = useState('');
  const [result, setResult] = useState<SyncResult | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (auto) { setCols(auto.columns); setFolder(auto.folder); } }, [auto?.columns, auto?.folder]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!vault.ok || !auto) {
    return <Hint>Link an Obsidian vault first (Settings, Obsidian vault). Boards are notes in that vault.</Hint>;
  }

  const sync = async (rebuild = false) => {
    setBusy(true);
    const r = await call<SyncResult>('/api/boards/auto/sync', 'POST', { rebuild });
    setBusy(false);
    if (r.ok && r.data) { setResult(r.data); setErr(''); } else setErr(r.error ?? 'Sync failed.');
  };
  const save = async (patch: Partial<AutoBoards>, rebuild = false) => {
    setErr('');
    try { await saveVault({ autoBoards: patch }); } catch (e) { setErr((e as Error).message); return; }
    if (rebuild || patch.groupBy || patch.folder || patch.tags) await sync(rebuild);
  };
  const saveCols = (next: AutoColumn[]) => { setCols(next); if (next.every((c) => c.title.trim())) void save({ columns: next }, true); };
  const editCol = (i: number, patch: Partial<AutoColumn>) => cols.map((c, j) => (j === i ? { ...c, ...patch } : c));
  const preset = PRESETS.find((p) => sameCols(p.columns, cols))?.id ?? 'custom';

  return (
    <>
      <Hint>Canopy makes a board for each thing you are working on and adds a card for every chat. Drag cards between columns on the board; a card you move stays there until its chat changes status.</Hint>
      {err && <p role="alert" className="text-[12px] text-stale">{err}</p>}

      <Row label="Build boards automatically" hint="Checks your chats every 10 seconds.">
        <Switch on={auto.enabled} label="Build boards automatically" onChange={(enabled) => void save({ enabled }).then(() => { if (enabled) void sync(); })} />
      </Row>

      <Row label="One board per" hint="How chats are split into boards.">
        <Segmented label="One board per" value={auto.groupBy} onChange={(groupBy) => void save({ groupBy })}
          options={[{ value: 'project', label: 'Project' }, { value: 'machine', label: 'Machine' }, { value: 'model', label: 'Model' }, { value: 'single', label: 'One board' }]} />
      </Row>

      <Field label="Layout">
        <div role="radiogroup" aria-label="Board layout" className="grid grid-cols-2 gap-2">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={preset === p.id} className="st-card" onClick={() => saveCols(p.columns)}>
              <span className="text-[13px] font-medium text-text">{p.name}</span>
              <span className="text-[12px] text-text-2">{p.text}</span>
            </button>
          ))}
          <div role="radio" aria-checked={preset === 'custom'} aria-disabled="true" className="st-card">
            <span className="text-[13px] font-medium text-text">Custom</span>
            <span className="text-[12px] text-text-2">Edit the columns below. Any change makes a custom layout.</span>
          </div>
        </div>
      </Field>

      <Field label="Columns">
        <Hint>Each column lists the chat statuses that put a card there. A column with none only gets cards you drag in. A done column checks off its cards.</Hint>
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
        <Hint>Column changes apply to existing auto boards too. Cards in a removed column move to their chat's column, so none are lost.</Hint>
      </Field>

      <Row label="When a chat changes status" hint={auto.follow === 'status' ? 'Its card moves to the matching column.' : 'Its card stays where you put it.'}>
        <Segmented label="When a chat changes status" value={auto.follow} onChange={(follow) => void save({ follow })}
          options={[{ value: 'status', label: 'Move the card' }, { value: 'manual', label: 'Leave it' }]} />
      </Row>

      <Row label="Chats to include" hint="Chats active in this window get cards. Older cards stay until you archive them.">
        <select className="st-input vt-short" aria-label="Chats to include" value={auto.days} onChange={(e) => void save({ days: Number(e.target.value) })}>
          {[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>Last {d} day{d === 1 ? '' : 's'}</option>)}
        </select>
      </Row>

      <Field label="Card tags">
        <Row label="Machine" hint="Adds #MAIN-PC or #STREAM-PC."><Switch on={auto.tags.machine} label="Machine tag" onChange={(machine) => void save({ tags: { ...auto.tags, machine } })} /></Row>
        <Row label="Model"><Switch on={auto.tags.model} label="Model tag" onChange={(model) => void save({ tags: { ...auto.tags, model } })} /></Row>
        <Row label="Git branch"><Switch on={auto.tags.branch} label="Branch tag" onChange={(branch) => void save({ tags: { ...auto.tags, branch } })} /></Row>
        <Hint>Tags apply to new cards and to cards whose text you have not edited.</Hint>
      </Field>

      <Row label="Auto boards folder" hint="Inside the vault.">
        <input className="st-input vt-short" aria-label="Auto boards folder" value={folder} onChange={(e) => setFolder(e.target.value)}
          onBlur={() => folder.trim() && folder !== auto.folder && void save({ folder: folder.trim() })} />
      </Row>

      <div className="flex items-center gap-2">
        <Button variant="primary" disabled={busy} onClick={() => void sync()}>{busy ? 'Building...' : 'Build boards now'}</Button>
        <Button disabled={busy} onClick={() => void sync(true)}>Reapply layout to all auto boards</Button>
      </div>
      {result && (
        <div role="status" className="flex flex-col gap-1">
          {result.boards.length === 0 && <Hint>No chats in the window yet, so there are no boards to build.</Hint>}
          {result.boards.map((b) => (
            <button key={b.path} type="button" className="ab-result" onClick={() => onOpenBoard(b.path)}>
              <span className="text-text">{b.title}</span>
              <span className="text-text-2">{b.cards} card{b.cards === 1 ? '' : 's'}{b.created ? ', new' : b.changed ? ', updated' : ''}{b.conflict ? ', changed in Obsidian, will retry' : ''}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}
