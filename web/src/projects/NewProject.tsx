import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createProject, SWATCHES } from './projects';
import type { ServerProject } from './projects';
import { usePlaced } from './ProjectRow';
import { FolderPickButton } from '../FolderBrowser';
import { isMac } from '../TitleBar';
import { hostLabel, hostNames, localHost } from '../machines';

/** The form behind the + on the Projects heading: name, machine, folder and color. */
export function NewProject({ onClose, onCreated }: { onClose: () => void; onCreated: (p: ServerProject) => void }) {
  const ref = useRef<HTMLFormElement>(null);
  usePlaced(ref, 12);
  const hosts = hostNames();
  const [name, setName] = useState('');
  const [host, setHost] = useState(localHost() || hosts[0] || '');
  const [folder, setFolder] = useState('');
  const [color, setColor] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const local = host === localHost();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('input')?.focus();
  }, []);

  useEffect(() => {
    if (!error) return;
    const form = ref.current;
    if (!form) return;
    const folderInput = form.querySelector<HTMLInputElement>('label:nth-of-type(3) input');
    const nameInput = form.querySelector<HTMLInputElement>('label:first-of-type input');
    const field = (error.toLowerCase().includes('folder') || error.toLowerCase().includes('directory') ? folderInput : null) ?? nameInput ?? folderInput;
    field?.focus();
  }, [error]);

  useEffect(() => {
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !(e.target as Element).closest?.('.nk-scrim')) onCloseRef.current(); };
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onCloseRef.current(); } };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', esc); };
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    createProject({ name: name.trim(), host, folder: folder.trim(), color }).then(
      (p) => { onCreated(p); onClose(); },
      (err: Error) => { setError(err.message); setBusy(false); },
    );
  };
  return (
    <form ref={ref} role="dialog" aria-label="New project" onSubmit={submit} className="glass aw-proj-menu aw-proj-new">
      <label>Project name
        <input type="text" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} />
      </label>
      <label>Machine
        <select value={host} onChange={(e) => setHost(e.target.value)}>
          {hosts.map((h) => <option key={h} value={h}>{hostLabel(h)}{h === localHost() ? ' (this PC)' : ''}</option>)}
        </select>
      </label>
      <label>Folder
        <span className="flex items-center gap-1">
          <input type="text" value={folder} required spellCheck={false} placeholder={local ? (isMac() ? '/Users/you/Developer/project' : 'C:/Users/you/project') : 'Absolute path on that machine'} onChange={(e) => setFolder(e.target.value)} />
          {local && <FolderPickButton start={folder} onChoose={setFolder} />}
        </span>
        <small>{local ? 'Must be an existing folder on this PC.' : 'Typed as an absolute path; it is not checked until a chat runs there.'}</small>
      </label>
      <div className="aw-proj-sec">
        Color
        <div role="radiogroup" aria-label="Project color" className="aw-proj-swatches mt-1">
          {SWATCHES.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={color === s.id} aria-label={s.label} title={s.label} className="aw-proj-swatch" style={{ background: s.hex }}
              onClick={() => setColor(color === s.id ? null : s.id)} />
          ))}
        </div>
      </div>
      {error && <p role="alert" className="aw-proj-error">{error}</p>}
      <div className="aw-proj-actions justify-end">
        <button type="button" className="aw-proj-small" onClick={onClose}>Cancel</button>
        <button type="submit" className="aw-proj-small aw-proj-primary" disabled={busy || !name.trim() || !folder.trim()}>Create project</button>
      </div>
    </form>
  );
}
