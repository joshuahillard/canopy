import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ChevronRight, Network, Pencil, Send, Square, X } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import type { Session, State, Subagent } from './shared';
import { Button, IconButton } from './ui';
import { leafIn } from './ui/motion';
import { liveIdFromKey, updateSession, type LiveSessionInfo, type PermissionMode, type SessionTokens } from './api';
import { COMMAND_EVENT } from './useShortcuts';
import { useLiveSessions, useSession, type ChatItem, type PendingPermission, type SessionHandle } from './useSession';
import { SessionPickers } from './NewSession';
import { Markdown, markdownStyles } from './markdown';
import { costOf } from './prices';

const basename = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
const record = (input: unknown): Record<string, unknown> => input && typeof input === 'object' ? input as Record<string, unknown> : {};
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);
const reasonOf = (prompt: string) => /^\s*Reason:\s*(.+)/i.exec(prompt)?.[1]?.trim();
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

function duration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m`;
  return seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s`;
}

function summary(input: unknown): string {
  const value = record(input);
  const text = value.command ?? value.file_path ?? value.path ?? value.pattern ?? value.query ?? value.url ?? value.description;
  return typeof text === 'string' ? text : JSON.stringify(input) ?? '';
}

type Step = { name: string; input: string; output: string | null; isError?: boolean };
type Row =
  | { kind: 'message'; key: string; text: string; mine: boolean; streaming?: boolean }
  | { kind: 'tools'; key: string; steps: Step[] }
  | { kind: 'dispatch'; key: string; agentId?: string; agentType: string; reason: string }
  | { kind: 'error'; key: string; text: string };

function appendTool(rows: Row[], key: string, step: Step) {
  const last = rows.at(-1);
  if (step.name === 'Read' && last?.kind === 'tools' && last.steps[0].name === 'Read') last.steps.push(step);
  else rows.push({ kind: 'tools', key, steps: [step] });
}

function matchAgent(agents: Subagent[], prompt: string): Subagent | undefined {
  const found = agents.findIndex((a) => !!prompt && (a.prompt?.startsWith(prompt) || (reasonOf(prompt) && a.reason === reasonOf(prompt))));
  return found < 0 ? undefined : agents.splice(found, 1)[0];
}

function conversationRows(items: ChatItem[] | null, session: Session | null): Row[] {
  const rows: Row[] = [];
  const agents = Object.values(session?.subagents ?? {}).filter((a) => a.parent === session?.key).sort((a, b) => a.started.localeCompare(b.started));
  if (items) {
    for (const item of items) {
      if (item.kind === 'user' || item.kind === 'assistant') rows.push({ kind: 'message', key: item.key, text: item.text, mine: item.kind === 'user', streaming: item.kind === 'assistant' && item.streaming });
      else if (item.kind === 'tool') {
        if (item.name === 'Agent' || item.name === 'Task') {
          const input = record(item.input);
          const prompt = typeof input.prompt === 'string' ? input.prompt : '';
          const agent = matchAgent(agents, prompt);
          rows.push({ kind: 'dispatch', key: item.key, agentId: agent?.agent_id, agentType: agent?.agent_type || String(input.subagent_type ?? input.agent_type ?? 'agent'), reason: agent?.reason || reasonOf(prompt) || 'No Reason provided' });
        } else appendTool(rows, item.key, { name: item.name, input: summary(item.input), output: item.result?.content ?? null, isError: item.result?.isError });
      } else if (item.kind === 'error' || (item.kind === 'result' && item.isError)) rows.push({ kind: 'error', key: item.key, text: item.kind === 'error' ? item.message : item.text || 'The turn failed.' });
    }
    return rows;
  }
  const trail = session?.trail.filter((t) => !t.agent_id) ?? [];
  const results = new Map(trail.filter((t) => t.kind === 'tool_done' && t.tool_use_id).map((t) => [t.tool_use_id, t.text]));
  trail.forEach((item, index) => {
    const key = `${index}-${item.ts}`;
    if (item.kind === 'ask' || item.kind === 'say' || item.kind === 'message') rows.push({ kind: 'message', key, text: item.text, mine: item.kind === 'ask' });
    else if (item.kind === 'dispatch') {
      const agent = matchAgent(agents, item.text);
      rows.push({ kind: 'dispatch', key, agentId: agent?.agent_id, agentType: agent?.agent_type || 'agent', reason: agent?.reason || reasonOf(item.text) || 'No Reason provided' });
    } else if (item.kind === 'tool' && item.tool_name !== 'Agent' && item.tool_name !== 'Task') appendTool(rows, key, { name: item.tool_name || 'Tool', input: item.text, output: results.get(item.tool_use_id) ?? (session?.status === 'working' ? null : '') });
  });
  return rows;
}

