import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown, ChevronRight, Columns2, FileText, Globe, ListTodo, Network, Pencil, Search, Send, Square, Terminal, Users, Wrench, X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Session, State, Subagent, Trail } from './shared';
import { MachineBadge, StatusBadge } from './StatusBadge';
import { Button, IconButton } from './ui';
import {
  PERMISSION_MODES, listModels, liveIdFromKey, updateSession,
  type LiveSessionInfo, type PermissionMode,
} from './api';
import { COMMAND_EVENT } from './useShortcuts';
import { useLiveSessions, useSession, type ChatItem, type PendingPermission, type SessionHandle } from './useSession';

const TOOL_ICONS: Record<string, LucideIcon> = {
  Bash: Terminal, Read: FileText, Edit: Pencil, Write: Pencil, Grep: Search, Glob: Search, Agent: Users,
  WebFetch: Globe, WebSearch: Globe, TodoWrite: ListTodo,
};

type Item =
  | { type: 'ask' | 'say'; key: string; trail: Trail }
  | { type: 'tool'; key: string; trail: Trail; result: Trail | null }
  | { type: 'dispatch'; key: string; trail: Trail; sub: Subagent | null }
  | { type: 'divider'; key: string; iteration: number };

function fmtDuration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

function fmtTime(ts: string) {
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function buildItems(session: Session): Item[] {
  const main = session.trail.filter((t) => !t.agent_id);
  const dones = new Map<string, Trail>();
  for (const t of main) if (t.kind === 'tool_done' && t.tool_use_id) dones.set(t.tool_use_id, t);

  const unmatched = Object.values(session.subagents).sort((a, b) => a.started.localeCompare(b.started));
  const take = (d: Trail): Subagent | null => {
    const head = d.text.slice(0, 80);
    let i = head ? unmatched.findIndex((s) => s.prompt?.startsWith(head)) : -1;
    if (i < 0) i = unmatched.findIndex((s) => s.started >= d.ts);
    return i < 0 ? null : unmatched.splice(i, 1)[0];
  };

  const items: Item[] = [];
  main.forEach((t, n) => {
    if (t.kind === 'start' || t.kind === 'end' || t.kind === 'tool_done') return;
    if (t.kind === 'tool' && t.tool_name === 'Agent') return;
    const key = `${n}-${t.ts}`;
    if (t.kind === 'ask') {
      if (t.iteration > 1 && t.text !== 'Continuing') items.push({ type: 'divider', key: `d${n}`, iteration: t.iteration });
      items.push({ type: 'ask', key, trail: t });
    } else if (t.kind === 'say' || t.kind === 'message') items.push({ type: 'say', key, trail: t });
    else if (t.kind === 'dispatch') items.push({ type: 'dispatch', key, trail: t, sub: take(t) });
    else if (t.kind === 'tool') {
      items.push({ type: 'tool', key, trail: t, result: (t.tool_use_id && dones.get(t.tool_use_id)) || null });
    }
  });
  return items;
}

const scrollBehavior = (): ScrollBehavior =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

type ChatCommand = 'send' | 'stop' | 'focusComposer' | 'jumpLatest';
const ACTIONS: Record<string, ChatCommand> = {
  'session.send': 'send', send: 'send',
  'session.stop': 'stop', stop: 'stop',
  'session.focusComposer': 'focusComposer', focusComposer: 'focusComposer',
  'session.jumpLatest': 'jumpLatest', jumpLatest: 'jumpLatest', jumpToLatest: 'jumpLatest',
};

function useChatCommands(active: boolean, handlers: Partial<Record<ChatCommand, () => void>>) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    if (!active) return;
    const onCommand = (e: Event) => {
      const d = (e as CustomEvent<{ id?: string; action?: string }>).detail;
      const cmd = ACTIONS[d?.id ?? d?.action ?? ''];
      if (cmd) ref.current[cmd]?.();
    };
    window.addEventListener(COMMAND_EVENT, onCommand);
    return () => window.removeEventListener(COMMAND_EVENT, onCommand);
  }, [active]);
}

function Announcer({ text }: { text: string }) {
  return <div role="status" aria-live="polite" className="sr-only">{text}</div>;
}

function Caret() {
  return (
    <>
      <style>{'@media (prefers-reduced-motion: no-preference){.aw-caret{animation:aw-blink 1s steps(2,start) infinite}}@keyframes aw-blink{to{visibility:hidden}}'}</style>
      <span aria-hidden className="aw-caret ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] bg-text-2" />
    </>
  );
}

