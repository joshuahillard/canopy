import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { Session, Subagent, Trail } from './shared';

// Builder D adds "say", Trail.iteration and Session.iterations. Read them defensively.
type Entry = Trail & { iteration?: number };

const UI = 'var(--font-ui, Inter, system-ui, sans-serif)';
const MONO = 'var(--font-mono, "JetBrains Mono", ui-monospace, monospace)';
const SHADOW = '0 8px 32px rgba(0,0,0,0.4)';

function fmtDur(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}
const clock = (ts: string) => new Date(ts).toLocaleTimeString([], { hour12: false });
const firstLine = (s: string) => (s ?? '').split('\n').find((l) => l.trim()) ?? '';

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

/** Match each dispatch entry to a subagent: by agent_id, else by order of start time. */
function matchDispatches(trail: Entry[], subs: Subagent[]): Map<Entry, Subagent> {
  const out = new Map<Entry, Subagent>();
  const used = new Set<string>();
  for (const e of trail) {
    if (e.kind === 'dispatch' && e.agent_id) {
      const s = subs.find((x) => x.agent_id === e.agent_id);
      if (s) {
        out.set(e, s);
        used.add(s.agent_id);
      }
    }
  }
  const rest = subs.filter((s) => !used.has(s.agent_id)).sort((a, b) => a.started.localeCompare(b.started));
  for (const e of trail) {
    if (e.kind === 'dispatch' && !out.has(e)) {
      const s = rest.shift();
      if (s) out.set(e, s);
    }
  }
  return out;
}

const NO_SUBS = new Map<Entry, Subagent>();

function Row({ e, subs }: { e: Entry; subs: Map<Entry, Subagent> }) {
  const kind = e.kind as string;
  const time = (
    <span className="shrink-0 w-[58px] pt-[2px] tabular-nums" style={{ fontFamily: MONO, fontSize: 12.5, color: 'var(--faint, #5e5e68)' }}>
      {clock(e.ts)}
    </span>
  );
  let body: React.ReactNode;
  if (kind === 'ask') {
    body = <div className="whitespace-pre-wrap break-words" style={{ fontSize: 14, color: 'var(--text, #ededf0)' }}>{e.text}</div>;
  } else if (kind === 'say' || kind === 'message') {
    body = (
      <div className="whitespace-pre-wrap break-words" style={{ fontSize: 14, color: kind === 'say' ? 'var(--dim, #9a9aa3)' : 'var(--text, #ededf0)' }}>
        {e.text}
      </div>
    );
  } else if (kind === 'tool') {
    const name = e.tool_name ?? '';
    const rest = name && e.text.startsWith(name) ? e.text.slice(name.length).trimStart() : e.text;
    body = (
      <div className="break-all" style={{ fontFamily: MONO, fontSize: 12.5, color: 'var(--dim, #9a9aa3)' }}>
        <span style={{ color: 'var(--text, #ededf0)' }}>{name}</span> {rest}
      </div>
    );
  } else if (kind === 'tool_done') {
    body = (
      <div className="truncate" style={{ fontFamily: MONO, fontSize: 12.5, color: 'var(--faint, #5e5e68)' }}>
        {firstLine(e.text)}
      </div>
    );
  } else if (kind === 'dispatch') {
    const sub = subs.get(e);
    const lines = (e.text ?? '').split('\n');
    const reason = sub?.reason ?? (lines[0]?.startsWith('Reason:') ? lines[0].slice(7).trim() : null);
    const desc = sub?.description ?? (reason ? lines.slice(1).join(' ').trim() : e.text);
    body = (
      <div>
        {reason && <div className="break-words" style={{ fontSize: 14, fontWeight: 500, color: 'var(--text, #ededf0)' }}>{reason}</div>}
        {desc && <div className="break-words" style={{ fontSize: 14, color: 'var(--dim, #9a9aa3)' }}>{desc}</div>}
        {sub && sub.trail.length > 0 && (
          <div className="mt-2 ml-4 flex flex-col gap-2">
            {(sub.trail as Entry[]).map((c, i) => (
              <Row key={i} e={c} subs={NO_SUBS} />
            ))}
          </div>
        )}
      </div>
    );
  } else {
    body = <div style={{ fontFamily: MONO, fontSize: 12.5, color: 'var(--faint, #5e5e68)' }}>{kind} {e.text}</div>;
  }
  return (
    <div className="flex gap-3">
      {time}
      <div className="min-w-0 flex-1">{body}</div>
    </div>
  );
}

