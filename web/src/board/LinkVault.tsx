import { useEffect, useState } from 'react';
import { KanbanSquare } from 'lucide-react';
import { Button } from '../ui/buttons';
import { saveVault, type VaultConfig } from '../vault/store';

interface Known { path: string; name: string; open: boolean }

const openSettings = () => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'vault' }));

/** Board page with no reachable vault: link a detected Obsidian vault in one click, or pick another folder in Settings. */
export function LinkVault({ vault }: { vault: VaultConfig }) {
  const [known, setKnown] = useState<Known[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    let live = true;
    fetch('/api/vault/known').then((r) => r.json()).then((b: { vaults?: Known[] }) => { if (live) setKnown(b.vaults ?? []); }).catch(() => { if (live) setKnown([]); });
    return () => { live = false; };
  }, []);

  const link = async (k: Known) => {
    setBusy(k.path); setErr('');
    try { await saveVault({ path: k.path }); } catch (e) { setErr(e instanceof Error ? e.message : 'Could not link this vault.'); }
    setBusy(null);
  };

  const lost = Boolean(vault.path);
  return (
    <div className="bd-empty bd-link">
      <div className="bd-empty-icon"><KanbanSquare size={28} aria-hidden /></div>
      <h2>{lost ? `${vault.name ?? 'The vault'} is not reachable` : 'Link an Obsidian vault'}</h2>
      <p>{lost ? (vault.error ?? 'The vault folder could not be read.') : 'Boards are Obsidian Kanban notes, so the same board opens here and in Obsidian.'}</p>
      {err && <p role="alert" className="bd-link-err">{err}</p>}
      {known === null && <div className="bd-link-list" aria-busy="true" aria-label="Looking for vaults"><span className="bd-sk bd-link-sk" /><span className="bd-sk bd-link-sk" /></div>}
      {known && known.length > 0 && (
        <ul className="bd-link-list" aria-label="Vaults Obsidian knows on this PC">
          {known.map((k) => (
            <li key={k.path}>
              <button type="button" className="bd-link-pick" disabled={busy !== null} onClick={() => void link(k)}>
                <span className="bd-link-text">
                  <span className="bd-link-name">{k.name}</span>
                  <span className="bd-link-path" title={k.path}>{k.path}</span>
                </span>
                <span className="bd-link-go">{busy === k.path ? 'Linking...' : 'Link'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {known && known.length === 0 && <p className="bd-link-none">Obsidian has no vaults on this PC.</p>}
      <div className="mt-3 flex gap-2">
        <Button variant={known && known.length > 0 ? 'default' : 'primary'} onClick={openSettings}>{known && known.length > 0 ? 'Choose another folder' : 'Choose a vault folder'}</Button>
      </div>
    </div>
  );
}
