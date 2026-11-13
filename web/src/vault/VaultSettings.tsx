import { useEffect, useState } from 'react';
import { Button, Menu } from '../ui';
import { FolderPickButton } from '../FolderBrowser';
import { Field, Hint, Row, call } from '../settings/ui';
import { loadKnown, samePath as same, saveVault, useKnownVaults, useVault, vaultState } from './store.ts';
import type { VaultConfig } from './store.ts';

interface BoardRow { path: string; title: string }
type Patch = Partial<Pick<VaultConfig, 'path' | 'boardsFolder' | 'notesFolder' | 'defaultBoard'>>;

/** Settings section "Obsidian vault": pick or type a vault, then set folders and default board. */
export function VaultSection() {
  const vault = useVault();
  const known = useKnownVaults();
  const state = vaultState(vault, known);
  const [boards, setBoards] = useState<BoardRow[]>([]);
  const [path, setPath] = useState('');
  const [boardsFolder, setBoardsFolder] = useState(vault.boardsFolder);
  const [notesFolder, setNotesFolder] = useState(vault.notesFolder);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [linking, setLinking] = useState('');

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
      <div className="flex items-center gap-3">
        <p className="vt-status min-w-0 flex-1" role="status">
          <span className={`vt-dot ${vault.ok ? 'is-ok' : ''}`} aria-hidden="true" />
          <span className="truncate" title={vault.path ?? undefined}>{state.label}.{vault.error ? ` ${vault.error}` : ''}{vault.path && ` ${vault.path}`}</span>
        </p>
        {state.kind === 'detected' && (
          <Button disabled={busy} onClick={() => { setLinking(state.detected.path); void save({ path: state.detected.path }); }}>
            {busy && linking === state.detected.path ? 'Linking...' : `Link ${state.detected.name}`}
          </Button>
        )}
      </div>
      {err && <p role="alert" className="text-[12px] text-stale">{err}</p>}

      <Field label="Detected vaults">
        {known === null && <Hint>Looking for vaults...</Hint>}
        {known === 'error' && (
          <div className="flex items-center gap-2" role="alert">
            <Hint>Could not look for Obsidian vaults on this PC. Enter a path below.</Hint>
            <Button onClick={() => void loadKnown()}>Look again</Button>
          </div>
        )}
        {Array.isArray(known) && known.length === 0 && <Hint>Obsidian has no vaults on this PC. Enter a path below.</Hint>}
        {Array.isArray(known) && known.length > 0 && (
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
                    <span className="vt-go">{on ? 'Linked' : busy && linking === k.path ? 'Linking...' : 'Link'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Field>

      <Row label="Vault folder">
        <form className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2" onSubmit={(e) => { e.preventDefault(); if (path.trim()) void save({ path: path.trim() }); }}>
          <input className="st-input min-w-0 flex-1 basis-48" aria-label="Vault folder path" placeholder="C:/Users/you/Documents/My Vault" value={path} onChange={(e) => setPath(e.target.value)} />
          <FolderPickButton className="nk-btn nk-btn-default" start={path} disabled={busy} onChoose={(p) => { setPath(p); void save({ path: p }); }} />
          <Button type="submit" disabled={busy || !path.trim() || same(vault.path, path.trim())}>Save</Button>
        </form>
      </Row>

      {vault.path && (
        <>
          <Row label="Boards folder" hint="New boards are created here.">
            <input className="st-input vt-short" aria-label="Boards folder" value={boardsFolder} onChange={(e) => setBoardsFolder(e.target.value)}
              onBlur={() => boardsFolder !== vault.boardsFolder && save({ boardsFolder })} />
          </Row>
          <Row label="Notes folder" hint="Saved chats go here.">
            <input className="st-input vt-short" aria-label="Notes folder" value={notesFolder} onChange={(e) => setNotesFolder(e.target.value)}
              onBlur={() => notesFolder !== vault.notesFolder && save({ notesFolder })} />
          </Row>
          <Row label="Default board" hint={boards.length ? 'Opens first on the board page.' : 'No Kanban boards found in this vault yet.'}>
            <Menu
              label="Default board"
              disabled={busy || !boards.length}
              value={vault.defaultBoard ?? ''}
              trigger={<span className="max-w-48 truncate">{boards.find((b) => b.path === vault.defaultBoard)?.title ?? 'None'}</span>}
              entries={[{ value: '', label: 'None' }, ...boards.map((b) => ({ value: b.path, label: b.title }))]}
              onSelect={(v) => void save({ defaultBoard: v || null })}
            />
          </Row>
        </>
      )}
    </>
  );
}
