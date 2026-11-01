import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Session, State, Subagent } from './shared';

export type Selection = { key: string; agentId?: string } | null;

type Kind = 'waiting' | 'working' | 'stale' | 'ended';
type Extra = { waiting_reason?: string | null };

export const MACHINES = ['MAIN-PC', 'STREAM-PC'] as const;

export function fmtDur(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

export function kindOf(s: Session): Kind {
  const st: string = s.status;
  if (st === 'waiting' || st === 'idle') return 'waiting';
  if (st === 'working') return 'working';
  if (st === 'stale') return 'stale';
  return 'ended';
}

const rank: Record<Kind, number> = { waiting: 0, working: 1, stale: 2, ended: 3 };

export function sortSessions(list: Session[]): Session[] {
  return [...list].sort((a, b) =>
    rank[kindOf(a)] - rank[kindOf(b)] || Date.parse(b.last_seen) - Date.parse(a.last_seen));
}

function sortedSubs(s: Session): Subagent[] {
  return Object.values(s.subagents).sort((a, b) =>
    Number(a.status === 'done') - Number(b.status === 'done') || Date.parse(a.started) - Date.parse(b.started));
}

export function sessionsOn(state: State, host: string): Session[] {
  return sortSessions(Object.values(state.sessions).filter((s) => s.host === host));
}

/** Selection order for j and k: visible lanes top to bottom, MAIN-PC first. Ended rows are collapsed and skipped. */
export function laneOrder(state: State): Exclude<Selection, null>[] {
  const out: Exclude<Selection, null>[] = [];
  for (const host of MACHINES) {
    for (const s of sessionsOn(state, host)) {
      if (kindOf(s) === 'ended') continue;
      out.push({ key: s.key });
      for (const a of sortedSubs(s)) out.push({ key: s.key, agentId: a.agent_id });
    }
  }
  return out;
}

function useNow(at?: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return at ?? now;
}

const firstLine = (t: string | null | undefined) => (t ?? '').trim().split('\n')[0];

function Dot({ tone, status }: { tone: Kind | 'done'; status: string }) {
  const prev = useRef(status);
  const changed = prev.current !== status;
  useEffect(() => { prev.current = status; }, [status]);
  const color =
    tone === 'waiting' ? 'bg-accent' :
    tone === 'working' ? 'bg-dim' :
    tone === 'stale' ? 'bg-amber' : 'bg-transparent ring-1 ring-inset ring-faint';
  return <span key={status} aria-hidden className={`mt-[7px] size-1.5 shrink-0 rounded-full ${color} ${changed ? 'pulse-once' : ''}`} />;
}

interface LaneProps {
  tone: Kind | 'done';
  status: string;
  title: string;
  line: string;
  meta: string;
  selected: boolean;
  sub?: boolean;
  hasSubs?: boolean;
  onClick: () => void;
}

function Lane({ tone, status, title, line, meta, selected, sub, hasSubs, onClick }: LaneProps) {
  const waiting = tone === 'waiting';
  const dimmed = tone === 'done' || tone === 'ended';
  return (
    <button type="button" onClick={onClick} aria-current={selected || undefined} data-sel={selected || undefined}
      className={`lane flex min-h-11 w-full items-start gap-3 pr-4 text-left transition-colors hover:bg-panel ${sub ? 'sub pl-9' : 'pl-3'} ${hasSubs ? 'has-subs' : ''} ${selected ? 'bg-panel' : ''}`}>
      <Dot tone={tone} status={status} />
      <span className="min-w-0 flex-1 py-[5px]">
        <span className={`block truncate text-sm leading-[18px] ${waiting ? 'text-accent' : dimmed ? 'text-faint' : 'text-ink'}`}>{title}</span>
        <span className="block truncate font-mono text-[12.5px] leading-4 text-faint">{line || ' '}</span>
      </span>
      <span className="shrink-0 whitespace-pre pt-[5px] font-mono text-[12.5px] leading-[18px] tabular-nums text-faint">{meta}</span>
    </button>
  );
}

const enter = {
  initial: { height: 0, opacity: 0 },
  animate: { height: 'auto', opacity: 1 },
  exit: { height: 0, opacity: 0 },
  transition: { duration: 0.18, ease: [0.16, 1, 0.3, 1] as const },
};

const toolLine = (c: { name: string; summary: string } | null) => (c ? `${c.name} ${c.summary}` : '');

function SessionGroup({ s, now, selected, onSelect }: { s: Session; now: number; selected: Selection; onSelect: (x: Selection) => void }) {
  const kind = kindOf(s);
  const reason = (s as Session & Extra).waiting_reason;
  const line = kind === 'waiting'
    ? firstLine(reason) || firstLine(s.last_message)
    : toolLine(s.current_tool) || firstLine(s.last_message);
  const meta = kind === 'waiting'
    ? fmtDur(now - Date.parse(s.last_seen))
    : `${fmtDur(now - Date.parse(s.started))}  ${s.tool_count}`;
  const subs = sortedSubs(s);
  return (
    <motion.li {...enter} className="list-none overflow-hidden">
      <Lane hasSubs={subs.length > 0} tone={kind} status={s.status} title={firstLine(s.ask) || s.project || s.session_id.slice(0, 8)} line={line} meta={meta}
        selected={selected?.key === s.key && !selected.agentId} onClick={() => onSelect({ key: s.key })} />
      <ul className="m-0 p-0">
        <AnimatePresence initial={false}>
          {subs.map((a) => (
            <motion.li key={a.agent_id} {...enter} className="list-none overflow-hidden">
              <Lane sub tone={a.status === 'done' ? 'done' : 'working'} status={a.status}
                title={a.reason || a.description || a.agent_type || a.agent_id}
                line={a.status === 'done' ? firstLine(a.last_message) : toolLine(a.current_tool) || firstLine(a.last_message)}
                meta={a.status === 'done' ? fmtDur(Date.parse(a.ended ?? a.started) - Date.parse(a.started)) : `${fmtDur(now - Date.parse(a.started))}  ${a.tool_count}`}
                selected={selected?.key === s.key && selected.agentId === a.agent_id}
                onClick={() => onSelect({ key: s.key, agentId: a.agent_id })} />
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </motion.li>
  );
}

function Machine({ host, state, now, selected, onSelect }: { host: string; state: State; now: number; selected: Selection; onSelect: (x: Selection) => void }) {
  const [showEnded, setShowEnded] = useState(false);
  const all = sessionsOn(state, host);
  const live = all.filter((s) => kindOf(s) !== 'ended');
  const ended = all.filter((s) => kindOf(s) === 'ended');
  return (
    <section aria-label={host} className="min-w-0 pb-6">
      <h2 className="m-0 px-3 pb-2 pt-5 font-heading text-[15px] font-medium tracking-[-0.02em] text-ink">{host}</h2>
      <ul className="m-0 p-0">
        <AnimatePresence initial={false}>
          {live.map((s) => <SessionGroup key={s.key} s={s} now={now} selected={selected} onSelect={onSelect} />)}
        </AnimatePresence>
      </ul>
      {live.length === 0 && ended.length === 0 && <p className="m-0 px-3 py-2 text-sm text-faint">Nothing running on {host}.</p>}
      {ended.length > 0 && (
        <>
          <button type="button" aria-expanded={showEnded} onClick={() => setShowEnded((v) => !v)}
            className="flex min-h-11 w-full items-center gap-3 px-3 text-left text-sm text-faint transition-colors hover:bg-panel">
            <span aria-hidden className="size-1.5 shrink-0 rounded-full ring-1 ring-inset ring-faint" />
            {ended.length} ended today
          </button>
          {showEnded && (
            <ul className="m-0 p-0">
              {ended.map((s) => (
                <li key={s.key} className="list-none">
                  <Lane tone="ended" status={s.status} title={firstLine(s.ask) || s.project || s.session_id.slice(0, 8)}
                    line={firstLine(s.last_message)} meta={fmtDur(Date.parse(s.last_seen) - Date.parse(s.started))}
                    selected={selected?.key === s.key && !selected.agentId} onClick={() => onSelect({ key: s.key })} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

export function Lanes({ state, selected, onSelect, at }: { state: State; selected: Selection; onSelect: (x: Selection) => void; at?: number }) {
  const now = useNow(at);
  if (Object.keys(state.sessions).length === 0) {
    return (
      <div className="grid flex-1 place-items-center">
        <p className="m-0 text-sm text-faint">No agents running on either PC.</p>
      </div>
    );
  }
  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 content-start overflow-y-auto md:content-stretch md:grid-cols-2">
      {MACHINES.map((h) => (
        <div key={h} className="min-w-0 border-line md:[&:nth-child(2)]:border-l"><Machine host={h} state={state} now={now} selected={selected} onSelect={onSelect} /></div>
      ))}
    </div>
  );
}
