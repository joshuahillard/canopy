import { useEffect, useState } from 'react';
import { Button } from '../ui';
import { Field, Hint, Row, call } from '../settings/ui';
import { saveVault, useVault } from './store.ts';
import type { VaultConfig } from './store.ts';

interface Known { path: string; name: string; open: boolean }
interface BoardRow { path: string; title: string }
type Patch = Partial<Pick<VaultConfig, 'path' | 'boardsFolder' | 'notesFolder' | 'defaultBoard'>>;

const same = (a: string | null, b: string) => (a ?? '').replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

/** Settings section "Obsidian vault": pick or type a vault, then set folders and default board. */
export function VaultSection() {
  const vault = useVault();
  const [known, setKnown] = useState<Known[] | null>(null);
  const [boards, setBoards] = useState<BoardRow[]>([]);
  const [path, setPath] = useState('');
  const [boardsFolder, setBoardsFolder] = useState(vault.boardsFolder);
  const [notesFolder, setNotesFolder] = useState(vault.notesFolder);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [linking, setLinking] = useState('');

  useEffect(() => {
    void call<{ vaults: Known[] }>('/api/vault/known').then((r) => setKnown(r.data?.vaults ?? []));
  }, []);
  useEffect(() => { setPath(vault.path ?? ''); setBoardsFolder(vault.boardsFolder); setNotesFolder(vault.notesFolder); }, [vault.path, vault.boardsFolder, vault.notesFolder]);
  useEffect(() => {
    if (!vault.ok) { setBoards([]); return; }
    void call<{ boards: BoardRow[] }>('/api/boards').then((r) => setBoards(r.data?.boards ?? []));
  }, [vault.ok, vault.path]);

  const save = async (patch: Patch) => {
    setBusy(true); setErr('');
    try { await saveVault(patch); } catch (e) { setErr(e instanceof Error ? e.message : 'Could not save the vault settings.'); }
    setBusy(false); setLinking('');
  };

  return (
    <>
      <Hint>Link an Obsidian vault to save chats as notes, search notes from the palette and open boards.</Hint>
      <p className="vt-status" role="status">
        <span className={`vt-dot ${vault.ok ? 'is-ok' : ''}`} aria-hidden="true" />
        {vault.path
          ? <span className="truncate" title={vault.path}>{vault.ok ? `Linked to ${vault.name}` : `${vault.name ?? 'Vault'} is not reachable`}{vault.error ? `. ${vault.error}` : ''}</span>
          : <span>No vault linked.</span>}
      </p>
      {err && <p role="alert" className="text-[12px] text-stale">{err}</p>}

      <Field label="Detected vaults">
        {known === null && <Hint>Looking for vaults...</Hint>}
        {known?.length === 0 && <Hint>Obsidian has no vaults on this PC. Enter a path below.</Hint>}
        {known && known.length > 0 && (
          <ul className="vt-list" aria-label="Detected vaults">
            {known.map((k) => {
              const on = same(vault.path, k.path) && vault.ok;
              return (
                <li key={k.path}>
                  <button type="button" aria-disabled={busy || on} aria-current={on || undefined} className={`vt-pick w-full ${on ? 'is-on' : ''}`}
                    onClick={() => { if (!busy && !on) { setLinking(k.path); void save({ path: k.path }); } }}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] text-text" title={k.name}>{k.name}</span>
                      <span className="block truncate text-[12px] text-text-2" title={k.path}>{k.path}</span>
                    </span>
                    {k.open && <span className="vt-badge">Open in Obsidian</span>}
                    <span className="vt-go">{on ? 'Linked' : busy && linking === k.path ? 'Linking...' : 'Link'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Field>

      <Field label="Vault folder">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (path.trim()) void save({ path: path.trim() }); }}>
          <input className="st-input vt-input" aria-label="Vault folder path" placeholder="C:/Users/you/Documents/My Vault" value={path} onChange={(e) => setPath(e.target.value)} />
          <Button type="submit" disabled={busy || !path.trim() || same(vault.path, path.trim())}>Save</Button>
        </form>
      </Field>

      {vault.path && (
        <>
          <Row label="Boards folder" hint="New boards are created here.">
            <input className="st-input vt-input vt-short" aria-label="Boards folder" value={boardsFolder} onChange={(e) => setBoardsFolder(e.target.value)}
              onBlur={() => boardsFolder !== vault.boardsFolder && save({ boardsFolder })} />
          </Row>
          <Row label="Notes folder" hint="Saved chats go here.">
            <input className="st-input vt-input vt-short" aria-label="Notes folder" value={notesFolder} onChange={(e) => setNotesFolder(e.target.value)}
              onBlur={() => notesFolder !== vault.notesFolder && save({ notesFolder })} />
          </Row>
          <Row label="Default board" hint={boards.length ? 'Opens first on the board page.' : 'No Kanban boards found in this vault yet.'}>
            <select className="st-input vt-input vt-short" aria-label="Default board" disabled={busy || !boards.length} value={vault.defaultBoard ?? ''}
              onChange={(e) => save({ defaultBoard: e.target.value || null })}>
              <option value="">None</option>
              {boards.map((b) => <option key={b.path} value={b.path}>{b.title}</option>)}
            </select>
          </Row>
        </>
      )}
    </>
  );
}
