import { Shimmer } from './ui/Shimmer';
import { memo, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ArrowDown, FileDiff, Network, Pencil, Pin, Star, Users } from 'lucide-react';
import type { Session, State } from './shared';
import { Button, IconButton } from './ui';
import { useReducedMotionLive } from './ui/motion';
import { liveIdFromKey, liveKey, updateSession, type AttachmentMeta, type LiveSessionInfo, type LiveStatus } from './api';
import { UserAttachments } from './UserAttachments';
import { ENGINES, engineOf } from './models';
import { TEAM } from './team';
import { ChatVaultButtons } from './vault/ChatVaultButtons'; // board lane
import { ChatBoardButton } from './board/ChatBoardButton'; // board lane
import { COMMAND_EVENT } from './useShortcuts';
import { useFullTrails } from './canopy/useFullTrails';
import { useLiveSessions, useSession, useSessionHistory, useTitles, type ChatItem } from './useSession';
import { Markdown, markdownStyles } from './markdown';
import { openChatTitle } from './chatTitle';
import { ChatActions } from './chatActions';
import { ChatLinearButton } from './connectors/ChatLinearButton';
import { RecapCard } from './canopy/ChatRecap';
import { LeafDrift, usePageVisible } from './LeafDrift';
import { chatTotals } from './numbers';
import { useMessageJump } from './qol/useJump';
import { messageLink } from './qol/search';
import { setMark, useChatMarks } from './qol/chatMarks';
import { markSeen } from './qol/unread';
import { loadDraft, saveDraft } from './qol/drafts';
import { ExportMenu } from './qol/ExportMenu';
import { FilesPanel } from './qol/FilesPanel';
import { sessionHasFileEdits } from './qol/fileChanges';
import { FindBar } from './qol/FindBar';
import { stepTurn } from './qol/turns';
import type { ExportMeta, ExportRow } from './qol/exportChat';
import { localHost } from './machines';

import { conversationRows, placeRuns, stepLabel, type Row, type ToolRow } from './chatRows';
import { liftLiveRuns, type Block } from './liveRun';
import { workingWorkerIds } from './FlowPanel';
import { HandoffRow } from './HandoffRow';
import { Grow, PendingAsks, Settle, ToolRun, WorkingLeaves } from './ChatSteps';
import { useAccountOf } from './customers/accounts';
import { AccountStrip } from './customers/AccountStrip';
import { Composer, errorText } from './Composer';

export { stepLabel };


const MessageRow = memo(function MessageRow({ id, ts, text, mine, streaming, captureLimited, first, enter, retryText, onQuote, onSend, onOpenTree, link, attachments, sessionId }: {
  id: string; ts?: string; text: string; mine: boolean; streaming?: boolean; captureLimited?: boolean; first: boolean; enter: boolean; retryText?: string; link?: string;
  attachments?: AttachmentMeta[]; sessionId?: string | null;
  onQuote?: (text: string) => void; onSend?: (text: string) => void; onOpenTree?: () => void;
}) {
  return <Settle enter={enter} className={`group/reply relative ${mine && !first ? 'mt-10 mb-6' : mine ? 'my-6' : 'my-3'}`}>
    <div data-message-id={id} data-mine={mine || undefined} title={ts ? new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : undefined} aria-live={mine ? undefined : 'off'} className={mine ? `ml-auto w-fit max-w-[80%] text-left${text ? ' cg-glass whitespace-pre-wrap break-words rounded-[var(--radius-m)] border border-border px-[14px] py-[10px] text-[length:var(--text-bubble)] leading-[1.6] text-text' : ''}` : 'min-w-0 w-full text-text'}>
      <span className="sr-only">{mine ? 'You: ' : 'Assistant: '}</span>
      {mine ? (text ? text : null) : streaming ? <Grow><Markdown text={text} streaming /></Grow> : <Markdown text={text} />}
      {mine && sessionId && attachments?.length ? <div className={text ? 'mt-2' : undefined}><UserAttachments sessionId={sessionId} attachments={attachments} /></div> : null}
      {captureLimited && <p className="mt-2 text-[length:var(--fs-body)] text-text">Saved excerpt. Capture was limited to 2,000 characters.</p>}
    </div>
    {mine ? <ChatActions mine text={text} onRetry={onSend ? () => onSend(text) : undefined} />
      : !streaming && <ChatActions text={text} onQuote={onQuote} link={link}
        onRetry={onSend && retryText !== undefined ? () => onSend(retryText) : undefined} onOpenTree={onOpenTree} />}
  </Settle>;
}, (a, b) => a.id === b.id && a.text === b.text && a.mine === b.mine && a.streaming === b.streaming && a.captureLimited === b.captureLimited
  && a.first === b.first && a.retryText === b.retryText && a.onQuote === b.onQuote && a.link === b.link && a.ts === b.ts
  && a.onSend === b.onSend && a.onOpenTree === b.onOpenTree && a.sessionId === b.sessionId
  && JSON.stringify(a.attachments) === JSON.stringify(b.attachments));

