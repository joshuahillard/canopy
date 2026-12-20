import { Fragment, useEffect, useId, useLayoutEffect, useState, type KeyboardEvent, type RefObject } from 'react';
import { BookmarkPlus, MessageSquareText, Pencil, Settings2, Trash2 } from 'lucide-react';
import { Button, GlassOverlay, IconButton } from '../ui';
import { BodyPortal } from '../ui/BodyPortal';
import { deletePrompt, matchPrompts, savePrompt, slashName, usePrompts } from './prompts';
import { matchSkills, useSkills } from './skills';

const MENU_CAP = 6;
/** The text after "/" when the message is only "/word"; plugin skills carry a colon (foreman:onboard). */
const menuQuery = (text: string): string | null => /^\/([\w:.-]*)$/.exec(text)?.[1] ?? null;
interface Entry { id: string; group: string; name: string; hint: string; text: string }

/**
 * Slash menu for a composer: typing "/" lists saved prompts, Enter or Tab inserts one.
 * Call onKeyDown first in the textarea's key handler; it returns true when it used the key.
 */
export function useSlashPrompts(text: string, setText: (t: string) => void, textarea: RefObject<HTMLTextAreaElement | null>) {
  const prompts = usePrompts();
  const query = menuQuery(text);
  const skills = useSkills(query !== null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [idx, setIdx] = useState(0);
  const [managing, setManaging] = useState<{ draft?: string } | null>(null);
  const listId = useId();
  const matches: Entry[] = query === null ? [] : [
    ...matchPrompts(prompts, query).map((p) => ({ id: p.id, group: 'Saved prompts', name: p.name, hint: p.body, text: p.body })),
    ...(['Foreman', 'Skills and commands'] as const).flatMap((group) => matchSkills(skills, query)
      .filter((s) => (s.group === 'Foreman') === (group === 'Foreman')).slice(0, MENU_CAP)
      .map((s) => ({ id: `${group}/${s.name}`, group, name: s.name, hint: s.description, text: `/${s.name} ` }))),
  ];
  const open = query !== null && dismissed !== text;
  // The manage row sits after the matches, so the list is never empty.
  const count = matches.length + 1;
  useEffect(() => setIdx(0), [query]);
  // A dismissal holds only for the exact text it closed on.
  useEffect(() => { if (dismissed !== null && dismissed !== text) setDismissed(null); }, [text, dismissed]);

  const choose = (i: number) => {
    if (i < matches.length) {
      const t = matches[i].text;
      setText(t);
      requestAnimationFrame(() => { const el = textarea.current; if (el) { el.focus(); el.setSelectionRange(t.length, t.length); } });
    }
    else { setDismissed(text); setManaging({}); }
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    // Only plain keys belong to the menu; Ctrl+Enter and other chords keep their usual meaning.
    if (!open || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setIdx((i) => (i + (e.key === 'ArrowDown' ? 1 : count - 1)) % count);
      return true;
    }
    // With nothing matching, Enter sends the text as typed, so Claude Code commands like /compact still work.
    if (e.key === 'Enter' && !matches.length) return false;
    if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); choose(Math.min(idx, count - 1)); return true; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDismissed(text); return true; }
    return false;
  };

  const optionId = (i: number) => `${listId}-opt-${i}`;
  useEffect(() => {
    if (!open) return;
    // The first option keeps its group heading in view.
    if (idx === 0) document.getElementById(listId)?.scrollTo({ top: 0 });
    else document.getElementById(optionId(Math.min(idx, count - 1)))?.scrollIntoView({ block: 'nearest' });
  }, [open, idx, count]); // eslint-disable-line react-hooks/exhaustive-deps
  // On the page body, above the composer, so a scrolling chat column never clips its top rows.
  const [box, setBox] = useState<DOMRect | null>(null);
  useLayoutEffect(() => { if (open) setBox(textarea.current?.closest('.aw-composer')?.getBoundingClientRect() ?? null); }, [open, text]); // eslint-disable-line react-hooks/exhaustive-deps
  const menu = open && box ? <BodyPortal><div className="glass fixed z-50 rounded-[var(--r-card)] p-1" style={{ left: box.left, width: box.width, bottom: window.innerHeight - box.top + 8 }} onMouseDown={(e) => e.preventDefault()}>
    <ul id={listId} role="listbox" aria-label="Saved prompts" className="max-h-64 overflow-y-auto">
      {matches.map((m, i) => <Fragment key={m.id}>
        {(i === 0 || matches[i - 1].group !== m.group) && <li role="presentation" className="px-2.5 pb-1 pt-1.5 text-[length:var(--fs-meta)] font-medium uppercase tracking-wide text-text-3">{m.group}</li>}
        <li id={optionId(i)} role="option" aria-selected={i === idx} onMouseMove={() => setIdx(i)} onClick={() => choose(i)}
          className={`flex cursor-pointer items-baseline gap-3 rounded-[var(--r-control)] px-2.5 py-1.5 ${i === idx ? 'bg-hover' : ''}`}>
          <span className="shrink-0 font-mono text-[length:var(--fs-body)] text-accent-text">/{m.name}</span>
          <span className="min-w-0 truncate text-[length:var(--fs-meta)] text-text-2">{m.hint}</span>
        </li>
      </Fragment>)}
      {!matches.length && <li role="presentation" className="px-2.5 py-1.5 text-[length:var(--fs-meta)] text-text-3">No saved prompt starts with /{query}.</li>}
      <li id={optionId(matches.length)} role="option" aria-selected={idx === matches.length} onMouseMove={() => setIdx(matches.length)} onClick={() => choose(matches.length)}
        className={`mt-0.5 flex cursor-pointer items-center gap-2 rounded-[var(--r-control)] border-t border-border px-2.5 py-1.5 text-[length:var(--fs-meta)] text-text-2 ${idx === matches.length ? 'bg-hover text-text' : ''}`}>
        <Settings2 size={13} aria-hidden />Manage saved prompts
      </li>
    </ul>
    <div className="flex gap-3 px-2.5 pb-1 pt-1.5 text-[length:var(--fs-meta)] text-text-3"><span><kbd className="nk-kbd">Enter</kbd> insert</span><span><kbd className="nk-kbd">Esc</kbd> close</span></div>
  </div></BodyPortal> : null;

  return {
    menu,
    onKeyDown,
    /** Spread on the textarea so screen readers follow the highlighted option. */
    aria: open ? { role: 'combobox' as const, 'aria-expanded': true, 'aria-controls': listId, 'aria-activedescendant': optionId(Math.min(idx, count - 1)), 'aria-autocomplete': 'list' as const } : {},
    saveButton: <Button variant="ghost" icon={BookmarkPlus} title="Save this message as a prompt you can insert with /" disabled={!text.trim() || query !== null} onClick={() => setManaging({ draft: text })}>Save prompt</Button>,
    dialog: <PromptsDialog open={!!managing} draft={managing?.draft} onClose={() => { setManaging(null); textarea.current?.focus(); }} />,
  };
}

