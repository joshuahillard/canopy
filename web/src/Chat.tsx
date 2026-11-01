import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown, ChevronRight, Columns2, FileText, Globe, ListTodo, Network, Pencil, Search, Send, Terminal, Users, Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Session, State, Subagent, Trail } from './shared';
import { MachineBadge, StatusBadge } from './StatusBadge';
import { Button, IconButton } from './ui';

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

function Caret() {
  return (
    <>
      <style>{'@media (prefers-reduced-motion: no-preference){.aw-caret{animation:aw-blink 1s steps(2,start) infinite}}@keyframes aw-blink{to{visibility:hidden}}'}</style>
      <span aria-hidden className="aw-caret ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] bg-text-2" />
    </>
  );
}

function ToolRow({ trail, result }: { trail: Trail; result: Trail | null }) {
  const [open, setOpen] = useState(false);
  const name = trail.tool_name ?? 'Tool';
  const Icon = TOOL_ICONS[name] ?? Wrench;
  const isCmd = name === 'Bash';
  return (
    <div>
      <button
        type="button"
        onClick={() => result && setOpen(!open)}
        aria-expanded={open}
        className={`flex h-7 w-full items-center gap-2 rounded-lg bg-transparent px-2 text-left text-[13px] text-text-2 hover:bg-hover ${result ? 'cursor-pointer' : 'cursor-default'}`}
      >
        <ChevronRight
          size={16}
          className={`shrink-0 text-text-3 ${result ? '' : 'opacity-30'} ${open ? 'rotate-90' : ''}`}
        />
        <Icon size={16} className="shrink-0 text-text-3" />
        <span className="shrink-0 text-text">{name}</span>
        <span className={`min-w-0 truncate text-text-3 ${isCmd ? 'font-mono text-xs' : ''}`}>{trail.text}</span>
        {!result && <span className="ml-auto shrink-0 text-xs text-text-3">running</span>}
      </button>
      {open && result && (
        <div className="mb-1 ml-5 whitespace-pre-wrap break-words border-l border-border pl-3 font-mono text-xs leading-relaxed text-text-2">
          {result.text || 'No output.'}
        </div>
      )}
    </div>
  );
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
    <div className={`my-4 flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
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

function Composer() {
  const [text, setText] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 8 * 22 + 16)}px`;
  }, [text]);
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
        <div className="mt-2 text-xs text-text-3">Sending arrives in phase 2</div>
      </div>
    </div>
  );
}

export function Chat({ session, state, live, onOpenTree, onSplit }: {
  session: Session | null; state: State; live: boolean; onOpenTree?: () => void; onSplit?: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [away, setAway] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // Re-read the session from state so replay and live updates both reach this view.
  const current = session ? state.sessions[session.key] ?? session : null;
  const items = useMemo(() => (current ? buildItems(current) : []), [current]);

  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live]);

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
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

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

      <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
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

      {away && (
        <Button icon={ArrowDown} onClick={jump} className="glass absolute bottom-28 right-6">
          Jump to latest
        </Button>
      )}

      <Composer />
    </div>
  );
}