type ExportRowOf = Exclude<Row, { kind: 'stopped' | 'handoff' }>;
const POD: Partial<Record<LiveStatus, string>> = { starting: 'Pod starting', ended: 'Pod ended', error: 'Pod failed' };
/** Team chats: agent, repo, pod state and start time under the title. */
const teamMeta = (info: LiveSessionInfo) => [
  ENGINES.find((e) => e.id === engineOf(info.model))?.label, (info.cwd.length > 60 ? `${info.cwd.slice(0, 57)}...` : info.cwd) || 'No repository', POD[info.status] ?? 'Pod running',
  `Started ${new Date(info.created).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`,
].filter(Boolean).join(' · ');

// Header buttons draw their own focus ring so it shows on the glass pill, the Files, Share and Canopy buttons included.
const HEADER_FOCUS = '.aw-chat-head .nk-btn:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: var(--focus-ring-offset); border-radius: var(--radius-s); } .aw-chat-head .nk-btn:focus-visible::before { outline: none; }';

function Header({ cwd, title, loading, liveId, chatKey, canopyOpen, onToggleCanopy, onUpdated, exportData, onFiles, extra, meta }: {
  extra?: ReactNode; meta?: string; cwd?: string | null;
  title: string; loading: boolean; liveId: string | null; chatKey?: string; canopyOpen?: boolean; onToggleCanopy?: () => void; onUpdated: () => void;
  exportData: () => { meta: ExportMeta; rows: ExportRow[] }; onFiles?: () => void;
}) {
  const account = useAccountOf()(cwd);
  const mark = useChatMarks()[chatKey ?? ''] ?? {};
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [savedTitle, setSavedTitle] = useState(title);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { setSavedTitle(title); }, [title]);
  const head = useRef<HTMLElement>(null);
  const wasEditing = useRef(false);
  // Closing the editor (Esc, Cancel or Save) returns focus to Rename instead of dropping it to the page.
  useEffect(() => {
    if (wasEditing.current && !editing) head.current?.querySelector<HTMLElement>('[aria-label="Rename chat"]')?.focus();
    wasEditing.current = editing;
  }, [editing]);
  const rename = async () => {
    if ((!liveId && !chatKey) || !draft.trim() || saving) return;
    setSaving(true); setError('');
    try {
      if (liveId) { await updateSession(liveId, { title: draft.trim() }); if (chatKey) setMark(chatKey, { title: undefined }); onUpdated(); } else setMark(chatKey!, { title: draft.trim() });
      setSavedTitle(draft.trim()); setEditing(false);
    }
    catch (e) { setError(`Could not rename chat: ${errorText(e)}`); }
    finally { setSaving(false); }
  };
  return <header ref={head} className="aw-chat-head @container relative z-20 shrink-0 px-6 pb-3 pt-5">
    <style>{HEADER_FOCUS}</style>
    <div className="flex flex-nowrap items-center gap-2 [&>*]:shrink-0">
      {editing ? <form className="!shrink flex min-w-0 flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); void rename(); }}>
        <input aria-label="Chat title" autoFocus value={draft} disabled={saving} onChange={(e) => setDraft(e.target.value)} maxLength={120} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setEditing(false); } }} className="min-w-0 flex-1 rounded border border-border bg-raised px-2 py-1 text-base text-text" />
        <Button type="submit" disabled={saving || !draft.trim()}>Save</Button><Button disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
      </form> : <h1 title={savedTitle} className="!shrink min-w-0 truncate text-[length:var(--fs-title)] font-semibold leading-6 text-text">{savedTitle}</h1>}
      {account && !editing && <span title={`Account ${account.key}`} className="inline-flex h-6 items-center gap-1 rounded-[var(--r-chip)] border border-border px-2 text-[length:var(--fs-meta)] text-text"><Users size={16} aria-hidden />{account.key}</span>}
      <div className="ml-auto flex items-center gap-1">
        {!TEAM && (liveId || chatKey) && !editing && <IconButton className="@max-[34rem]:!hidden" icon={Pencil} label="Rename chat" onClick={() => { setDraft(savedTitle); setEditing(true); }} />}
        {!TEAM && chatKey && !editing && <IconButton icon={Star} label={mark.starred ? 'Remove star' : 'Star chat'} active={!!mark.starred} className={`@max-[34rem]:!hidden${mark.starred ? ' aw-starred' : ''}`} onClick={() => setMark(chatKey, { starred: !mark.starred })} />}
        {!TEAM && chatKey && !editing && <IconButton className="@max-[34rem]:!hidden" icon={Pin} label={mark.pinned ? 'Unpin chat' : 'Pin chat to top'} active={!!mark.pinned} onClick={() => setMark(chatKey, { pinned: !mark.pinned })} />}
        {!editing && onFiles && <IconButton icon={FileDiff} label="Files changed" onClick={onFiles} />}
        {/* Kept mounted while loading or renaming so palette export commands always have a listener. */}
        <ExportMenu data={exportData} hidden={editing} waiting={loading} />
        {!editing && extra}
        {onToggleCanopy && <IconButton icon={Network} label="Canopy" className="aw-canopy-opener" aria-expanded={!!canopyOpen} aria-controls="aw-canopy-panel"
          title={canopyOpen ? 'Hide Canopy panel' : 'Show Canopy panel'} onClick={onToggleCanopy} />}
      </div>
    </div>
    {meta && <p title={meta} className="mt-0.5 truncate text-[length:var(--fs-meta)] text-text-2">{meta}</p>}
    {error && <p role="alert" className="mt-2 text-[length:var(--fs-body)] text-stale">{error}</p>}
  </header>;
}

