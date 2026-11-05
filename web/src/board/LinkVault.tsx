import { useState } from 'react';
import { KanbanSquare } from 'lucide-react';
import { Button } from '../ui/buttons';
import { loadKnown, samePath as same, saveVault, useKnownVaults, vaultState, type KnownVault, type VaultConfig } from '../vault/store';

const openSettings = () => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'vault' }));

/** Board page with no reachable vault: link a detected Obsidian vault in one click, or pick another folder in Settings. */
export function LinkVault({ vault, onLinked }: { vault: VaultConfig; onLinked: (name: string) => void }) {
  const known = useKnownVaults();
  const state = vaultState(vault, known);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');

  const link = async (k: KnownVault) => {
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
      <h2>{state.label}</h2>
      <p>{lost ? (vault.error ?? 'The vault folder could not be read.') : 'Link an Obsidian vault to use boards.'}</p>
      <p className="bd-link-note">Auto boards are off. Linking writes nothing. Turning them on in Board settings writes one board per project as Canopy/Boards/Auto/&lt;project&gt;.md in the vault.</p>
      <div className="bd-link-actions">
        {state.kind === 'detected' && <Button variant="primary" aria-disabled={busy !== null} onClick={() => { if (busy === null) void link(state.detected); }}>
          {busy === state.detected.path ? 'Linking...' : `Link ${state.detected.name}`}</Button>}
        <Button variant={state.kind === 'detected' ? 'default' : 'primary'} onClick={openSettings}>Choose a folder</Button>
        {known === 'error' && <Button onClick={() => void loadKnown()}>Look again</Button>}
      </div>
      {err && <p role="alert" className="bd-link-err">{err}</p>}
      {known === null && <div className="bd-link-list" aria-busy="true" aria-label="Looking for vaults"><span className="bd-sk bd-link-sk" /></div>}
      {known === 'error' && <p role="alert" className="bd-link-note">Could not look for Obsidian vaults on this PC.</p>}
      {list.length > 0 && (
        <ul className="bd-link-list" aria-label="Vaults Obsidian knows on this PC">
          {list.map((k) => {
            const saved = lost && same(vault.path, k.path);
            return (
              <li key={k.path}>
                <button type="button" className="bd-link-pick" aria-disabled={busy !== null} onClick={() => { if (busy === null) void link(k); }}>
                  <span className="bd-link-text">
                    <span className="bd-link-name">{k.name}{saved && <span className="bd-link-tag">Saved</span>}</span>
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