function PromptForm({ initial, onDone }: { initial: { id?: string; name: string; body: string }; onDone: () => void }) {
  const [name, setName] = useState(initial.name);
  const [body, setBody] = useState(initial.body);
  const [error, setError] = useState('');
  const save = () => { const e = savePrompt({ id: initial.id, name, body }); if (e) setError(e); else onDone(); };
  return <form className="flex flex-col gap-2 rounded-[var(--r-card)] border border-border bg-[var(--raised)] p-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
    <label className="flex items-center gap-2 text-[length:var(--fs-body)] text-text-2">
      <span className="w-14 shrink-0">Name</span>
      <span className="flex h-8 min-w-0 flex-1 items-center rounded-[var(--r-control)] border border-border bg-[var(--bg)] px-2 font-mono text-[length:var(--fs-body)] text-text">
        /<input autoFocus value={name} onChange={(e) => { setName(e.target.value); setError(''); }} aria-label="Prompt name" placeholder="review" className="min-w-0 flex-1 bg-transparent outline-none" />
      </span>
    </label>
    <label className="flex items-start gap-2 text-[length:var(--fs-body)] text-text-2">
      <span className="w-14 shrink-0 pt-1.5">Prompt</span>
      <textarea value={body} onChange={(e) => { setBody(e.target.value); setError(''); }} aria-label="Prompt text" rows={4}
        className="min-w-0 flex-1 resize-y rounded-[var(--r-control)] border border-border bg-[var(--bg)] px-2 py-1.5 text-[length:var(--fs-body)] leading-[1.5] text-text" />
    </label>
    {name && slashName(name) !== name.trim() && <p className="pl-16 text-[length:var(--fs-meta)] text-text-3">Saves as /{slashName(name) || '…'}</p>}
    {error && <p role="alert" className="pl-16 text-[length:var(--fs-meta)] text-stale">{error}</p>}
    <div className="flex justify-end gap-2"><Button onClick={onDone}>Cancel</Button><Button type="submit" variant="primary">Save prompt</Button></div>
  </form>;
}

