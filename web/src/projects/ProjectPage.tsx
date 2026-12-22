import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Send } from 'lucide-react';
import { createSession, liveKey } from '../api';
import { Button, IconButton } from '../ui';
import { composing } from '../shortcuts';
import { readSettings } from '../Settings';
import { newChatChoices } from '../NewSession';
import { listAllRuns } from '../automations/api';
import { listBoards, getBoardFile, type BoardList } from '../board/api';
import { stripCardLinks } from '../board/cardText';
import { ago, statusColor, statusLabel } from '../sidebarRows';
import { ownChats, useProjectPageData } from './pageData';
import { ProjectAutomations } from './ProjectAutomations';
import { isTopicKey } from './projects';

type Tab = 'overview' | 'board' | 'files';
const ALL_TABS: { id: Tab; label: string }[] = [{ id: 'overview', label: 'Overview' }, { id: 'board', label: 'Board' }, { id: 'files', label: 'Files' }];
const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, '');
const baseOf = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? p;

/** Session ids of every automation run, refreshed with the automation list. */
function useRunIds() {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const load = () => void listAllRuns(500).then((r) => r.data && setIds(new Set(r.data.runs.flatMap((x) => (x.sessionId ? [x.sessionId] : [])))));
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);
  return ids;
}

/** One sidebar project's page. Mounted with key=folder, so the draft, tab and scroll of a previous project never carry over. */
export function ProjectPage({ folder, onOpenChat }: { folder: string; onOpenChat: (key: string, justCreated?: boolean) => void }) {
  const data = useProjectPageData(folder);
  // A topic project has no folder: no files tab, no folder in the header, and chats start from the main composer.
  const topic = isTopicKey(folder);
  const TABS = topic ? ALL_TABS.slice(0, 2) : ALL_TABS;
  const runIds = useRunIds();
  const [tab, setTab] = useState<Tab>('overview');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const tabs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  if (!data) return <div className="aw-boot-home" role="status"><p className="text-[length:var(--fs-title)] text-text">Loading project</p></div>;
  const chats = ownChats(data.rows, runIds);

  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true); setError('');
    try {
      const c = newChatChoices((k) => localStorage.getItem(k) ?? '', readSettings().sessions);
      const { id } = await createSession({ cwd: folder, model: c.model, mode: c.mode, prompt: text.trim() });
      onOpenChat(liveKey(id), true);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not start the chat'); }
    setSending(false);
  };
  const onKey = (e: KeyboardEvent) => {
    const at = TABS.findIndex((t) => t.id === tab);
    const to = e.key === 'ArrowRight' ? (at + 1) % TABS.length : e.key === 'ArrowLeft' ? (at + TABS.length - 1) % TABS.length : -1;
    if (to < 0) return;
    e.preventDefault(); setTab(TABS[to].id); tabs.current[TABS[to].id]?.focus();
  };
  return (
    <div className="cn-view relative flex min-h-0 min-w-0 flex-1 text-text" data-testid="project-page">
      <div className="dg-field-pin !absolute inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
      <div className="cn-main">
        <div className="cn-bar"><h1 className="cn-title">{data.name}</h1>{!topic && <span className="cn-meta truncate" title={folder}>{folder}</span>}</div>
        <div className="cn-scroll">
          <ul className="cn-msgs" aria-label={`${data.name} chats`}>
            {chats.length === 0 && <li className="cn-meta">{topic ? 'No chats about this topic yet.' : 'No chats in this project yet. Type below to start one.'}</li>}
            {chats.map((r) => (
              <li key={r.key}><button type="button" className="cn-item" onClick={() => onOpenChat(r.key)}>
                <span className="cn-item-top"><span className="truncate cn-text">{r.title}</span><span className="cn-meta">{ago(r.last, Date.now())}</span></span>
                <span className="cn-meta"><span className="cn-dot" style={{ background: statusColor(r.status) }} aria-hidden /> {statusLabel(r.status)}</span>
              </button></li>
            ))}
          </ul>
        </div>
        {error && <p role="alert" className="cn-error">{error}</p>}
        {!topic && <form className="cg-glass cn-composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <textarea rows={1} value={text} placeholder={`New chat in ${data.name}`} aria-label={`New chat in ${data.name}`} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !composing(e.nativeEvent)) { e.preventDefault(); void send(); } }} />
          <IconButton type="submit" icon={Send} label="Start chat" disabled={sending || !text.trim()} />
        </form>}
      </div>
      <aside className="cn-aside" style={{ width: 360 }} aria-label={`${data.name} details`}>
        <div className="cn-panel">
          <div className="cn-tabs" role="tablist" aria-label="Project details" onKeyDown={onKey}>
            {TABS.map((t) => <button key={t.id} ref={(el) => { tabs.current[t.id] = el; }} type="button" role="tab" aria-selected={tab === t.id} tabIndex={tab === t.id ? 0 : -1} className="st-tab" onClick={() => setTab(t.id)}>{t.label}</button>)}
          </div>
          <div className="cn-panel-body" role="tabpanel" aria-label={TABS.find((t) => t.id === tab)!.label}>
            {tab === 'overview' && <section className="cn-block"><h3 className="cn-label">Automations</h3><ProjectAutomations automations={data.automations} folder={folder} onOpenChat={onOpenChat} /></section>}
            {tab === 'board' && <ProjectBoard name={data.name} folder={folder} />}
            {tab === 'files' && <ProjectFiles folder={folder} nested={data.nested} />}
          </div>
        </div>
      </aside>
    </div>
  );
}

