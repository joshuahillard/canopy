import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Segmented } from '../ui';

interface Detail {
  key: string; open: number; blocked: number;
  work: Array<{ id: string; title: string; status: string; tracker: string | null; nextAction: string }>;
  tests: { suites: Array<{ name: string }>; receipts: Array<{ path: string; mtime: string }>; sheet: boolean };
  files: Array<{ path: string; size: number }>;
  links: Array<{ label: string; url: string }>;
}
type Tab = 'work' | 'tests' | 'files' | 'links';
const TABS: Array<{ value: Tab; label: string }> = [{ value: 'work', label: 'Work' }, { value: 'tests', label: 'Tests' }, { value: 'files', label: 'Files' }, { value: 'links', label: 'Links' }];
const isClosed = (status: string) => /done|closed|solved/i.test(status);
const isBlocked = (status: string) => /block|wait/i.test(status);
const Empty = ({ children }: { children: string }) => <p className="text-[length:var(--fs-meta)] text-text-2">{children}</p>;

/** Read-only account card: open work, tests, files and links from the account's task.md folder. */
export function AccountContext({ folder }: { folder: string }) {
  const [d, setD] = useState<Detail | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>('work');
  const [file, setFile] = useState<{ path: string; text: string; truncated: boolean } | null>(null);
  const q = encodeURIComponent(folder);
  useEffect(() => {
    let live = true;
    setD(undefined); setFile(null);
    fetch(`api/projects/foreman-account?folder=${q}`).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((x) => { if (live) setD(x); });
    return () => { live = false; };
  }, [q]);
  const openFile = (path: string) => void fetch(`api/projects/foreman-file?folder=${q}&path=${encodeURIComponent(path)}`)
    .then((r) => (r.ok ? r.json() : { path, text: 'Could not read this file.', truncated: false })).then(setFile);
  const work = d ? d.work.filter((w) => !isClosed(w.status)).sort((a, b) => Number(isBlocked(b.status)) - Number(isBlocked(a.status))) : [];
  if (d === undefined) return <div role="status" className="p-3 text-[length:var(--fs-meta)] text-text-2">Loading account</div>;
  if (!d) return <div className="p-3"><Empty>No account context for this folder.</Empty></div>;
  return (
    <div className="glass flex min-h-0 flex-col overflow-hidden rounded-[var(--radius-m)] border border-border" data-testid="account-context">
      <div className="border-b border-border p-2"><Segmented label="Account context" value={tab} options={TABS} onChange={(t) => { setTab(t); setFile(null); }} /></div>
      <div className="flex min-h-0 flex-col gap-2 overflow-y-auto p-3">
        {tab === 'work' && <>
          <div className="text-[length:var(--fs-body)] text-text"><b className="font-[var(--fw-semibold)] text-waiting">{d.open} open, {d.blocked} blocked</b></div>
          {work.length === 0 && <Empty>No open work items in task.md.</Empty>}
          {work.map((w) => (
            <div key={w.id} className="rounded-[var(--radius-s)] border border-border px-3 py-2">
              <div className="flex items-center gap-2 text-[length:var(--fs-title)] text-text">
                <span className="size-2 shrink-0 rounded-full" style={{ background: isBlocked(w.status) ? 'var(--stale)' : 'var(--waiting)' }} aria-hidden />
                <span className="min-w-0 flex-1 truncate" title={w.id}>{w.title}</span>
                <em className="text-[length:var(--fs-meta)] not-italic text-text-2">{w.status}</em>
              </div>
              {w.nextAction && <div className="mt-0.5 pl-4 text-[length:var(--fs-meta)] text-text-2">Next: {w.nextAction}</div>}
            </div>
          ))}
        </>}
        {tab === 'tests' && <>
          {d.tests.suites.length + d.tests.receipts.length === 0 && !d.tests.sheet && <Empty>No tests recorded for this account.</Empty>}
          {d.tests.suites.map((s) => <div key={s.name} className="st-row text-[length:var(--fs-body)] text-text">{s.name}</div>)}
          {d.tests.receipts.map((r) => <div key={r.path} className="st-row text-[length:var(--fs-body)] text-text"><span className="truncate">{r.path}</span><span className="text-[length:var(--fs-meta)] text-text-2">{r.mtime.slice(0, 10)}</span></div>)}
          {d.tests.sheet && <div className="st-row text-[length:var(--fs-body)] text-text">test-sheet.csv</div>}
        </>}
        {tab === 'files' && (file ? <>
          <button type="button" className="flex items-center gap-2 self-start text-[length:var(--fs-body)] text-text" onClick={() => setFile(null)}><ArrowLeft size={16} aria-hidden />Back to files</button>
          <div className="text-[length:var(--fs-meta)] text-text-2">{file.path}{file.truncated ? ' (first 200 KB)' : ''}</div>
          <pre className="overflow-auto whitespace-pre-wrap rounded-[var(--radius-s)] border border-border p-3 font-mono text-[length:var(--fs-meta)] text-text">{file.text}</pre>
        </> : <>
          {d.files.length === 0 && <Empty>No files.</Empty>}
          {d.files.map((f) => <button key={f.path} type="button" className="st-row text-left text-[length:var(--fs-body)] text-text" onClick={() => openFile(f.path)}><span className="truncate">{f.path}</span><span className="text-[length:var(--fs-meta)] text-text-2">{Math.max(1, Math.round(f.size / 1024))} KB</span></button>)}
        </>)}
        {tab === 'links' && <>
          {d.links.length === 0 && <Empty>No links in task.md.</Empty>}
          {d.links.map((l) => <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="st-row text-[length:var(--fs-body)] text-accent-text"><span className="truncate">{l.label}</span></a>)}
        </>}
      </div>
    </div>
  );
}