/** List, add, edit and delete saved prompts. */
export function PromptsDialog({ open, draft, onClose }: { open: boolean; draft?: string; onClose: () => void }) {
  const prompts = usePrompts();
  const [editing, setEditing] = useState<{ id?: string; name: string; body: string } | null>(null);
  useEffect(() => { if (open) setEditing(draft ? { name: '', body: draft } : null); }, [open, draft]);
  // The dialog renders in a portal, but React still bubbles its keys to the composer's page; keep Escape here.
  return <GlassOverlay open={open} onClose={onClose} label="Saved prompts" className="aw-prompts-dialog">
    <div onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
    <div className="flex items-center gap-2 border-b border-border px-4 py-3">
      <MessageSquareText size={16} className="text-text-3" aria-hidden />
      <h2 className="flex-1 text-[length:var(--fs-title)] font-semibold text-text">Saved prompts</h2>
      {!editing && <Button autoFocus onClick={() => setEditing({ name: '', body: '' })}>New prompt</Button>}
    </div>
    <div className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto p-3">
      {editing && !editing.id && <PromptForm initial={editing} onDone={() => setEditing(null)} />}
      {prompts.map((p) => editing?.id === p.id
        ? <PromptForm key={p.id} initial={editing} onDone={() => setEditing(null)} />
        : <div key={p.id} className="group flex items-start gap-3 rounded-[var(--r-card)] px-2 py-2 hover:bg-hover">
          <span className="w-24 shrink-0 truncate pt-0.5 font-mono text-[length:var(--fs-body)] text-accent-text">/{p.name}</span>
          <p className="line-clamp-2 min-w-0 flex-1 text-[length:var(--fs-body)] leading-[1.5] text-text-2">{p.body}</p>
          <span className="flex shrink-0 gap-1 opacity-60 group-focus-within:opacity-100 group-hover:opacity-100">
            <IconButton icon={Pencil} label={`Edit /${p.name}`} onClick={() => setEditing(p)} />
            <IconButton icon={Trash2} label={`Delete /${p.name}`} onClick={() => deletePrompt(p.id)} />
          </span>
        </div>)}
      {!prompts.length && !editing && <p className="px-2 py-6 text-center text-[length:var(--fs-body)] text-text-3">No saved prompts. Make one, then type / in a message to use it.</p>}
    </div>
    <p className="border-t border-border px-4 py-2.5 text-[length:var(--fs-meta)] text-text-3">Type / at the start of a message to insert a prompt. Prompts live in this browser.</p>
    </div>
  </GlassOverlay>;
}