function ToolLine({ name, summary, output, isError }: {
  name: string; summary: string; output: string | null; isError?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const Icon = TOOL_ICONS[name] ?? Wrench;
  const isCmd = name === 'Bash';
  const done = output !== null;
  return (
    <div>
      <button
        type="button"
        onClick={() => done && setOpen(!open)}
        aria-expanded={open}
        className={`flex h-7 w-full items-center gap-2 rounded-lg bg-transparent px-2 text-left text-[13px] text-text-2 hover:bg-hover ${done ? 'cursor-pointer' : 'cursor-default'}`}
      >
        <ChevronRight
          size={16}
          className={`shrink-0 text-text-3 ${done ? '' : 'opacity-30'} ${open ? 'rotate-90' : ''}`}
        />
        <Icon size={16} className="shrink-0 text-text-3" />
        <span className="shrink-0 text-text">{name}</span>
        <span className={`min-w-0 truncate text-text-3 ${isCmd ? 'font-mono text-xs' : ''}`}>{summary}</span>
        {!done && <span className="ml-auto shrink-0 text-xs text-text-3">running</span>}
      </button>
      {open && done && (
        <div
          className={`mb-1 ml-5 whitespace-pre-wrap break-words border-l border-border pl-3 font-mono text-xs leading-relaxed ${isError ? 'text-[var(--danger,#e5484d)]' : 'text-text-2'}`}
        >
          {output || 'No output.'}
        </div>
      )}
    </div>
  );
}

function ToolRow({ trail, result }: { trail: Trail; result: Trail | null }) {
  return <ToolLine name={trail.tool_name ?? 'Tool'} summary={trail.text} output={result ? result.text : null} />;
}

function MiniTrail({ sub }: { sub: Subagent }) {
  const dones = new Map<string, Trail>();
  for (const t of sub.trail) if (t.kind === 'tool_done' && t.tool_use_id) dones.set(t.tool_use_id, t);
  const rows = sub.trail.filter((t) => t.kind === 'tool' || t.kind === 'say' || t.kind === 'message' || t.kind === 'end');
  if (!rows.length) return <div className="text-[13px] text-text-3">No activity yet.</div>;
  return (
    <div>
      {rows.map((t, i) =>
        t.kind === 'tool' ? (
          <ToolRow key={i} trail={t} result={(t.tool_use_id && dones.get(t.tool_use_id)) || null} />
        ) : (
          <p key={i} className="mx-2 my-1.5 whitespace-pre-wrap text-[13px] text-text-2">
            {t.text}
          </p>
        ),
      )}
    </div>
  );
}

function DispatchCard({ trail, sub }: { trail: Trail; sub: Subagent | null }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const title = sub?.reason ?? sub?.description ?? null;
  const expanded = open ?? sub?.status === 'working';
  const calls = sub ? sub.trail.filter((t) => t.kind === 'tool').length : 0;
  return (
    <div className="my-3 border-t border-border pt-3">
      <div className="flex h-6 items-center gap-2">
        <Users size={16} className="shrink-0 text-text-3" />
        <span className="min-w-0 flex-1 truncate text-sm text-text">
          {title ?? 'Dispatch without a Reason line'}
        </span>
        {sub?.agent_type && <span className="text-xs text-text-3">{sub.agent_type}</span>}
        {sub ? <StatusBadge status={sub.status} /> : <span className="text-xs text-text-3">Starting</span>}
      </div>
      {!sub?.reason && trail.text && (
        <p className="mt-2 text-[13px] text-text-2">
          {trail.text.length > 160 ? `${trail.text.slice(0, 160)}...` : trail.text}
        </p>
      )}
      {sub && (
        <div className="mt-1">
          <button
            type="button"
            onClick={() => setOpen(!expanded)}
            aria-expanded={expanded}
            className="flex h-7 items-center gap-2 rounded-lg bg-transparent px-2 text-[13px] text-text-3 hover:bg-hover"
          >
            <ChevronRight size={16} className={`shrink-0 ${expanded ? 'rotate-90' : ''}`} />
            {calls} tool {calls === 1 ? 'call' : 'calls'}
          </button>
          {expanded && (
            <div className="ml-2 mt-1 border-l border-border pl-3">
              <MiniTrail sub={sub} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Divider({ iteration }: { iteration: number }) {
  return (
    <div className="my-6 flex items-center gap-3 text-xs text-text-3">
      <span className="h-px flex-1 bg-border" />
      <span>Iteration {iteration}</span>
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

function Message({ mine, ts, text, caret }: { mine: boolean; ts: string; text: string; caret?: boolean }) {
  return (
    <div aria-hidden={caret || undefined} className={`my-4 flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
      <div className="mb-1 text-xs text-text-3">
        {mine ? 'You' : 'Agent'} &middot; {fmtTime(ts)}
      </div>
      <div
        className={`whitespace-pre-wrap break-words text-[14px] leading-[1.55] text-text ${mine ? 'max-w-[80%] rounded-lg px-3 py-2' : ''}`}
        style={mine ? { background: 'var(--nook-raised)' } : undefined}
      >
        {text}
        {caret && <Caret />}
      </div>
    </div>
  );
}

function Composer({ active }: { active: boolean }) {
  const [text, setText] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 8 * 22 + 16)}px`;
  }, [text]);
  useChatCommands(active, { focusComposer: () => ref.current?.focus() });
  return (
    <div className="border-t border-border px-5 py-3">
      <div className="mx-auto max-w-[700px]">
        <div className="flex items-end gap-2">
          <textarea
            ref={ref}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) e.preventDefault();
            }}
            placeholder="Message this session"
            aria-label="Message this session"
            className="min-h-8 flex-1 resize-none rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm leading-[22px] text-text"
          />
          <Button icon={Send} disabled>Send</Button>
        </div>
        <div className="mt-2 text-xs text-text-3">This session runs outside Agent Watch. Start one with New session to chat.</div>
      </div>
    </div>
  );
}

function ReadChat({ session, state, live, onOpenTree, onSplit, active }: {
  session: Session | null; state: State; live: boolean; onOpenTree?: () => void; onSplit?: () => void; active: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [away, setAway] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [announce, setAnnounce] = useState('');
  const wasWorking = useRef(false);

  // Re-read the session from state so replay and live updates both reach this view.
  const current = session ? state.sessions[session.key] ?? session : null;
  const items = useMemo(() => (current ? buildItems(current) : []), [current]);

  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live]);

  const working = live && current?.status === 'working';
  useEffect(() => {
    if (wasWorking.current && !working) {
      const say = [...items].reverse().find((it) => it.type === 'say');
      if (say && say.type === 'say') setAnnounce(say.trail.text.slice(0, 300));
    }
    wasWorking.current = working;
  }, [working, items]);

  const trailLen = current?.trail.length ?? 0;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [trailLen, current?.key]);

  useEffect(() => {
    pinned.current = true;
    setAway(false);
  }, [current?.key]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    pinned.current = atBottom;
    setAway(!atBottom);
  };

  const jump = () => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: scrollBehavior() });
  };
  useChatCommands(active, { jumpLatest: jump });

  if (!current) {
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center gap-1 text-center">
        <div className="text-[15px] text-text">No session open</div>
        <div className="text-[13px] text-text-3">Pick a session from the sidebar.</div>
      </div>
    );
  }

  const finished = current.status === 'ended' || current.status === 'stale';
  const endMs = live && !finished ? now : new Date(current.last_seen).getTime();
  const elapsed = fmtDuration(endMs - new Date(current.started).getTime());

  const streaming = live && current.status === 'working';
  let lastAsk = -1;
  let lastSay = -1;
  items.forEach((it, i) => {
    if (it.type === 'ask') lastAsk = i;
    else if (it.type === 'say') lastSay = i;
  });
  const sayFollows = lastSay > lastAsk;

  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden">
      <header className="flex h-10 shrink-0 items-center gap-3 border-b border-border px-4">
        <span className="min-w-0 truncate text-sm text-text">{current.project ?? 'Unknown project'}</span>
        <MachineBadge host={current.host} />
        {current.model && <span className="truncate text-xs text-text-3">{current.model}</span>}
        <StatusBadge status={current.status} />
        <span className="text-xs text-text-3">{elapsed}</span>
        <span className="ml-auto flex items-center gap-1">
          {onOpenTree && <IconButton icon={Network} label="Open tree" onClick={onOpenTree} />}
          {onSplit && <IconButton icon={Columns2} label="Split" onClick={onSplit} />}
        </span>
      </header>

      <div ref={scroller} onScroll={onScroll} role="log" aria-live="polite" aria-relevant="additions" aria-label="Conversation" className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="mx-auto max-w-[700px]">
          {items.length === 0 && (
            <div className="p-6 text-center text-[13px] text-text-3">Nothing recorded for this session yet.</div>
          )}
          {items.map((it, i) => {
            switch (it.type) {
              case 'divider':
                return <Divider key={it.key} iteration={it.iteration} />;
              case 'ask':
                return it.trail.text === 'Continuing' ? (
                  <div key={it.key} className="my-3 text-center text-xs text-text-3 opacity-70">Continuing</div>
                ) : (
                  <Message key={it.key} mine ts={it.trail.ts} text={it.trail.text} />
                );
              case 'say':
                return <Message key={it.key} mine={false} ts={it.trail.ts} text={it.trail.text} caret={streaming && i === lastSay} />;
              case 'tool':
                return <ToolRow key={it.key} trail={it.trail} result={it.result} />;
              case 'dispatch':
                return <DispatchCard key={it.key} trail={it.trail} sub={it.sub} />;
            }
          })}
          {streaming && !sayFollows && (
            <div className="my-3 text-[13px] text-text-3">
              Working<Caret />
            </div>
          )}
        </div>
      </div>

      <Announcer text={announce} />

      {away && (
        <Button icon={ArrowDown} onClick={jump} className="glass absolute bottom-28 right-6">
          Jump to latest
        </Button>
      )}

      <Composer active={active} />
    </div>
  );
}

