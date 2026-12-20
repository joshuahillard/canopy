import { useEffect, useMemo, useState } from 'react';
import { Copy, ExternalLink, FileDiff, FilePlus2, Search, X } from 'lucide-react';
import { GlassOverlay, IconButton } from '../ui';
import { listEvents } from '../api';
import type { HookEvent } from '../shared';
import { copyText } from './copyText';
import { collectChanges, editorUrl, lineDiff, type FileChange, type FileEdit } from './fileChanges';

const base = (p: string) => p.split('/').pop() ?? p;
const isScratch = (p: string) => /\/(AppData\/Local\/Temp|tmp|temp)\//i.test(p);
const dir = (p: string) => p.split('/').slice(0, -1).join('/');
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** Every saved event for the chat, subagents included, paged 2,000 at a time. */
async function loadAll(host: string, sessionId: string, signal: AbortSignal): Promise<HookEvent[]> {
  const all: HookEvent[] = [];
  let cursor = { since: new Date(0).toISOString(), offset: '0' };
  for (;;) {
    const page = await listEvents(cursor, { session_id: sessionId, host }, signal);
    all.push(...page.events.filter((e) => e.session_id === sessionId && e.host === host));
    cursor = page.cursor;
    if (page.events.length < 2000) return all;
  }
}

function EditDiff({ edit }: { edit: FileEdit }) {
  // Without the earlier text a diff would claim every line was added, so show the saved text plainly.
  const lines = useMemo(() => (edit.known ? lineDiff(edit.old, edit.new) : edit.new.split('\n').map((text) => ({ type: 'same' as const, text }))), [edit]);
  return <div className="overflow-hidden rounded-[var(--r-card)] border border-border">
    <div className="flex items-center gap-2 border-b border-border bg-[var(--raised)] px-3 py-1.5 text-[length:var(--fs-meta)] text-text-3">
      <span className="text-text-2">{edit.tool === 'Write' ? 'Wrote the file' : 'Edited'}</span>
      {!edit.known && !edit.truncated && <span>Earlier text not saved, showing the new text</span>}
      <span>{time(edit.ts)}</span>
      {edit.agentType && <span className="truncate">by {edit.agentType}</span>}
      {edit.failed && <span className="text-stale">Failed, not applied</span>}
      {!edit.failed && !edit.confirmed && <span>Not confirmed: the edit started but no result came back</span>}
      {edit.truncated && <span>Partial: Canopy saves the first 4,096 characters of each edit, so the end is missing</span>}
    </div>
    <pre className="aw-diff">{lines.length ? lines.map((l, i) => l.type === 'gap'
      ? <div key={i} className="aw-diff-gap">⋯</div>
      : <div key={i} className={`aw-diff-${l.type}`}><span aria-hidden className="aw-diff-sign">{l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' '}</span>{l.text || ' '}</div>)
      : <div className="aw-diff-gap">No text saved for this edit.</div>}</pre>
  </div>;
}

