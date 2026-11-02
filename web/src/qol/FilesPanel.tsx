import { useEffect, useMemo, useState } from 'react';
import { Copy, ExternalLink, FileDiff, FilePlus2, X } from 'lucide-react';
import { GlassOverlay, IconButton } from '../ui';
import { listEvents } from '../api';
import type { HookEvent } from '../shared';
import { collectChanges, editorUrl, lineDiff, type FileChange, type FileEdit } from './fileChanges';

const base = (p: string) => p.split('/').pop() ?? p;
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
  const lines = useMemo(() => lineDiff(edit.old, edit.new), [edit]);
  return <div className="overflow-hidden rounded-[8px] border border-border">
    <div className="flex items-center gap-2 border-b border-border bg-[var(--raised)] px-3 py-1.5 text-[12px] text-text-3">
      <span className="text-text-2">{edit.tool === 'Write' ? 'Wrote the file' : 'Edited'}</span>
      <span>{time(edit.ts)}</span>
      {edit.agentType && <span className="truncate">by {edit.agentType}</span>}
      {edit.failed && <span className="text-stale">Failed, not applied</span>}
      {edit.truncated && <span title="Saved tool input is capped at 4,096 characters.">Partial: the saved input was cut off</span>}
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
  const [copied, setCopied] = useState(false);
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
  const totals = files ? files.reduce((t, f) => ({ add: t.add + f.added, del: t.del + f.removed }), { add: 0, del: 0 }) : null;
  return <GlassOverlay open={open} onClose={onClose} label="Files changed" className="aw-files">
    <div className="flex items-center gap-2 border-b border-border px-4 py-3">
      <FileDiff size={16} className="shrink-0 text-text-3" aria-hidden />
      <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-text">Files changed <span className="font-normal text-text-3">in {title}</span></h2>
      {totals && files!.length > 0 && <span className="shrink-0 text-[12.5px] tabular-nums text-text-3">{files!.length} {files!.length === 1 ? 'file' : 'files'} <span className="text-[var(--done)]">+{totals.add}</span> <span className="text-stale">-{totals.del}</span></span>}
      <IconButton icon={X} label="Close" onClick={onClose} />
    </div>
    {!sessionId ? <p className="p-6 text-[13px] text-text-2">This chat has no saved tool history yet.</p>
      : error ? <p role="alert" className="p-6 text-[13px] text-stale">Could not load the chat's edits: {error}</p>
      : !files ? <p role="status" className="p-6 text-[13px] text-text-2">Loading edits…</p>
      : !files.length ? <p className="p-6 text-[13px] text-text-2">This chat has not changed any files.</p>
      : <div className="aw-files-body">
        <ul aria-label="Files" className="aw-files-list">
          {files.map((f) => <li key={f.path}>
            <button type="button" aria-current={f.path === pick || undefined} onClick={() => setPick(f.path)} title={f.path}
              className={`flex w-full flex-col gap-0.5 rounded-[6px] px-2.5 py-1.5 text-left hover:bg-hover ${f.path === pick ? 'bg-hover' : ''}`}>
              <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-text">
                {f.created && <FilePlus2 size={12} aria-label="New file" className="shrink-0 text-[var(--done)]" />}
                <span className="truncate">{base(f.path)}</span>
                <span className="ml-auto shrink-0 text-[11.5px] tabular-nums"><span className="text-[var(--done)]">+{f.added}</span> <span className="text-stale">-{f.removed}</span></span>
              </span>
              <span className="truncate text-[11.5px] text-text-3">{dir(f.path)}</span>
            </button>
          </li>)}
        </ul>
        <section aria-label={file ? `Edits to ${base(file.path)}` : 'Edits'} className="aw-files-diffs">
          {file && <>
            <div className="flex flex-wrap items-center gap-2 pb-2">
              <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-text-2" title={file.path}>{file.path}</span>
              <a className="nk-btn nk-btn-ghost" href={editorUrl(file.path)}><ExternalLink size={14} aria-hidden />Open in VS Code</a>
              <button type="button" className="nk-btn nk-btn-ghost" onClick={() => { void navigator.clipboard.writeText(file.path).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>
                <Copy size={14} aria-hidden />{copied ? 'Copied' : 'Copy path'}
              </button>
            </div>
            <div className="flex flex-col gap-3">{file.edits.map((e) => <EditDiff key={e.id} edit={e} />)}</div>
          </>}
        </section>
      </div>}
  </GlassOverlay>;
}
