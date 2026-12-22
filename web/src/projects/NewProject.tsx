import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { CreateProjectError, createProject, SWATCHES, type ProjectField } from './projects';
import type { ServerProject } from './projects';
import { OPEN_TRIGGER, usePlaced } from './ProjectRow';
import { FolderPickButton } from '../FolderBrowser';
import { isMac } from '../TitleBar';
import { hostLabel, hostNames, localHost } from '../machines';
import { nameKeywords, newProjectBody } from './projectForm';

/** The form behind the + on the Projects heading: name, chats about, machine, optional folder and color. */
export function NewProject({ onClose, onCreated, anchor }: { onClose: (byKey?: boolean) => void; onCreated: (p: ServerProject) => void; anchor?: () => Element | null }) {
  const ref = useRef<HTMLFormElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const hostRef = useRef<HTMLSelectElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const topicRef = useRef<HTMLInputElement>(null);
  usePlaced(ref, 12, anchor, undefined, !!anchor);
  const hosts = hostNames();
  const [name, setName] = useState('');
  const [host, setHost] = useState(localHost() || hosts[0] || '');
  const [folder, setFolder] = useState('');
  // Follows the name's words until the field is typed in; a project with a folder matches by folder, so it starts blank.
  const [about, setAbout] = useState<string | null>(null);
  const chatsAbout = about ?? (folder.trim() ? '' : nameKeywords(name).join(', '));
  const [color, setColor] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [errorField, setErrorField] = useState<ProjectField | null>(null);
  const [busy, setBusy] = useState(false);
  const local = host === localHost();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('input')?.focus();
  }, []);

  useEffect(() => {
    if (!error) return;
    const target = { name: nameRef, host: hostRef, folder: folderRef, color: nameRef, topic: topicRef }[errorField ?? 'name'];
    target.current?.focus();
  }, [error, errorField]);

  useEffect(() => {
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !(e.target as Element).closest?.('.nk-scrim') && !(e.target as Element).closest?.(OPEN_TRIGGER)) onCloseRef.current(); };
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onCloseRef.current(true); } };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', esc); };
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setErrorField(null);
    createProject(newProjectBody({ name, host, folder, color, chatsAbout })).then(
      (p) => { onCreated(p); onClose(!!ref.current?.contains(document.activeElement)); },
      (err: unknown) => {
        if (err instanceof CreateProjectError) { setErrorField(err.field); setError(err.message); }
        else setError(err instanceof Error ? err.message : String(err));
        setBusy(false);
      },
    );
  };
  return (
    <form ref={ref} role="dialog" aria-label="New project" onSubmit={submit} className="glass aw-proj-menu aw-proj-form">
      <label>Project name
        <input ref={nameRef} type="text" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} />
      </label>
      <label>Chats about
        <input ref={topicRef} type="text" value={chatsAbout} spellCheck={false} placeholder="zendesk, macros" onChange={(e) => setAbout(e.target.value)} />
        <small>Comma-separated words. A chat that mentions one lands in this project.</small>
      </label>
      <label>Machine
        <select ref={hostRef} value={host} onChange={(e) => setHost(e.target.value)}>
          {hosts.map((h) => <option key={h} value={h}>{hostLabel(h)}{h === localHost() ? ' (this PC)' : ''}</option>)}
        </select>
      </label>
      <label>Folder (optional)
        <span className="flex items-center gap-1">
          <input ref={folderRef} type="text" value={folder} spellCheck={false} placeholder={local ? (isMac() ? '/Users/you/Developer/project' : 'C:/Users/you/project') : 'Absolute path on that machine'} onChange={(e) => setFolder(e.target.value)} />
          {local && <FolderPickButton start={folder} onChoose={setFolder} />}
        </span>
        <small>{local ? 'Leave blank for a topic project. A folder must exist on this PC.' : 'Typed as an absolute path; it is not checked until a chat runs there.'}</small>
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
        <button type="button" className="aw-proj-small" onClick={() => onClose(true)}>Cancel</button>
        <button type="submit" className="aw-proj-small aw-proj-primary" disabled={busy || !name.trim()}>Create project</button>
      </div>
    </form>
  );
}