/** While Find is open, page in earlier history of a live chat once, so every turn is searchable. A failed load waits for Load earlier or the next Find. */
function LoadAll({ load }: { load: () => Promise<void> }) {
  const once = useRef(load);
  useEffect(() => { void once.current(); }, []);
  return null;
}

/** Canopy saw this hook chat only after it began: no startup SessionStart among its saved events. */
export const earlierMissing = (events: { event: string; source?: string }[]) =>
  events.length > 0 && !events.some((e) => e.event === 'SessionStart' && (!e.source || e.source === 'startup'));

function ChatPane({ session, info, liveId, live, onOpenTree, canopyOpen, onToggleCanopy, active, refresh, mascot, sessionKey, state, lives }: {
  session: Session | null; info: LiveSessionInfo | null; liveId: string | null; live: boolean; onOpenTree?: () => void; canopyOpen?: boolean; onToggleCanopy?: () => void; active: boolean; refresh: () => void; mascot: boolean;
  sessionKey?: string; state: State; lives: LiveSessionInfo[];
}) {
  const titles = useTitles();
  const handle = useSession(liveId);
  const history = useSessionHistory(session, live);
  const loading = liveId ? handle.loading : history.loading;
  const withTrails = useFullTrails(session);
  const rows = useMemo(() => conversationRows(liveId ? handle.items : null, withTrails, history), [liveId, handle.items, withTrails, history]);
  const [visibleCount, setVisibleCount] = useState(60);
  const blocks = useMemo(() => {
    const result: Block[] = [];
    let retryText: string | undefined;
    for (const row of rows) {
      if (row.kind === 'tools' || row.kind === 'dispatch') {
        const last = result.at(-1);
        if (last?.kind === 'run') last.rows.push(row);
        else result.push({ kind: 'run', key: row.key, rows: [row] });
      } else {
        if (row.kind === 'message' && row.mine) retryText = row.text;
        result.push({ ...row, retryText });
      }
    }
    return result;
  }, [rows]);
  const busy = liveId ? handle.busy : live && session?.status === 'working';
  const working = useMemo(() => new Set(workingWorkerIds(withTrails)), [withTrails]);
  const { flow, live: liveRuns } = useMemo(() => { const lifted = liftLiveRuns(blocks, working, !!busy); return { ...lifted, flow: placeRuns(lifted.flow) }; }, [blocks, working, busy]);
  const toolRows = useMemo(() => rows.filter((row): row is ToolRow => row.kind === 'tools' || row.kind === 'dispatch'), [rows]);
  const turnStarts = flow.flatMap((row, index) => row.kind === 'continuation' || (row.kind === 'message' && row.mine) ? [index] : []);
  const firstVisible = turnStarts.length > visibleCount ? turnStarts[turnStarts.length - visibleCount] : 0;
  // Find searches again when more turns mount, not only when rows change (opening find renders every turn in a transition).
  const findVersion = useMemo(() => [rows, firstVisible], [rows, firstVisible]);
  const visibleBlocks = flow.slice(firstVisible);
  const enteringMessages = new Set(rows.filter(row => row.kind === 'message').slice(-6).map(row => row.key));
  const scroller = useRef<HTMLDivElement>(null);
  const prepend = useRef<{ height: number; top: number } | null>(null);
  const pinned = useRef(true);
  const jumping = useRef(false);
  const [away, setAway] = useState(false);
  const draftKey = liveId ? liveKey(liveId) : undefined;
  const [draft, setDraft] = useState(() => loadDraft(draftKey));
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  useEffect(() => { const t = setTimeout(() => saveDraft(draftKey, draft), 300); return () => clearTimeout(t); }, [draft, draftKey]);
  // Leaving the chat writes the newest text at once, so a send or a last keystroke is never lost to the delay.
  useEffect(() => () => saveDraft(draftKey, latestDraft.current), [draftKey]);
  const [filesOpen, setFilesOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const liveIdRef = useRef(liveId);
  liveIdRef.current = liveId;
  const hasEarlierRef = useRef(handle.hasEarlier);
  hasEarlierRef.current = handle.hasEarlier;
  const loadEarlierRef = useRef(handle.loadEarlier);
  loadEarlierRef.current = handle.loadEarlier;
  const textarea = useRef<HTMLTextAreaElement>(null);
  const quote = useCallback((text: string) => {
    const quoted = text.split('\n').map(line => `> ${line}`).join('\n');
    setDraft(previous => `${previous}${previous ? '\n\n' : ''}${quoted}\n\n`);
    textarea.current?.focus();
  }, []);
  const actions = useRef({ send: handle.send, onOpenTree });
  actions.current = { send: handle.send, onOpenTree };
  const send = useCallback((text: string) => actions.current.send(text), []);
  const openTree = useCallback(() => actions.current.onOpenTree?.(), []);
  const reduced = useReducedMotionLive();
  const [dispatchTarget, setDispatchTarget] = useState<string | null>(null);
  useEffect(() => {
    if (!active) return;
    const showAgent = (event: Event) => {
      const detail = (event as CustomEvent<{ agentId: string; sessionKey?: string }>).detail;
      if (!detail?.agentId || (detail.sessionKey && detail.sessionKey !== session?.key)) return;
      pinned.current = false;
      setVisibleCount(Number.MAX_SAFE_INTEGER);
      setDispatchTarget(detail.agentId);
    };
    window.addEventListener('canopy:show-agent', showAgent);
    return () => window.removeEventListener('canopy:show-agent', showAgent);
  }, [active, session?.key]);
  useLayoutEffect(() => {
    if (!dispatchTarget) return;
    const row = [...(scroller.current?.querySelectorAll<HTMLElement>('[data-dispatch-agent]') ?? [])]
      .find(element => element.dataset.dispatchAgent === dispatchTarget);
    if (!row) { if (!loading && !handle.loadingEarlier) setDispatchTarget(null); return; }
    setDispatchTarget(null);
    row.scrollIntoView({ block: 'center', behavior: reduced ? 'instant' : 'smooth' });
    row.focus({ preventScroll: true });
  }, [dispatchTarget, visibleCount, rows, reduced, loading, handle.loadingEarlier]);
  useMessageJump({ sessionKeys: [session?.key, liveId ? liveKey(liveId) : undefined], rows, loading: loading || handle.loadingEarlier, scroller, reduced, hasEarlier: !!liveId && handle.hasEarlier, loadEarlier: handle.loadEarlier, onReveal: () => { pinned.current = false; setVisibleCount(Number.MAX_SAFE_INTEGER); } });
  const visible = usePageVisible();
  const chatKey = session?.key ?? (liveId ? liveKey(liveId) : undefined);
  // Looking at a chat marks it read, again whenever it changes while open.
  // Store the chat's own last-activity time (server clock), not this browser's clock.
  useEffect(() => {
    if (!active || !visible || !chatKey) return;
    markSeen(chatKey, Math.max(Date.parse(session?.last_seen ?? '') || 0, Date.parse(info?.updated ?? '') || 0) || Date.now());
  }, [active, visible, chatKey, session?.last_seen, info?.updated]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && prepend.current) {
      el.scrollTop = prepend.current.top + el.scrollHeight - prepend.current.height;
      prepend.current = null;
    }
  }, [visibleCount, flow]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const follow = () => { if (pinned.current) el.scrollTop = el.scrollHeight; };
    follow();
    const observer = new ResizeObserver(follow);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, []);
  const jump = () => { pinned.current = true; jumping.current = true; scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: reduced ? 'auto' : 'smooth' }); };
  useEffect(() => {
    if (!active) return;
    const onCommand = (event: Event) => {
      const d = (event as CustomEvent<{ id?: string; action?: string }>).detail;
      if (['session.jumpLatest', 'jumpLatest', 'jumpToLatest'].includes(d?.id ?? d?.action ?? '')) jump();
      // Find needs every turn on the page, so it shows the whole conversation while open.
      if (d?.id === 'chat.files') setFilesOpen(true);
      // A custom event gets React's default priority, which renders after the next keydown; flushSync mounts the bar and
      // focuses it now so the first letter typed lands in the box. The full chat renders after, in a transition.
      if (d?.id === 'session.find') { pinned.current = false; flushSync(() => setFindOpen(true)); startTransition(() => setVisibleCount(Number.MAX_SAFE_INTEGER)); }
      if (d?.id === 'session.prevTurn' || d?.id === 'session.nextTurn') {
        pinned.current = false;
        const dir = d.id === 'session.nextTurn' ? 1 : -1;
        // Past the oldest turn on screen, show every turn (and page in older live history), then try again.
        if (!stepTurn(scroller.current, dir) && dir < 0) {
          setVisibleCount(Number.MAX_SAFE_INTEGER);
          if (liveIdRef.current && hasEarlierRef.current) void loadEarlierRef.current();
          requestAnimationFrame(() => requestAnimationFrame(() => stepTurn(scroller.current, dir)));
        }
      }
    };
    window.addEventListener(COMMAND_EVENT, onCommand);
    return () => window.removeEventListener(COMMAND_EVENT, onCommand);
  }, [active, reduced]);

  const results = handle.items.filter((item): item is Extract<ChatItem, { kind: 'result' }> => item.kind === 'result');
  const { tokens, cost, estimated } = chatTotals(session, results);
  const fileSessionId = session?.session_id ?? info?.claudeSessionId;
  const showFiles = Boolean(fileSessionId && session && sessionHasFileEdits(session));
  const titleKey = sessionKey ?? session?.key ?? '';
  const title = useMemo(() => openChatTitle(titleKey, state, lives, titles), [titleKey, state.sessions, lives, titles]);
  return <section aria-label="Chat" className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-surface">
    <div className="dg-field-pin !absolute inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
    <style>{markdownStyles}</style>
    <Header cwd={info?.cwd ?? session?.cwd} title={title} loading={loading} liveId={liveId} chatKey={chatKey} canopyOpen={canopyOpen} onToggleCanopy={onToggleCanopy} onUpdated={refresh}
      onFiles={!TEAM && showFiles ? () => setFilesOpen(true) : undefined}
      meta={TEAM && info ? teamMeta(info) : undefined}
      exportData={() => ({ rows: rows.filter((row): row is ExportRowOf => row.kind !== 'stopped' && row.kind !== 'handoff'), meta: { title, host: info?.host ?? session?.host ?? localHost(), cwd: info?.cwd ?? session?.cwd, branch: session?.git_branch, model: info?.model ?? session?.model,
        started: session?.started ?? info?.created, updated: session?.last_seen ?? info?.updated, tokens, cost, estimated, status: busy ? 'working' : session?.status ?? info?.status, partial: !!liveId && handle.hasEarlier } })}
      extra={!TEAM && <>{/* board lane */}<ChatVaultButtons session={session} sessionKey={chatKey ?? ''} title={title} messages={rows.filter((row): row is Extract<Row, { kind: 'message' }> => row.kind === 'message' && !row.streaming).map((row) => ({ mine: row.mine, text: row.text }))} /><ChatBoardButton sessionKey={chatKey ?? ''} title={title} /><ChatLinearButton sessionKey={chatKey ?? ''} liveId={liveId} branch={session?.git_branch ?? undefined} title={title} messages={rows.filter((row): row is Extract<Row, { kind: 'message' }> => row.kind === 'message' && !row.streaming).map((row) => ({ mine: row.mine, text: row.text }))} /></>} />
    <div className="sr-only" aria-live="polite" aria-relevant="additions" aria-label="Assistant messages">
      {rows.filter(row => row.kind === 'message' && !row.mine && !row.streaming).slice(-1).map(row => row.kind === 'message' ? <p key={row.key}>Assistant: {row.text}</p> : null)}
    </div>
    <div className="relative isolate min-h-0 flex-1">
      {findOpen && liveId && handle.hasEarlier && <LoadAll load={handle.loadEarlier} />}
      {findOpen && <FindBar scroller={scroller} version={findVersion} reduced={reduced} onClose={() => { setFindOpen(false); textarea.current?.focus(); }} />}
      <LeafDrift busy={!!busy} active={active} />
    <div ref={scroller} onScroll={() => { const el = scroller.current!; const near = el.scrollHeight - el.scrollTop - el.clientHeight < 48; if (near) jumping.current = false; pinned.current = near || jumping.current; setAway(!pinned.current); }} role="log" aria-busy={loading} aria-live="off" aria-relevant="additions" aria-label="Conversation" className="relative z-10 h-full overflow-y-auto scroll-pb-24 px-6 pb-24">
      <div className="mx-auto max-w-[var(--chat-col)] text-[length:var(--text-body)] leading-[var(--leading-body)] [font-optical-sizing:auto]">
        <AccountStrip cwd={info?.cwd ?? session?.cwd} />
        {history.error && !liveId && <p role="status" className="py-8 text-[length:var(--fs-body)] text-text-2">History could not load. Retrying…</p>}
        {loading && (<div role="status" className="flex flex-col gap-2.5 py-6"><span className="sr-only">Loading history…</span>
            <span aria-hidden className="aw-sk aw-boot-bubble" /><span aria-hidden className="aw-sk" style={{ width: '92%' }} /><span aria-hidden className="aw-sk" style={{ width: '84%' }} /><span aria-hidden className="aw-sk" style={{ width: '60%' }} /></div>)}
        {!loading && !rows.length && !(history.error && !liveId) && <p className="py-8 text-[length:var(--fs-body)] text-text">No messages yet.</p>}
        {!loading && (firstVisible > 0 || handle.hasEarlier) && <Button disabled={handle.loadingEarlier} className="my-4" onClick={() => {
          const el = scroller.current;
          if (el) prepend.current = { height: el.scrollHeight, top: el.scrollTop };
          pinned.current = false;
          setVisibleCount(count => count + 60);
          if (firstVisible === 0) void handle.loadEarlier();
        }}>{handle.loadingEarlier ? 'Loading earlier history…' : 'Load earlier'}</Button>}
        {!loading && firstVisible === 0 && !liveId && earlierMissing(history.events) && <p className="py-4 text-[length:var(--fs-meta)] text-text-3">Earlier history not saved</p>}
        {!loading && visibleBlocks.map((row, index) => {
          if (row.kind === 'run') return <ToolRun key={row.key} rows={row.rows} busy={!!busy && row.rows.some(r => r.kind === 'tools' && r.steps.some(step => step.output === null))} enter={index >= visibleBlocks.length - 6} />;
          if (row.kind === 'error') return <p key={row.key} role="alert" className="my-3 text-[length:var(--fs-body)] text-stale">{row.text}</p>;
          if (row.kind === 'handoff') return <HandoffRow key={row.key} row={row} />;
          if (row.kind === 'stopped') return <p key={row.key} className="my-3 text-[length:var(--fs-meta)] text-text-2">Stopped</p>;
          if (row.kind === 'continuation') return <p key={row.key} className="my-3 text-center text-[length:var(--fs-meta)] text-text-3">Continued automatically</p>;
          return <MessageRow key={row.key} id={row.key} ts={row.ts} text={row.text} mine={row.mine} streaming={row.streaming} captureLimited={row.captureLimited} first={row.key === rows[0]?.key}
            enter={enteringMessages.has(row.key)} retryText={row.retryText} link={chatKey && row.ts ? messageLink(chatKey, row.ts) : undefined} attachments={row.attachments} sessionId={liveId}
            onQuote={liveId ? quote : undefined} onSend={liveId ? send : undefined} onOpenTree={onOpenTree ? openTree : undefined} />;
        })}
        {!loading && liveRuns.map(run => <ToolRun key={run.key} rows={run.rows} live busy enter={false} />)}
        {!loading && !busy && session && <RecapCard session={session} onOpenPanel={onOpenTree} />}
        {busy && <div role="status" className="relative my-3 flex min-h-9 items-center gap-2 py-2 text-[length:var(--text-meta)] text-text-2">
          {handle.pending ? 'Waiting on you' : <><Shimmer>Working</Shimmer><WorkingLeaves /></>}
        </div>}
      </div>
    </div>
    {away && <div className="absolute bottom-3 right-6 z-20"><Button onClick={jump} icon={ArrowDown} className="glass">Latest</Button></div>}
    </div>
    <FilesPanel open={filesOpen} onClose={() => setFilesOpen(false)} host={session?.host ?? info?.host ?? localHost()} sessionId={fileSessionId} title={title} />
    <div className="relative flex max-h-[85%] shrink-0 flex-col">
      <div className="max-h-[40vh] overflow-auto px-6"><div className="mx-auto w-full max-w-[var(--chat-col)]"><PendingAsks rows={toolRows} onAnswer={handle.answer} /></div></div>
      <Composer liveId={liveId} cwd={info?.cwd ?? session?.cwd ?? undefined} host={session?.host ?? info?.host} info={info} handle={handle} active={active} refresh={refresh} text={draft} setText={setDraft} textarea={textarea} mascot={mascot} busy={!!busy} resume={session?.session_id ? { id: session.session_id, model: session.model ?? null } : undefined} />
    </div>
  </section>;
}