/** The project's own auto board: the one board under Auto whose name is the project's name or folder name. */
function ProjectBoard({ name, folder }: { name: string; folder: string }) {
  const [lists, setLists] = useState<BoardList[] | null>(null);
  useEffect(() => {
    let live = true;
    const want = new Set([norm(name), norm(baseOf(folder))]);
    void listBoards().then(async (all) => {
      const hit = all.find((b) => /(^|\/)Auto\//.test(b.path) && want.has(norm(baseOf(b.path).replace(/\.md$/i, ''))));
      const file = hit ? await getBoardFile(hit.path) : null;
      if (live) setLists(file ? file.board.lists.filter((l) => !l.complete) : []);
    }).catch(() => live && setLists([]));
    return () => { live = false; };
  }, [name, folder]);
  if (!lists) return <p className="cn-meta">Loading board</p>;
  if (!lists.some((l) => l.cards.length)) return <p className="cn-meta">No board cards for this project.</p>;
  return <>{lists.filter((l) => l.cards.length).map((l) => (
    <section key={l.id} className="cn-block"><h3 className="cn-label">{l.title} {l.cards.length}</h3>
      {l.cards.map((c) => <div key={c.id} className="cn-item"><span className="cn-text">{stripCardLinks(c.text)}</span></div>)}
    </section>
  ))}</>;
}

/** Files under the project folder only, minus those inside a nested project, which has its own page. */
function ProjectFiles({ folder, nested }: { folder: string; nested: string[] }) {
  const [q, setQ] = useState('');
  const [files, setFiles] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    void fetch(`api/files?cwd=${encodeURIComponent(folder)}&q=${encodeURIComponent(q)}`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((j) => live && setFiles(j.files ?? [])).catch(() => { if (live) { setFiles(null); setFailed(true); } });
    return () => { live = false; };
  }, [folder, q, attempt]);
  return (
    <>
      <input className="st-input" value={q} aria-label="Filter files" placeholder="Filter files" onChange={(e) => setQ(e.target.value)} />
      {failed && <p role="alert" className="cn-meta">Could not load files. <Button onClick={() => setAttempt(attempt + 1)}>Retry</Button></p>}
      {files?.length === 0 && <p className="cn-meta">No files match.</p>}
      {files?.filter((f) => !nested.some((n) => f.startsWith(`${n}/`))).map((f) => <div key={f} className="cn-item"><span className="cn-text truncate" title={f}>{f}</span></div>)}
    </>
  );
}
