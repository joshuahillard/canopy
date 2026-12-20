import { useEffect, useMemo, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { Button } from '../ui';
import { getDetect, pickFolder, type Choice, type ChoiceId, type Detect } from '../setup/api';

interface Row { key: string; choice: Choice; name: string; note: string; disabled: boolean }

const joinPath = (base: string, leaf: string) => `${base.replace(/[\\/]+$/, '')}${base.includes('\\') ? '\\' : '/'}${leaf}`;
const keyOf = (c: Choice) => `${c.id}:${c.path}`;
const message = (e: unknown) => (e instanceof Error && !(e instanceof TypeError) ? e.message : 'Could not reach the Canopy server.');

function rowsFrom(det: Detect): Row[] {
  const rows: Row[] = det.vaults.map((v) => ({ key: `obsidian:${v.path}`, choice: { id: 'obsidian', path: v.path }, name: `Obsidian: ${v.name}`, note: v.path, disabled: false }));
  for (const s of det.storage ?? []) {
    const local = s.id === 'local';
    rows.push({
      key: `${s.id}:${s.path}`,
      choice: { id: s.id, path: s.path },
      name: local ? 'Documents' : s.label,
      note: s.found ? (local ? `${s.path} (a Canopy folder is created here)` : `Found: ${s.path}`) : 'Not found on this computer',
      disabled: !s.found,
    });
  }
  return rows;
}

function initial(det: Detect, rows: Row[]): string {
  const pre = det.preselect;
  if (pre) {
    const hit = rows.find((r) => r.choice.path === pre.path && !r.disabled);
    if (hit && hit.choice.id !== 'obsidian') return hit.key;
  }
  return rows.find((r) => !r.disabled && r.choice.id !== 'obsidian')?.key ?? '';
}

export function Location({ onNext, onBack }: { onNext: (choice: Choice) => void; onBack: () => void }) {
  const [det, setDet] = useState<Detect | null>(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<Choice | null>(null);
  const [sel, setSel] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    setError('');
    getDetect(ac.signal).then((d) => { setDet(d); setSel(initial(d, rowsFrom(d))); }, (e) => { if (!ac.signal.aborted) setError(message(e)); });
    return () => ac.abort();
  }, [attempt]);

  const rows = useMemo(() => {
    const base = det ? rowsFrom(det) : [];
    if (picked) base.push({ key: keyOf(picked), choice: picked, name: 'A folder you chose', note: picked.path, disabled: false });
    return base;
  }, [det, picked]);

  const choose = async () => {
    setBusy(true); setError('');
    try {
      const { path } = await pickFolder(picked?.path || rows.find((r) => r.key === sel)?.choice.path);
      if (path) { const c: Choice = { id: 'folder' as ChoiceId, path }; setPicked(c); setSel(keyOf(c)); }
    } catch (e) { setError(message(e)); }
    setBusy(false);
  };

  const current = rows.find((r) => r.key === sel);
  if (!det) {
    return error
      ? <>
          <p role="alert" className="text-[length:var(--fs-body)] text-stale">{error}</p>
          <div className="su-actions">
            <Button variant="ghost" onClick={onBack}>Back</Button>
            <Button variant="primary" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
          </div>
        </>
      : <div role="status" aria-busy="true" className="flex flex-col gap-3"><span className="sr-only">Looking for your files</span>{[100, 82, 64].map((w) => <span key={w} className="su-skel" style={{ width: `${w}%` }} aria-hidden="true" />)}</div>;
  }
  return (
    <>
      <fieldset className="su-field">
        <legend className="su-label">Where do you keep your files?</legend>
        <div className="vt-list ob-pick">
          {rows.map((r) => (
            <label key={r.key} className="vt-pick" aria-disabled={r.disabled || undefined} style={r.disabled ? { opacity: 0.55 } : undefined}>
              <input type="radio" name="where" value={r.key} checked={sel === r.key} disabled={r.disabled} onChange={() => setSel(r.key)} />
              <span className="min-w-0 flex-1">
                <span className="block text-[length:var(--fs-body)] text-text">{r.name}</span>
                <span className="block text-[length:var(--fs-meta)] text-text-2" style={{ overflowWrap: 'anywhere' }}>{r.note}</span>
              </span>
            </label>
          ))}
        </div>
        <div><Button icon={FolderOpen} variant="ghost" disabled={busy} onClick={() => void choose()}>Choose a folder...</Button></div>
      </fieldset>
      {current && (
        <p role="status" className="text-[length:var(--fs-meta)] text-text-2" style={{ overflowWrap: 'anywhere' }}>
          {current.choice.id === 'obsidian' && 'This is an existing Obsidian vault. Nothing in it is changed except the new Canopy folder. '}
          Canopy will create {joinPath(current.choice.path, 'Canopy')} with Boards/Getting Started.md and README.md, plus empty Boards and Chats folders. Existing files are never overwritten.
        </p>
      )}
      {error && <p role="alert" className="text-[length:var(--fs-body)] text-stale">{error}</p>}
      <div className="su-actions">
        <Button variant="ghost" onClick={onBack}>Back</Button>
        <Button variant="primary" disabled={!current || busy} onClick={() => current && onNext(current.choice)}>{current?.choice.id === 'obsidian' ? 'Add Canopy to this vault' : 'Set up this folder'}</Button>
      </div>
    </>
  );
}
