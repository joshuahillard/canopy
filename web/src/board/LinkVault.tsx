import { useCallback, useEffect, useState } from 'react';
import { KanbanSquare } from 'lucide-react';
import { Button } from '../ui/buttons';
import { saveVault, type VaultConfig } from '../vault/store';

interface Known { path: string; name: string; open: boolean }

const openSettings = () => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'vault' }));
const same = (a: string | null, b: string) => (a ?? '').replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

/** Board page with no reachable vault: link a detected Obsidian vault in one click, or pick another folder in Settings. */
export function LinkVault({ vault, onLinked }: { vault: VaultConfig; onLinked: (name: string) => void }) {
  const [known, setKnown] = useState<Known[] | null | 'error'>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');

  const detect = useCallback((signal?: AbortSignal) => {
    setKnown(null);
    fetch('/api/vault/known', { signal })
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then((b: { vaults?: Known[] }) => setKnown(b.vaults ?? []))
      .catch(() => { if (!signal?.aborted) setKnown('error'); });
  }, []);
  useEffect(() => { const ctl = new AbortController(); detect(ctl.signal); return () => ctl.abort(); }, [detect]);

  const link = async (k: Known) => {
    setBusy(k.path); setErr('');
    try {
      const v = await saveVault({ path: k.path });
      if (v.ok) { onLinked(v.name ?? k.name); return; }
      setErr(v.error ?? `${k.name} could not be read.`);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not link this vault.'); }
    setBusy(null);
  };

  const lost = Boolean(vault.path);
  const list = Array.isArray(known) ? known : [];
  return (
    <div className="bd-empty bd-link">
      <div className="bd-empty-icon"><KanbanSquare size={28} aria-hidden /></div>
      <h2>{lost ? `${vault.name ?? 'The vault'} is not reachable` : 'Link an Obsidian vault'}</h2>
      <p>{lost ? (vault.error ?? 'The vault folder could not be read.') : 'Boards are Obsidian Kanban notes, so the same board opens here and in Obsidian.'}</p>
      <div className="mt-3 flex gap-2">
        <Button variant={list.length ? 'default' : 'primary'} onClick={openSettings}>Choose a folder</Button>
        {known === 'error' && <Button onClick={() => detect()}>Look again</Button>}
      </div>
      {err && <p role="alert" className="bd-link-err">{err}</p>}
      {known === null && <div className="bd-link-list" aria-busy="true" aria-label="Looking for vaults"><span className="bd-sk bd-link-sk" /></div>}
      {known === 'error' && <p role="alert" className="bd-link-note">Could not look for Obsidian vaults on this PC.</p>}
      {known !== null && known !== 'error' && known.length === 0 && <p className="bd-link-note">Obsidian has no vaults on this PC.</p>}
      {list.length > 0 && (
        <ul className="bd-link-list" aria-label="Vaults Obsidian knows on this PC">
          {list.map((k) => {
            const saved = lost && same(vault.path, k.path);
            return (
              <li key={k.path}>
                <button type="button" className="bd-link-pick" aria-disabled={busy !== null} onClick={() => { if (busy === null) void link(k); }}>
                  <span className="bd-link-text">
                    <span className="bd-link-name">{k.name}{saved && <span className="bd-link-tag">Saved</span>}{k.open && <span className="bd-link-tag">Open in Obsidian</span>}</span>
                    <span className="bd-link-path" title={k.path}>{k.path}</span>
                  </span>
                  <span className="bd-link-go">{busy === k.path ? 'Linking...' : saved ? 'Try again' : 'Link'}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