function Settle({ children, className }: { children: ReactNode; className?: string }) {
  const reduced = useReducedMotion();
  return <motion.div variants={leafIn} initial={reduced ? false : 'hidden'} animate="shown" className={className}>{children}</motion.div>;
}

function ToolSteps({ steps }: { steps: Step[] }) {
  const first = steps[0];
  const allRead = first.name === 'Read';
  const count = new Set(steps.map((s) => s.input)).size;
  const label = allRead ? `Read ${count} ${count === 1 ? 'file' : 'files'}`
    : first.name === 'Bash' ? `Ran ${first.input}`
    : first.name === 'Edit' || first.name === 'Write' ? `${first.name === 'Edit' ? 'Edited' : 'Wrote'} ${basename(first.input)}`
    : first.name === 'Grep' || first.name === 'Glob' ? `Searched ${first.input}`
    : `${first.name}: ${first.input}`;
  const failed = steps.filter((s) => s.isError).length;
  return <Settle className="my-1">
    <details className="group border-b border-border text-[13px]">
      <summary className="flex min-h-9 cursor-pointer list-none items-center gap-3 rounded-[var(--radius-s)] py-2 text-text hover:bg-hover [&::-webkit-details-marker]:hidden" title={label}>
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {failed > 0 && <span className="shrink-0 text-stale">{failed} failed</span>}
        {steps.some((s) => s.output === null) && <span className="text-text-2">Working</span>}
        <ChevronRight size={14} aria-hidden className="shrink-0 text-text-2 group-open:rotate-90" />
      </summary>
      <div className="max-h-80 overflow-auto pb-3 text-text-2">
        {steps.map((step, i) => <div key={i} className="py-2">
          <p className="mb-1 break-words text-text">{step.input}</p>
          <pre className={`whitespace-pre-wrap break-words text-xs ${step.isError ? 'text-stale' : ''}`} style={{ fontFamily: 'ui-monospace, monospace' }}>{step.output === null ? 'Waiting for output.' : step.output || 'No output.'}</pre>
        </div>)}
      </div>
    </details>
  </Settle>;
}

function DispatchLine({ row }: { row: Extract<Row, { kind: 'dispatch' }> }) {
  const highlight = (agentId: string | null) => window.dispatchEvent(new CustomEvent('canopy:highlight', { detail: { agentId } }));
  return <Settle className="my-3">
    <button type="button" className="w-full truncate rounded-[var(--radius-s)] py-2 text-left text-[13px] text-text hover:bg-hover" title={`Sent ${row.agentType}: ${row.reason}`}
      onMouseEnter={() => highlight(row.agentId ?? null)} onMouseLeave={() => highlight(null)} onFocus={() => highlight(row.agentId ?? null)} onBlur={() => highlight(null)} onClick={() => highlight(row.agentId ?? null)}>
      Sent <span className="text-accent-text">{row.agentType}</span>: {row.reason}
    </button>
  </Settle>;
}

function PermissionCard({ pending, onAnswer }: { pending: PendingPermission; onAnswer: SessionHandle['answer'] }) {
  const [answering, setAnswering] = useState(false);
  const answer = async (allow: boolean) => {
    setAnswering(true);
    try { await onAnswer(allow); } finally { setAnswering(false); }
  };
  return <section aria-label="Permission request" className="mb-3 ml-auto max-w-sm rounded-[var(--radius-s)] border border-border bg-raised p-3 text-[13px]">
    <p className="break-words text-text">{pending.reason || `${pending.toolName} needs your permission.`}</p>
    <details className="mt-1 text-text-2"><summary className="cursor-pointer py-1">{pending.toolName} details</summary>
      <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(pending.input, null, 2)}</pre>
    </details>
    <div className="mt-2 flex justify-end gap-2">
      <Button variant="primary" disabled={answering} onClick={() => void answer(true)}>Allow</Button>
      <Button disabled={answering} onClick={() => void answer(false)}>Deny</Button>
    </div>
  </section>;
}

