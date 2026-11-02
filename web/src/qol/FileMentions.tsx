import { useEffect, useId, useState, type KeyboardEvent, type RefObject } from 'react';
import { FileText } from 'lucide-react';

import { mentionAt } from './mention';

/**
 * @ file mentions for a composer: typing @ lists files from the chat's folder, Enter or Tab inserts
 * @path. Call onKeyDown first in the textarea's key handler; spread props on the textarea.
 */
export function useFileMentions(text: string, setText: (t: string) => void, textarea: RefObject<HTMLTextAreaElement | null>, cwd: string | undefined) {
  const [caret, setCaret] = useState(0);
  // Results remember the folder and words they answer, so a slow reply never offers files for older text.
  const [result, setResult] = useState<{ key: string; files: string[] }>({ key: '', files: [] });
  const [idx, setIdx] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const listId = useId();
  const mention = cwd ? mentionAt(text, caret) : null;
  const key = mention && cwd ? `${cwd}|${mention.query}` : '';
  const files = result.key === key ? result.files : [];
  const open = !!mention && files.length > 0 && dismissed !== text;
  useEffect(() => {
    if (!mention || !cwd) return;
    const controller = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/files?cwd=${encodeURIComponent(cwd)}&q=${encodeURIComponent(mention.query)}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : { files: [] }))
        .then((d) => { setResult({ key, files: Array.isArray(d.files) ? d.files : [] }); setIdx(0); })
        .catch(() => { if (!controller.signal.aborted) setResult({ key, files: [] }); });
    }, 120);
    return () => { clearTimeout(t); controller.abort(); };
  }, [mention?.query, mention?.start, cwd]);
  useEffect(() => { if (dismissed !== null && dismissed !== text) setDismissed(null); }, [text, dismissed]);

  const insert = (file: string) => {
    if (!mention) return;
    const quoted = /\s/.test(file) ? `"${file}"` : file;
    const next = `${text.slice(0, mention.start)}@${quoted} ${text.slice(caret)}`;
    const at = mention.start + quoted.length + 2;
    setText(next);
    setCaret(at);
    requestAnimationFrame(() => { const el = textarea.current; if (el) { el.focus(); el.setSelectionRange(at, at); } });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    // Only plain keys belong to the menu; Ctrl+Enter and other chords keep their usual meaning.
    if (!open || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => (i + (e.key === 'ArrowDown' ? 1 : files.length - 1)) % files.length); return true; }
    if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); insert(files[Math.min(idx, files.length - 1)]); return true; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDismissed(text); return true; }
    return false;
  };
  const optionId = (i: number) => `${listId}-file-${i}`;
  const menu = open ? <div className="glass absolute bottom-full left-0 right-0 z-30 mb-2 rounded-[10px] p-1" onMouseDown={(e) => e.preventDefault()}>
    <div className="px-2.5 pb-1 pt-1.5 text-[12px] font-medium uppercase tracking-wide text-text-3">Files in this folder · Enter inserts the path</div>
    <ul id={listId} role="listbox" aria-label="Files" className="max-h-64 overflow-y-auto">
      {files.map((f, i) => {
        const slash = f.lastIndexOf('/');
        return <li key={f} id={optionId(i)} role="option" aria-selected={i === idx} onMouseMove={() => setIdx(i)} onClick={() => insert(f)}
          className={`flex cursor-pointer items-center gap-2 rounded-[6px] px-2.5 py-1.5 ${i === idx ? 'bg-hover' : ''}`}>
          <FileText size={13} aria-hidden className="shrink-0 text-text-3" />
          <span className="shrink-0 text-[13px] text-text">{f.slice(slash + 1)}</span>
          <span className="aw-path-start min-w-0 text-[12px] text-text-2"><bdi>{slash > 0 ? f.slice(0, slash) : ''}</bdi></span>
        </li>;
      })}
    </ul>
  </div> : null;
  const track = (e: { currentTarget: HTMLTextAreaElement }) => setCaret(e.currentTarget.selectionStart);
  return {
    menu,
    onKeyDown,
    props: { onSelect: track, onKeyUp: track, onClick: track },
    aria: open ? { role: 'combobox' as const, 'aria-expanded': true, 'aria-controls': listId, 'aria-activedescendant': optionId(Math.min(idx, files.length - 1)), 'aria-autocomplete': 'list' as const } : {},
  };
}
