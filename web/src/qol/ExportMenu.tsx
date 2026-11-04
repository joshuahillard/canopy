import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ClipboardCopy, Download, FileText, Share } from 'lucide-react';
import { Button, IconButton } from '../ui';
import { COMMAND_EVENT } from '../useShortcuts';
import { chatMarkdown, chatSummary, fileName, type ExportMeta, type ExportRow } from './exportChat';

const itemCls = 'flex h-8 w-full items-center gap-2 whitespace-nowrap rounded-[4px] px-2 text-left text-[length:var(--fs-body)] text-text-2 hover:bg-hover hover:text-text focus-visible:bg-hover focus-visible:text-text';

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Header menu: copy or download the chat as markdown, or copy a short summary for a teammate.
 *  `waiting` keeps the button's slot but hides it, so the header buttons do not move when history finishes loading. */
export function ExportMenu({ data, hidden = false, waiting = false }: { data: () => { meta: ExportMeta; rows: ExportRow[] }; hidden?: boolean; waiting?: boolean }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, [open]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(''), 2400);
    return () => clearTimeout(t);
  }, [note]);
  const close = () => { setOpen(false); button.current?.querySelector('button')?.focus(); };
  const run = async (what: 'markdown' | 'download' | 'summary') => {
    const { meta, rows } = data();
    close();
    if (what === 'download') { download(fileName(meta.title), chatMarkdown(meta, rows)); setNote('Downloaded'); return; }
    const ok = await copy(what === 'summary' ? chatSummary(meta, rows) : chatMarkdown(meta, rows));
    setNote(ok ? (what === 'summary' ? 'Summary copied' : 'Markdown copied') : 'Could not copy. The browser blocked the clipboard.');
  };
  // The palette runs the same three actions through commands; only the open chat's header is mounted.
  const runRef = useRef(run);
  runRef.current = run;
  useEffect(() => {
    const ids: Record<string, 'markdown' | 'download' | 'summary'> = { 'chat.summary': 'summary', 'chat.markdown': 'markdown', 'chat.download': 'download' };
    const onCommand = (e: Event) => { const what = ids[(e as CustomEvent<{ id?: string }>).detail?.id ?? '']; if (what) void runRef.current(what); };
    window.addEventListener(COMMAND_EVENT, onCommand);
    return () => window.removeEventListener(COMMAND_EVENT, onCommand);
  }, []);
  const onKey = (e: KeyboardEvent) => {
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus(); }
  };
  return <div className={waiting ? 'relative invisible' : 'relative'} hidden={hidden}>
    <div ref={button} className="[&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-1 [&_button:focus-visible]:outline-[var(--focus-ring)] [&_button:focus-visible::before]:outline-none"><Button variant="ghost" icon={Share} aria-label="Share or export chat" title="Share or export chat" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}><span className="aw-hdr-label">Share</span></Button></div>
    {open && <div ref={ref} role="menu" aria-label="Share or export" onKeyDown={onKey} className="glass absolute right-0 top-9 z-30 w-max min-w-60 rounded-[var(--r-card)] p-1">
      <button type="button" role="menuitem" className={itemCls} onClick={() => void run('summary')}><ClipboardCopy size={14} aria-hidden />Copy summary for a teammate</button>
      <button type="button" role="menuitem" className={itemCls} onClick={() => void run('markdown')}><FileText size={14} aria-hidden />Copy as markdown</button>
      <button type="button" role="menuitem" className={itemCls} onClick={() => void run('download')}><Download size={14} aria-hidden />Download markdown file</button>
    </div>}
    <span role="status" aria-live="polite" className={note ? 'aw-toast' : 'sr-only'}>{note}</span>
  </div>;
}