export function Inspector({ session, subagentId, onClose }: { session: Session; subagentId?: string | null; onClose: () => void }) {
  const sub = subagentId ? session.subagents[subagentId] : undefined;
  const trail = ((sub ? sub.trail : session.trail) ?? []) as Entry[];
  const subList = useMemo(() => Object.values(session.subagents ?? {}), [session.subagents]);
  const dispatchMap = useMemo(() => (sub ? NO_SUBS : matchDispatches(trail, subList)), [trail, subList, sub]);
  const nestedIds = useMemo(() => new Set([...dispatchMap.values()].map((s) => s.agent_id)), [dispatchMap]);
  // Entries owned by a nested subagent render inside its dispatch, not at top level.
  const top = useMemo(
    () => trail.filter((e) => sub || !e.agent_id || !nestedIds.has(e.agent_id) || e.kind === 'dispatch'),
    [trail, nestedIds, sub],
  );

  const groups = useMemo(() => {
    const g = new Map<number, Entry[]>();
    for (const e of top) {
      const n = typeof e.iteration === 'number' ? e.iteration : 1;
      if (!g.has(n)) g.set(n, []);
      g.get(n)!.push(e);
    }
    return [...g.entries()].sort((a, b) => a[0] - b[0]);
  }, [top]);

  const ended = sub ? sub.status === 'done' : session.status === 'ended';
  const now = useNow(!ended);
  const start = Date.parse(sub ? sub.started : session.started);
  const end = ended ? Date.parse((sub ? sub.ended : null) ?? session.last_seen) : now;

  const scroller = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(true);
  const count = trail.length + (sub ? 0 : subList.reduce((n, s) => n + s.trail.length, 0));
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned) el.scrollTop = el.scrollHeight;
  }, [count, pinned]);
  const onScroll = () => {
    const el = scroller.current;
    if (el) setPinned(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
  };
  const jump = () => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight });
    setPinned(true);
  };

  useEffect(() => {
    const h = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  const title = sub ? sub.reason ?? sub.description ?? sub.agent_type ?? sub.agent_id : session.project ?? session.cwd ?? session.session_id;
  const meta: [string, string][] = [
    ['host', session.host],
    ...(sub ? [] : ([['model', session.model ?? 'unknown']] as [string, string][])),
    ['started', clock(sub ? sub.started : session.started)],
    ['elapsed', fmtDur(end - start)],
  ];

  return (
    <motion.aside
      initial={{ x: '100%' }}
      animate={{ x: 0 }}
      exit={{ x: '100%' }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="fixed right-0 top-12 bottom-14 z-30 flex w-full flex-col sm:w-[420px]"
      style={{ background: 'var(--panel, #121215)', boxShadow: SHADOW, fontFamily: UI, color: 'var(--text, #ededf0)' }}
      aria-label="Session trail"
    >
      <header className="px-5 pt-5 pb-4" style={{ borderBottom: '1px solid var(--hairline, #1e1e23)' }}>
        <div className="flex items-start justify-between gap-4">
          <h2 className="break-words" style={{ fontFamily: 'var(--font-head, "Inter Tight", Inter, sans-serif)', fontSize: 15, fontWeight: 600, letterSpacing: '-0.02em' }}>
            {title}
          </h2>
          <button onClick={onClose} className="shrink-0 focus-visible:outline focus-visible:outline-1" style={{ fontFamily: MONO, fontSize: 12.5, color: 'var(--dim, #9a9aa3)', outlineColor: 'var(--accent, #5b8def)' }}>
            Esc
          </button>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1" style={{ fontFamily: MONO, fontSize: 12.5, color: 'var(--dim, #9a9aa3)' }}>
          {meta.map(([k, v]) => (
            <span key={k}>
              <span style={{ color: 'var(--faint, #5e5e68)' }}>{k}</span> {v}
            </span>
          ))}
        </div>
      </header>

      <div ref={scroller} onScroll={onScroll} className="relative flex-1 overflow-y-auto px-5 py-4">
        {groups.length === 0 && <div style={{ fontSize: 14, color: 'var(--faint, #5e5e68)' }}>Nothing recorded yet.</div>}
        {groups.map(([n, entries]) => (
          <section key={n} className="mb-5">
            <div className="mb-3 flex items-center gap-3" style={{ fontFamily: MONO, fontSize: 12.5, color: 'var(--dim, #9a9aa3)' }}>
              <span>iteration {n}</span>
              <span className="h-px flex-1" style={{ background: 'var(--hairline, #1e1e23)' }} />
            </div>
            <div className="flex flex-col gap-2.5">
              {entries.map((e, i) => (
                <Row key={`${e.ts}-${i}`} e={e} subs={dispatchMap} />
              ))}
            </div>
          </section>
        ))}
      </div>

      {!pinned && (
        <button
          onClick={jump}
          className="absolute bottom-3 right-5 hover:underline focus-visible:outline focus-visible:outline-1"
          style={{ fontFamily: UI, fontSize: 13, color: 'var(--accent, #5b8def)', background: 'var(--panel, #121215)', outlineColor: 'var(--accent, #5b8def)' }}
        >
          jump to latest
        </button>
      )}
    </motion.aside>
  );
}