function Composer({ liveId, info, handle, active, refresh }: { liveId: string | null; info: LiveSessionInfo | null; handle: SessionHandle; active: boolean; refresh: () => void }) {
  const [text, setText] = useState('');
  const [model, setModel] = useState(info?.model ?? '');
  const [mode, setMode] = useState<PermissionMode | ''>(info?.mode ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { setModel(info?.model ?? ''); }, [info?.model]);
  useEffect(() => { setMode(info?.mode ?? ''); }, [info?.mode]);
  useLayoutEffect(() => {
    const el = textarea.current;
    if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 192)}px`; }
  }, [text]);
  const submit = () => {
    if (!liveId || !text.trim() || saving) return;
    handle.send(text);
    setText('');
  };
  const actions = useRef({ submit, handle });
  actions.current = { submit, handle };
  useEffect(() => {
    if (!active) return;
    const onCommand = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string; action?: string }>).detail;
      const name = (detail?.id ?? detail?.action ?? '').replace(/^session\./, '');
      if (name === 'send') actions.current.submit();
      if (name === 'stop' && actions.current.handle.busy) void actions.current.handle.stop();
      if (name === 'focusComposer') textarea.current?.focus();
    };
    window.addEventListener(COMMAND_EVENT, onCommand);
    return () => window.removeEventListener(COMMAND_EVENT, onCommand);
  }, [active]);
  const choose = async (patch: { model?: string; mode?: PermissionMode }) => {
    if (!liveId || saving) return;
    setSaving(true); setError(''); setSaved(false);
    try {
      await updateSession(liveId, patch);
      refresh();
      if (patch.model) setModel(patch.model);
      if (patch.mode) setMode(patch.mode);
      setSaved(true);
    } catch (e) { setError(`Could not save choice: ${errorText(e)}`); }
    finally { setSaving(false); }
  };
  return <div className="shrink-0 px-6 pb-4 pt-3">
    <div className="mx-auto max-w-[var(--measure)]">
      {handle.pending && <PermissionCard key={handle.pending.requestId} pending={handle.pending} onAnswer={handle.answer} />}
      {handle.queue.length > 0 && <div aria-label="Queued messages" className="mb-2 text-[13px] text-text-2">
        {handle.queue.map((q, i) => <div key={i} className="flex items-center gap-2 py-1"><span className="min-w-0 flex-1 truncate">Queued: {q}</span><IconButton icon={X} label={`Remove queued message ${i + 1}`} onClick={() => handle.unqueue(i)} /></div>)}
      </div>}
      <div className="rounded-[var(--radius-s)] border border-border bg-raised p-3">
        <textarea ref={textarea} rows={2} value={text} disabled={!liveId} onChange={(e) => setText(e.target.value)} aria-label="Message Canopy" placeholder={liveId ? 'Message Canopy' : 'This chat is view only'}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
          className="block min-h-12 w-full resize-none border-0 bg-transparent text-sm leading-6 text-text placeholder:text-text-2" />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <SessionPickers model={model} mode={mode} disabled={!liveId || saving || !info} onModel={(value) => void choose({ model: value })} onMode={(value) => void choose({ mode: value })} />
          <div className="ml-auto flex items-center gap-2">
            {handle.busy && <Button icon={Square} onClick={() => void handle.stop()}>Stop</Button>}
            <Button icon={Send} variant="primary" disabled={!liveId || !text.trim() || saving} onClick={submit}>Send</Button>
          </div>
        </div>
      </div>
      {!liveId && <p className="mt-2 text-xs text-text-2">This chat runs outside Canopy. Start a new chat to send messages here.</p>}
      {(saving || saved) && <p role="status" className="mt-2 text-xs text-text-2">{saving ? 'Saving choice…' : 'Applies to the next turn.'}</p>}
      {(error || handle.error) && <p role="alert" className="mt-2 text-[13px] text-stale">{error || handle.error}</p>}
    </div>
  </div>;
}

function Header({ title, host, elapsed, tokens, cost, estimated, liveId, onOpenTree, onUpdated }: {
  title: string; host: string; elapsed: number; tokens?: SessionTokens; cost: number | null; estimated?: boolean; liveId: string | null; onOpenTree?: () => void; onUpdated: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [savedTitle, setSavedTitle] = useState(title);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { setSavedTitle(title); }, [title]);
  const rename = async () => {
    if (!liveId || !draft.trim() || saving) return;
    setSaving(true); setError('');
    try { await updateSession(liveId, { title: draft.trim() }); setSavedTitle(draft.trim()); setEditing(false); onUpdated(); }
    catch (e) { setError(`Could not rename chat: ${errorText(e)}`); }
    finally { setSaving(false); }
  };
  return <header className="shrink-0 px-6 pb-3 pt-5">
    <div className="flex items-center gap-2">
      {editing ? <form className="flex min-w-0 flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); void rename(); }}>
        <input aria-label="Chat title" autoFocus value={draft} disabled={saving} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setEditing(false); } }} className="min-w-0 flex-1 rounded border border-border bg-raised px-2 py-1 text-base text-text" />
        <Button type="submit" disabled={saving || !draft.trim()}>Save</Button><Button disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
      </form> : <h1 className="min-w-0 flex-1 truncate text-lg font-semibold text-text">{savedTitle}</h1>}
      {liveId && !editing && <IconButton icon={Pencil} label="Rename chat" onClick={() => { setDraft(savedTitle); setEditing(true); }} />}
      {onOpenTree && <IconButton icon={Network} label="Open Canopy panel" onClick={onOpenTree} />}
    </div>
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-text-2" aria-label="Chat totals">
      <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: host === 'STREAM-PC' ? 'var(--stream)' : 'var(--main)' }} />{host}</span>
      <span>{duration(elapsed)}</span><span>{tokens ? `${compact.format(tokens.input + tokens.output)} tokens` : 'Tokens unavailable'}</span>
      <span title={cost === null ? undefined : estimated ? 'Estimated from token usage' : 'Reported cost'}>{cost === null ? 'Cost unavailable' : `${estimated ? '~' : ''}$${cost.toFixed(2)}`}</span>
    </div>
    {error && <p role="alert" className="mt-2 text-[13px] text-stale">{error}</p>}
  </header>;
}

function ChatPane({ session, info, liveId, live, onOpenTree, active, refresh }: {
  session: Session | null; info: LiveSessionInfo | null; liveId: string | null; live: boolean; onOpenTree?: () => void; active: boolean; refresh: () => void;
}) {
  const handle = useSession(liveId);
  const rows = useMemo(() => conversationRows(liveId ? handle.items : null, session), [liveId, handle.items, session]);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [away, setAway] = useState(false);
  const [now, setNow] = useState(Date.now);
  const busy = liveId ? handle.busy : live && session?.status === 'working';
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [busy]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [rows, handle.pending]);
  const jump = () => { pinned.current = true; scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: reduced ? 'auto' : 'smooth' }); };
  useEffect(() => {
    if (!active) return;
    const onCommand = (event: Event) => {
      const d = (event as CustomEvent<{ id?: string; action?: string }>).detail;
      if (['session.jumpLatest', 'jumpLatest', 'jumpToLatest'].includes(d?.id ?? d?.action ?? '')) jump();
    };
    window.addEventListener(COMMAND_EVENT, onCommand);
    return () => window.removeEventListener(COMMAND_EVENT, onCommand);
  }, [active, reduced]);

  const results = handle.items.filter((item): item is Extract<ChatItem, { kind: 'result' }> => item.kind === 'result');
  const measured = results.filter((r) => r.tokens);
  const fallback = session?.tokens;
  const tokens = measured.length ? measured.reduce((total, r) => ({ input: total.input + r.tokens!.input, output: total.output + r.tokens!.output, cacheRead: total.cacheRead + r.tokens!.cacheRead, cacheWrite: total.cacheWrite + r.tokens!.cacheWrite }), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }) : fallback;
  const costs = results.map((r) => typeof r.costUsd === 'number' && Number.isFinite(r.costUsd) ? r.costUsd : r.tokens && r.model ? costOf(r.model, r.tokens) : null);
  const cost = costs.length && costs.every((value) => value !== null) ? costs.reduce<number>((total, value) => total + value!, 0)
    : fallback && session?.model ? costOf(session.model, fallback) : null;
  const elapsedResults = results.filter((r) => typeof r.durationMs === 'number' && Number.isFinite(r.durationMs));
  const started = Date.parse(info?.created ?? session?.started ?? new Date(now).toISOString());
  const lastTurn = [...handle.items].reverse().find((item) => item.kind === 'user');
  const elapsed = elapsedResults.length ? elapsedResults.reduce((total, r) => total + r.durationMs!, 0) + (busy && lastTurn ? Math.max(0, now - Date.parse(lastTurn.ts)) : 0)
    : Math.max(0, (busy ? now : Date.parse(info?.updated ?? session?.last_seen ?? new Date(now).toISOString())) - started);
  const title = info?.title || session?.trail.find((t) => t.kind === 'ask' && !t.agent_id)?.text || session?.project || (info?.cwd ? basename(info.cwd) : 'Chat');
  return <section aria-label="Chat" className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-surface">
    <style>{markdownStyles}</style>
    <Header title={title} host={info?.host ?? session?.host ?? 'MAIN-PC'} elapsed={elapsed} tokens={tokens} cost={cost} estimated={!costs.length || results.some((r) => r.costUsd === undefined)} liveId={liveId} onOpenTree={onOpenTree} onUpdated={refresh} />
    <div className="sr-only" aria-live="polite" aria-relevant="additions" aria-label="Assistant messages">
      {rows.map((row) => row.kind === 'message' && !row.mine && !row.streaming ? <p key={row.key}>Assistant: {row.text}</p> : null)}
    </div>
    <div ref={scroller} onScroll={() => { const el = scroller.current!; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48; setAway(!pinned.current); }} role="log" aria-live="polite" aria-relevant="additions" aria-label="Conversation" className="min-h-0 flex-1 overflow-y-auto px-6 pb-5">
      <div className="mx-auto max-w-[var(--measure)]">
        {!rows.length && <p className="py-8 text-[13px] text-text-2">{handle.connected || !liveId ? 'No messages yet.' : 'Connecting to this chat…'}</p>}
        {rows.map((row) => {
          if (row.kind === 'tools') return <ToolSteps key={row.key} steps={row.steps} />;
          if (row.kind === 'dispatch') return <DispatchLine key={row.key} row={row} />;
          if (row.kind === 'error') return <p key={row.key} role="alert" className="my-3 text-[13px] text-stale">{row.text}</p>;
          return <Settle key={row.key} className={`my-5 flex ${row.mine ? 'justify-end' : 'justify-start'}`}>
            <div aria-live={row.mine ? undefined : 'off'} className={row.mine ? 'max-w-[85%] whitespace-pre-wrap break-words rounded-[var(--radius-s)] bg-raised px-3 py-2 text-sm text-text' : 'min-w-0 w-full text-sm text-text'}>
              <span className="sr-only">{row.mine ? 'You: ' : 'Assistant: '}</span>
              {row.mine ? row.text : <Markdown text={row.text} />}
            </div>
          </Settle>;
        })}
        {busy && <div role="status" className="py-3 text-xs text-text-2">{handle.pending ? 'Waiting on you' : 'Working…'}</div>}
      </div>
    </div>
    {away && <Button icon={ArrowDown} onClick={jump} className="absolute bottom-44 right-6">Jump to latest</Button>}
    <Composer liveId={liveId} info={info} handle={handle} active={active} refresh={refresh} />
  </section>;
}

export function Chat({ session, state, live, onOpenTree, sessionKey, active = true }: {
  session: Session | null; state: State; live: boolean; onOpenTree?: () => void; onSplit?: () => void; sessionKey?: string; active?: boolean;
}) {
  const { sessions, refresh } = useLiveSessions();
  const selected = session ? state.sessions[session.key] ?? session : null;
  const match = sessions.find((s) => s.claudeSessionId === selected?.session_id);
  const liveId = liveIdFromKey(sessionKey) ?? match?.id ?? null;
  const info = sessions.find((s) => s.id === liveId) ?? null;
  const current = selected ?? (info?.claudeSessionId ? Object.values(state.sessions).find((s) => s.session_id === info.claudeSessionId) ?? null : null);
  if (!liveId && !current) return <div className="flex h-full items-center justify-center text-sm text-text-2">Choose a chat from the sidebar.</div>;
  return <ChatPane key={liveId ?? current?.key} session={current} info={info} liveId={liveId} live={live} onOpenTree={onOpenTree} active={active} refresh={refresh} />;
}