export function Chat({ session, state, live, onOpenTree, canopyOpen, onToggleCanopy, sessionKey, active = true, mascot = false }: {
  session: Session | null; state: State; live: boolean; onOpenTree?: () => void; canopyOpen?: boolean; onToggleCanopy?: () => void; onSplit?: () => void; sessionKey?: string; active?: boolean; mascot?: boolean;
}) {
  const { sessions, refresh } = useLiveSessions();
  const selected = session ? state.sessions[session.key] ?? session : null;
  const match = sessions.find((s) => s.claudeSessionId === selected?.session_id && s.host === selected?.host);
  const liveId = liveIdFromKey(sessionKey) ?? match?.id ?? null;
  const info = sessions.find((s) => s.id === liveId) ?? null;
  const current = selected ?? (info?.claudeSessionId ? Object.values(state.sessions).find((s) => s.session_id === info.claudeSessionId && s.host === info.host) ?? null : null);
  if (!liveId && !current) return <div className="flex h-full items-center justify-center text-sm text-text-2">Choose a chat from the sidebar.</div>;
  return <ChatPane key={liveId ?? current?.key} session={current} info={info} liveId={liveId} live={live} onOpenTree={onOpenTree} canopyOpen={canopyOpen} onToggleCanopy={onToggleCanopy} active={active} refresh={refresh} mascot={mascot}
    sessionKey={sessionKey} state={state} lives={sessions} />;
}
