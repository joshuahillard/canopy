import { useEffect, useId, useRef, useState } from 'react';
import { BookmarkPlus, NotebookText } from 'lucide-react';
import { Button, GlassOverlay, IconButton } from '../ui';
import { call } from '../settings/ui';
import type { Session } from '../shared';
import { obsidianUrl, useVault } from './store.ts';
import { chatNote, defaultNotePath } from './chatNote.ts';

interface Mention { path: string; title: string; snippet: string }

/** Chat header actions: save the chat as a vault note, and list notes that mention it. Hidden with no vault. */
type Message = { mine: boolean; text: string };

export function ChatVaultButtons({ session, sessionKey, title, messages }: { session: Session | null; sessionKey: string; title: string; messages?: Message[] }) {
  const vault = useVault();
  if (!vault.name || !vault.ok) return null;
  return (
    <span className="flex items-center gap-1">
      <MentionsChip sessionKey={sessionKey} sessionId={session?.session_id ?? ''} />
      <SaveNote session={session} sessionKey={sessionKey} title={title} messages={messages} />
    </span>
  );
}

function SaveNote({ session, sessionKey, title, messages }: { session: Session | null; sessionKey: string; title: string; messages?: Message[] }) {
  const vault = useVault();
  const headId = useId();
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState('');
  const [state, setState] = useState<{ kind: 'idle' | 'busy' | 'exists' | 'saved' | 'error'; msg?: string; saved?: string }>({ kind: 'idle' });
  const content = open ? chatNote(session, sessionKey, title, location.origin, messages) : '';

  const show = () => {
    setPath(defaultNotePath(vault.notesFolder, title, session?.started ?? new Date().toISOString()));
    setState({ kind: 'idle' }); setOpen(true);
  };
  const save = async (overwrite = false) => {
    const p = path.trim().replace(/\\/g, '/');
    if (!/\.md$/i.test(p)) { setState({ kind: 'error', msg: 'The note path must end in .md.' }); return; }
    setState({ kind: 'busy' });
    const r = await call<{ path: string }>('/api/vault/note', 'POST', { path: p, content, overwrite });
    if (r.status === 409 && !overwrite && !/no vault/i.test(r.error ?? '')) setState({ kind: 'exists' });
    else if (!r.ok) setState({ kind: 'error', msg: r.error ?? 'Could not save the note.' });
    else setState({ kind: 'saved', saved: r.data?.path ?? p });
  };
  const href = state.saved ? obsidianUrl(vault, state.saved) : null;

  return (
    <>
      <IconButton icon={BookmarkPlus} label="Save to vault" data-ghost="vault" onClick={show} />
      <GlassOverlay open={open} onClose={() => setOpen(false)} labelledBy={headId} className="vt-dialog">
        <h2 id={headId} className="text-[14px] font-semibold text-text">Save chat to {vault.name}</h2>
        <label className="flex flex-col gap-1 text-[12px] text-text-2">
          Note path
          <input className="st-input" autoFocus spellCheck={false} value={path}
            onChange={(e) => { setPath(e.target.value); setState({ kind: 'idle' }); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && state.kind !== 'busy' && state.kind !== 'saved') void save(); }} />
        </label>
        <pre className="vt-preview" aria-label="Note preview" tabIndex={0}>{content}</pre>
        <div className="flex items-center justify-end gap-2" aria-live="polite">
          {state.kind === 'error' && <span role="alert" className="mr-auto text-[12px] text-stale">{state.msg}</span>}
          {state.kind === 'exists' && <span className="mr-auto text-[12px] text-waiting">A note already exists at this path.</span>}
          {state.kind === 'saved' && (
            <span className="mr-auto flex items-center gap-2 text-[12px] text-done">
              Saved{href && <a className="vt-link" href={href}>Open in Obsidian</a>}
            </span>
          )}
          <Button variant="ghost" onClick={() => setOpen(false)}>{state.kind === 'saved' ? 'Close' : 'Cancel'}</Button>
          {state.kind === 'exists'
            ? <Button variant="primary" onClick={() => save(true)}>Overwrite</Button>
            : state.kind !== 'saved' && <Button variant="primary" disabled={state.kind === 'busy' || !path.trim()} onClick={() => save()}>Save</Button>}
        </div>
      </GlassOverlay>
    </>
  );
}

function MentionsChip({ sessionKey, sessionId }: { sessionKey: string; sessionId: string }) {
  const vault = useVault();
  const [notes, setNotes] = useState<Mention[]>([]);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const popId = useId();

  useEffect(() => {
    let live = true;
    void call<{ notes: Mention[] }>(`/api/vault/mentions?key=${encodeURIComponent(sessionKey)}&id=${encodeURIComponent(sessionId)}`)
      .then((r) => { if (live) setNotes(r.data?.notes ?? []); });
    return () => { live = false; };
  }, [sessionKey, sessionId, vault.path]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  if (!notes.length) return null;
  return (
    <span ref={box} className="relative">
      <button type="button" className="vt-chip" aria-expanded={open} aria-controls={popId} onClick={() => setOpen(!open)}
        aria-label={`${notes.length} vault ${notes.length === 1 ? 'note mentions' : 'notes mention'} this chat`}>
        <NotebookText size={14} aria-hidden="true" />Notes {notes.length}
      </button>
      {open && (
        <ul id={popId} className="vt-pop" aria-label="Notes that mention this chat">
          {notes.map((n) => (
            <li key={n.path}>
              <a className="vt-pop-item" href={obsidianUrl(vault, n.path) ?? undefined} title={n.path}>
                <span className="block truncate text-[13px] text-text">{n.title}</span>
                {n.snippet && <span className="block truncate text-[12px] text-text-2">{n.snippet}</span>}
              </a>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