function inputSummary(name: string, input: unknown): string {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const pick = (k: string) => (typeof o[k] === 'string' ? (o[k] as string) : null);
  const keyed =
    name === 'Bash' ? pick('command')
    : name === 'Read' || name === 'Edit' || name === 'Write' ? pick('file_path')
    : name === 'Grep' || name === 'Glob' ? pick('pattern')
    : name === 'WebFetch' ? pick('url')
    : name === 'WebSearch' ? pick('query')
    : pick('description');
  if (keyed) return keyed;
  const json = JSON.stringify(input) ?? '';
  return json.length > 80 ? `${json.slice(0, 80)}...` : json;
}

function basename(path: string) {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

function LiveTool({ item }: { item: Extract<ChatItem, { kind: 'tool' }> }) {
  const o = (item.input && typeof item.input === 'object' ? item.input : {}) as Record<string, unknown>;
  if (item.name === 'Agent' || item.name === 'Task') {
    const prompt = typeof o.prompt === 'string' ? o.prompt.split('\n')[0] : '';
    const label = typeof o.description === 'string' && o.description ? o.description : prompt || 'Subagent';
    return (
      <div className="my-3 flex h-6 items-center gap-2 border-t border-border pt-3">
        <Users size={16} className="shrink-0 text-text-3" />
        <span className="min-w-0 flex-1 truncate text-sm text-text">{label}</span>
        <span className="text-xs text-text-3">{item.result ? (item.result.isError ? 'Failed' : 'Done') : 'Running'}</span>
      </div>
    );
  }
  return (
    <ToolLine
      name={item.name}
      summary={inputSummary(item.name, item.input)}
      output={item.result ? item.result.content : null}
      isError={item.result?.isError}
    />
  );
}

function ResultLine({ item }: { item: Extract<ChatItem, { kind: 'result' }> }) {
  const parts: string[] = [];
  if (item.isError) parts.push(item.text || 'Stopped');
  else parts.push(item.durationMs != null ? `Done in ${fmtDuration(item.durationMs)}` : 'Done');
  if (item.costUsd != null) parts.push(`$${item.costUsd.toFixed(2)}`);
  return <div className="my-3 text-center text-xs text-text-3">{parts.join(', ')}</div>;
}

function PermissionCard({ pending, onAnswer }: {
  pending: PendingPermission; onAnswer: (allow: boolean, message?: string) => void;
}) {
  const [reason, setReason] = useState('');
  const [showJson, setShowJson] = useState(false);
  return (
    <div
      role="group"
      aria-label="Permission request"
      className="mb-3 rounded-lg border border-border p-3"
      style={{ background: 'var(--nook-raised)' }}
    >
      <div className="mb-1 text-xs text-text-3">Waiting on you</div>
      <div className="flex min-w-0 items-baseline gap-2 text-[13px]">
        <span className="shrink-0 text-text">{pending.toolName}</span>
        <span className="min-w-0 truncate font-mono text-xs text-text-2">{inputSummary(pending.toolName, pending.input)}</span>
      </div>
      {pending.reason && <div className="mt-1 text-xs text-text-3">{pending.reason}</div>}
      <button
        type="button"
        onClick={() => setShowJson(!showJson)}
        aria-expanded={showJson}
        className="mt-1 flex h-7 items-center gap-1 rounded-lg bg-transparent px-1 text-xs text-text-3 hover:bg-hover"
      >
        <ChevronRight size={16} className={showJson ? 'rotate-90' : ''} />
        Input
      </button>
      {showJson && (
        <pre className="mb-2 max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-text-2">
          {JSON.stringify(pending.input, null, 2)}
        </pre>
      )}
      <div className="mt-2 flex items-center gap-2">
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Reason (optional)"
          aria-label="Reason for denying"
          className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-3 text-sm text-text"
        />
        <Button variant="primary" aria-label={`Allow ${pending.toolName}`} onClick={() => onAnswer(true)}>Allow</Button>
        <Button aria-label={`Deny ${pending.toolName}`} onClick={() => onAnswer(false, reason.trim() || undefined)}>Deny</Button>
      </div>
    </div>
  );
}

const MODE_LABELS: Record<PermissionMode, string> = {
  default: 'Ask', acceptEdits: 'Accept edits', plan: 'Plan', bypassPermissions: 'Bypass',
};

const SELECT_CLASS = 'h-7 rounded-lg border border-border bg-surface-2 px-2 text-xs text-text-2';

function LiveComposer({ liveId, info, handle, active }: {
  liveId: string; info: LiveSessionInfo | null; handle: SessionHandle; active: boolean;
}) {
  const [text, setText] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState('');
  const [mode, setMode] = useState<PermissionMode | ''>('');
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let cancelled = false;
    listModels().then((m) => { if (!cancelled) setModels(m); });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => { setModel(info?.model ?? ''); }, [info?.model, liveId]);
  useEffect(() => { setMode(info?.mode ?? ''); }, [info?.mode, liveId]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 8 * 22 + 16)}px`;
  }, [text]);

  const submit = () => {
    const t = text.trim();
    if (!t) return;
    handle.send(t);
    setText('');
  };
  useChatCommands(active, {
    send: submit,
    stop: () => { if (handle.busy) void handle.stop(); },
    focusComposer: () => ref.current?.focus(),
  });
  const modelOptions = model && !models.includes(model) ? [model, ...models] : models;

  return (
    <div className="border-t border-border px-5 py-3">
      <div className="mx-auto max-w-[700px]">
        {handle.pending && (
          <PermissionCard key={handle.pending.requestId} pending={handle.pending} onAnswer={(a, m) => void handle.answer(a, m)} />
        )}
        {handle.queue.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {handle.queue.map((q, i) => (
              <span key={`${i}-${q}`} className="inline-flex max-w-full items-center gap-1 rounded-lg border border-border px-2 py-0.5 text-xs text-text-2">
                <span className="text-text-3">queued</span>
                <span className="truncate">{q.length > 40 ? `${q.slice(0, 40)}...` : q}</span>
                <button
                  type="button"
                  aria-label={`Remove queued message: ${q.length > 40 ? `${q.slice(0, 40)}...` : q}`}
                  onClick={() => handle.unqueue(i)}
                  className="flex h-5 w-5 items-center justify-center rounded bg-transparent text-text-3 hover:bg-hover"
                >
                  <X size={16} />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2">
          <textarea
            ref={ref}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="Message this session"
            aria-label="Message this session"
            className="min-h-8 flex-1 resize-none rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm leading-[22px] text-text"
          />
          {handle.busy && <Button icon={Square} onClick={() => void handle.stop()}>Stop</Button>}
          <Button icon={Send} variant="primary" onClick={submit} disabled={!text.trim()}>Send</Button>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <select
            aria-label="Model"
            value={model}
            onChange={(e) => { setModel(e.target.value); void updateSession(liveId, { model: e.target.value }); }}
            className={SELECT_CLASS}
          >
            {!model && <option value="">Default model</option>}
            {modelOptions.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <select
            aria-label="Permission mode"
            value={mode}
            onChange={(e) => { const v = e.target.value as PermissionMode; setMode(v); void updateSession(liveId, { mode: v }); }}
            className={SELECT_CLASS}
          >
            {!mode && <option value="">Mode</option>}
            {PERMISSION_MODES.map((m) => <option key={m} value={m}>{MODE_LABELS[m]}</option>)}
          </select>
          {handle.error && <span className="min-w-0 truncate text-xs text-[var(--danger,#e5484d)]">{handle.error}</span>}
        </div>
      </div>
    </div>
  );
}

function LiveChat({ liveId, info, session, onOpenTree, onSplit, active }: {
  liveId: string; info: LiveSessionInfo | null; session: Session | null; onOpenTree?: () => void; onSplit?: () => void; active: boolean;
}) {
  const handle = useSession(liveId);
  const { items } = handle;
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [away, setAway] = useState(false);
  const [announce, setAnnounce] = useState('');
  const streamed = useRef(new Map<string, boolean>());

  useEffect(() => {
    for (const it of items) {
      if (it.kind !== 'assistant') continue;
      if (streamed.current.get(it.key) && !it.streaming) setAnnounce(it.text.slice(0, 300));
      streamed.current.set(it.key, it.streaming);
    }
  }, [items]);

  const pendingId = handle.pending?.requestId;
  const pendingTool = handle.pending?.toolName;
  useEffect(() => {
    if (pendingId) setAnnounce(`Waiting on you: ${pendingTool}`);
  }, [pendingId, pendingTool]);

  const last = items[items.length - 1];
  const lastLen = last && (last.kind === 'assistant' || last.kind === 'user') ? last.text.length : 0;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [items.length, lastLen, handle.pending]);

  useEffect(() => {
    pinned.current = true;
    setAway(false);
  }, [liveId]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    pinned.current = atBottom;
    setAway(!atBottom);
  };
  const jump = () => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: scrollBehavior() });
  useChatCommands(active, { jumpLatest: jump });

  const title = info?.title || session?.project || (info?.cwd ? basename(info.cwd) : null) || 'Session';
  const status = handle.ended ? 'ended' : handle.pending ? 'waiting' : handle.busy ? 'working' : 'idle';
  const host = info?.host ?? session?.host ?? 'MAIN-PC';
  const model = info?.model ?? session?.model;

  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden">
      <header className="flex h-10 shrink-0 items-center gap-3 border-b border-border px-4">
        <span className="min-w-0 truncate text-sm text-text">{title}</span>
        <MachineBadge host={host} />
        {model && <span className="truncate text-xs text-text-3">{model}</span>}
        <StatusBadge status={status} />
        {!handle.connected && <span className="text-xs text-text-3">Reconnecting</span>}
        <span className="ml-auto flex items-center gap-1">
          {onOpenTree && <IconButton icon={Network} label="Open tree" onClick={onOpenTree} />}
          {onSplit && <IconButton icon={Columns2} label="Split" onClick={onSplit} />}
        </span>
      </header>

      <div ref={scroller} onScroll={onScroll} role="log" aria-live="polite" aria-relevant="additions" aria-label="Conversation" className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="mx-auto max-w-[700px]">
          {items.length === 0 && (
            <div className="p-6 text-center text-[13px] text-text-3">Nothing recorded for this session yet.</div>
          )}
          {items.map((it) => {
            switch (it.kind) {
              case 'user':
                return <Message key={it.key} mine ts={it.ts} text={it.text} />;
              case 'assistant':
                return <Message key={it.key} mine={false} ts={it.ts} text={it.text} caret={it.streaming} />;
              case 'tool':
                return <LiveTool key={it.key} item={it} />;
              case 'result':
                return <ResultLine key={it.key} item={it} />;
              case 'error':
                return <div key={it.key} className="my-3 text-center text-xs text-[var(--danger,#e5484d)] opacity-80">{it.message}</div>;
            }
          })}
        </div>
      </div>

      <Announcer text={announce} />

      {away && (
        <Button icon={ArrowDown} onClick={jump} className="glass absolute bottom-40 right-6">
          Jump to latest
        </Button>
      )}

      <LiveComposer liveId={liveId} info={info} handle={handle} active={active} />
    </div>
  );
}

export function Chat({ session, state, live, onOpenTree, onSplit, sessionKey, active = true }: {
  session: Session | null; state: State; live: boolean; onOpenTree?: () => void; onSplit?: () => void; sessionKey?: string; active?: boolean;
}) {
  const { sessions } = useLiveSessions();
  const hookId = session?.session_id ?? null;
  const match = hookId ? sessions.find((s) => s.claudeSessionId === hookId) : undefined;
  const liveId = liveIdFromKey(sessionKey) ?? match?.id ?? null;
  if (!liveId) return <ReadChat session={session} state={state} live={live} onOpenTree={onOpenTree} onSplit={onSplit} active={active} />;
  const info = sessions.find((s) => s.id === liveId) ?? null;
  return <LiveChat liveId={liveId} info={info} session={session} onOpenTree={onOpenTree} onSplit={onSplit} active={active} />;
}