/** A dialog listing the files a chat changed, with each edit as a diff. */
export function FilesPanel({ open, onClose, host, sessionId, title }: { open: boolean; onClose: () => void; host: string; sessionId?: string | null; title: string }) {
  const [files, setFiles] = useState<FileChange[] | null>(null);
  const [error, setError] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [copied, setCopied] = useState('');
  const [filter, setFilter] = useState('');
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = (files ?? []).filter((f) => !q || f.path.toLowerCase().includes(q));
    // Scratch files in temp folders go last so the repo's own files lead.
    return [...list.filter((f) => !isScratch(f.path)), ...list.filter((f) => isScratch(f.path))];
  }, [files, filter]);
  useEffect(() => {
    if (!open || !sessionId) return;
    const controller = new AbortController();
    setFiles(null); setError('');
    loadAll(host, sessionId, controller.signal)
      .then((events) => { const f = collectChanges(events); setFiles(f); setPick((p) => (p && f.some((x) => x.path === p) ? p : f[0]?.path ?? null)); })
      .catch((e) => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : String(e)); });
    return () => controller.abort();
  }, [open, host, sessionId]);
  const file = files?.find((f) => f.path === pick) ?? null;
  const counted = files?.filter((f) => f.counted) ?? [];
  const totals = files ? counted.reduce((t, f) => ({ add: t.add + f.added, del: t.del + f.removed }), { add: 0, del: 0 }) : null;
  return <GlassOverlay open={open} onClose={onClose} label="Files changed" className="aw-files">
    <div className="flex items-center gap-2 border-b border-border px-4 py-3">
      <FileDiff size={16} className="shrink-0 text-text-3" aria-hidden />
      <h2 className="min-w-0 flex-1 truncate text-[length:var(--fs-title)] font-semibold text-text">Files changed <span className="font-normal text-text-3">in {title}</span></h2>
      {totals && files!.length > 0 && <span className="shrink-0 text-[length:var(--fs-meta)] tabular-nums text-text-3">{files!.length} {files!.length === 1 ? 'file' : 'files'}{counted.length > 0 && <> <span className="text-[var(--done)]">+{totals.add}</span> <span className="text-stale">-{totals.del}</span></>}</span>}
      <IconButton icon={X} label="Close" onClick={onClose} />
    </div>
    {!sessionId ? <p className="p-6 text-[length:var(--fs-body)] text-text-2">This chat has no saved tool history yet.</p>
      : error ? <p role="alert" className="p-6 text-[length:var(--fs-body)] text-stale">Could not load the chat's edits: {error}</p>
      : !files ? <p role="status" className="p-6 text-[length:var(--fs-body)] text-text-2">Loading edits…</p>
      : !files.length ? <p className="p-6 text-[length:var(--fs-body)] text-text-2">This chat has not changed any files.</p>
      : <div className="aw-files-body">
        <div className="aw-files-list">
        {files.length > 6 && <label className="mb-1.5 flex h-8 items-center gap-2 rounded-[var(--r-control)] border border-border bg-[var(--raised)] px-2 text-text-3">
          <Search size={13} aria-hidden />
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter files" aria-label="Filter files" className="min-w-0 flex-1 bg-transparent text-[length:var(--fs-body)] text-text outline-none placeholder:text-text-3" />
        </label>}
        <ul aria-label="Files" className="m-0 list-none p-0">
          {shown.map((f, i) => <li key={f.path}>
            {isScratch(f.path) && !isScratch(shown[i - 1]?.path ?? '') && <div className="px-2.5 pb-1 pt-3 text-[length:var(--fs-meta)] font-medium uppercase tracking-wide text-text-3">Temp and scratch files</div>}
            <button type="button" aria-current={f.path === pick || undefined} onClick={() => setPick(f.path)} title={f.path}
              className={`flex w-full min-w-0 flex-col gap-0.5 rounded-[var(--r-control)] px-2.5 py-1.5 text-left hover:bg-hover ${f.path === pick ? 'bg-hover' : ''}`}>
              <span className="flex min-w-0 items-center gap-1.5 text-[length:var(--fs-body)] text-text">
                {f.created && <FilePlus2 size={12} aria-hidden className="shrink-0 text-[var(--done)]" />}
                <span className="min-w-0 truncate" title={f.path}>{base(f.path)}</span>
                {f.created && <span className="shrink-0 text-[length:var(--fs-meta)] text-[var(--done)]">new</span>}
                {f.edits.some((e) => e.truncated) && <span className="shrink-0 text-[length:var(--fs-meta)] text-text-2" title="Some edits were saved only in part">partial</span>}
                {f.counted && <span className="ml-auto shrink-0 text-[length:var(--fs-meta)] tabular-nums"><span className="text-[var(--done)]">+{f.added}</span> <span className="text-stale">-{f.removed}</span></span>}
              </span>
              <span className="min-w-0 truncate text-[length:var(--fs-meta)] text-text-2" title={dir(f.path)}>{dir(f.path)}</span>
            </button>
          </li>)}
          {!shown.length && <li className="px-2.5 py-2 text-[length:var(--fs-meta)] text-text-3">No file matches.</li>}
        </ul>
        </div>
        <section aria-label={file ? `Edits to ${base(file.path)}` : 'Edits'} className="aw-files-diffs">
          {file && <>
            <div className="flex flex-wrap items-center gap-2 pb-2">
              <span className="aw-path-start min-w-0 flex-1 font-mono text-[length:var(--fs-meta)] text-text-2" title={file.path}><bdi>{file.path}</bdi></span>
              <a className="nk-btn nk-btn-ghost" href={editorUrl(file.path)}><ExternalLink size={14} aria-hidden />Open in VS Code</a>
              <button type="button" className="nk-btn nk-btn-ghost" onClick={() => { void copyText(file.path).then((ok) => { setCopied(ok ? 'Copied' : 'Could not copy'); setTimeout(() => setCopied(''), 1500); }); }}>
                <Copy size={14} aria-hidden />{copied || 'Copy path'}
              </button>
            </div>
            <div className="flex flex-col gap-3">{file.edits.map((e) => <EditDiff key={e.id} edit={e} />)}</div>
          </>}
        </section>
      </div>}
  </GlassOverlay>;
}
