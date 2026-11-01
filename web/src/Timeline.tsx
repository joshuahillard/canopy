import { useMemo, useState } from 'react';
import type { CSSProperties, MouseEvent } from 'react';
import { MachineBadge, StatusBadge } from './StatusBadge';
import type { Status } from './StatusBadge';
import { Scrubber } from './Scrubber';
import { Panel } from './ui';
import type { HookEvent, Session, State, Subagent, Trail } from './shared';

type Props = {
  state: State;
  events: HookEvent[] | null;
  range: [number, number];
  t: number;
  live: boolean;
  onScrub: (t: number) => void;
  onLive: () => void;
  selected?: string | null;
  onSelect: (key: string) => void;
};

type Kind = 'tool' | 'wait' | 'other';
type Mark = { ts: number; kind: Kind };
type Bar = {
  id: string;
  key: string;
  label: string;
  sub: boolean;
  host: string;
  status: string;
  start: number;
  end: number;
  tools: number[];
  waits: [number, number][];
  toolCount: number;
};
type Tip = { x: number; y: number; bar: Bar };

const HOUR = 3_600_000;
const LABEL_W = 240;
const ms = (s: string | null | undefined) => Date.parse(s ?? '') || 0;
const clock = (v: number) => new Date(v).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

const machineVar = (host: string) => (host === 'STREAM-PC' ? 'var(--stream)' : 'var(--main)');

function fromEvents(list: HookEvent[]): Mark[] {
  return list.map((e) => ({
    ts: ms(e.ts),
    kind: e.event === 'PreToolUse' ? 'tool' : e.event === 'Notification' ? 'wait' : 'other',
  }));
}

function fromTrail(trail: Trail[]): Mark[] {
  return trail.map((e) => ({
    ts: ms(e.ts),
    kind: e.kind === 'tool' ? 'tool' : e.kind === 'message' ? 'wait' : 'other',
  }));
}

/** A notification opens a waiting period that ends at the next non-notification mark, or at `open` if none follows. */
function analyse(marks: Mark[], open: number | null) {
  const sorted = [...marks].sort((a, b) => a.ts - b.ts);
  const tools: number[] = [];
  const waits: [number, number][] = [];
  let from: number | null = null;
  for (const m of sorted) {
    if (m.kind === 'wait') { if (from === null) from = m.ts; continue; }
    if (from !== null) { waits.push([from, m.ts]); from = null; }
    if (m.kind === 'tool') tools.push(m.ts);
  }
  if (from !== null && open !== null) waits.push([from, open]);
  return { tools, waits };
}

function fmtDur(v: number) {
  const s = Math.max(0, Math.round(v / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function Timeline({ state, events, range, t, live, onScrub, onLive, selected, onSelect }: Props) {
  const [tip, setTip] = useState<Tip | null>(null);
  const [a, b] = range;
  const span = Math.max(b - a, 1);
  const pct = (v: number) => Math.min(100, Math.max(0, ((v - a) / span) * 100));

  const index = useMemo(() => {
    if (!events) return null;
    const map = new Map<string, HookEvent[]>();
    for (const e of events) {
      const k = `${e.host}|${e.session_id}|${e.agent_id ?? ''}`;
      const l = map.get(k);
      if (l) l.push(e); else map.set(k, [e]);
    }
    return map;
  }, [events]);

  const bars = useMemo(() => {
    const out: Bar[] = [];
    const sessions = Object.values(state.sessions).sort((x, y) => ms(x.started) - ms(y.started));
    const build = (s: Session, sub: Subagent | null): Bar => {
      const ended = sub ? sub.status === 'done' : s.status === 'ended';
      const last = ms(s.last_seen);
      const start = ms(sub ? sub.started : s.started);
      const end = sub ? (ms(sub.ended) || Math.max(last, t)) : ended ? last : Math.max(last, t);
      const waiting = !sub && s.status === 'waiting';
      const list = index?.get(`${s.host}|${s.session_id}|${sub?.agent_id ?? ''}`);
      const marks = list ? fromEvents(list) : fromTrail(sub ? sub.trail : s.trail.filter((e) => !e.agent_id));
      const { tools, waits } = analyse(marks, waiting ? end : null);
      return {
        id: sub ? `${s.key}/${sub.agent_id}` : s.key,
        key: s.key,
        label: sub ? (sub.agent_type ?? 'agent') : (s.project ?? 'session'),
        sub: !!sub,
        host: s.host,
        status: sub ? sub.status : s.status,
        start,
        end: Math.max(end, start),
        tools,
        waits,
        toolCount: sub ? sub.tool_count : s.tool_count,
      };
    };
    for (const s of sessions) {
      out.push(build(s, null));
      for (const sub of Object.values(s.subagents).sort((x, y) => ms(x.started) - ms(y.started))) out.push(build(s, sub));
    }
    return out;
  }, [state, index, t]);

  const hours: number[] = [];
  const off = new Date(a).getTimezoneOffset() * 60_000;
  const hourStep = span > 18 * HOUR ? 3 * HOUR : span > 8 * HOUR ? 2 * HOUR : HOUR;
  for (let h = Math.ceil((a - off) / hourStep) * hourStep + off; h <= b; h += hourStep) hours.push(h);

  const nowLine: CSSProperties = {
    position: 'absolute', top: 0, bottom: 0, width: 1, background: 'var(--text)', pointerEvents: 'none',
    left: `${pct(t)}%`,
  };

  const showTip = (e: MouseEvent, bar: Bar) => setTip({ x: e.clientX, y: e.clientY, bar });

  return (
    <div>
      <Panel padded={false}>
        <div style={{ display: 'flex', borderBottom: '1px solid var(--border)' }}>
          <div style={{ width: LABEL_W, flex: 'none' }} />
          <div style={{ position: 'relative', flex: 1, height: 32 }}>
            {hours.map((h) => (
              <span
                key={h}
                className="tabular-nums"
                style={{ position: 'absolute', left: `${pct(h)}%`, top: 0, lineHeight: '32px', transform: 'translateX(-50%)', fontSize: 12, color: 'var(--text-3)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}
              >
                {clock(h)}
              </span>
            ))}
          </div>
        </div>

        {bars.length === 0 && (
          <div style={{ padding: '32px 0', textAlign: 'center', fontSize: 13, color: 'var(--text-3)' }}>No sessions in this range.</div>
        )}

        <div style={{ position: 'relative' }}>
          <div style={{ position: 'absolute', top: 0, bottom: 0, left: LABEL_W, right: 0, pointerEvents: 'none' }}>
            {hours.map((h) => (
              <div key={h} style={{ position: 'absolute', top: 0, bottom: 0, left: `${pct(h)}%`, width: 1, background: 'var(--border)' }} />
            ))}
          </div>
          {bars.map((bar, n) => {
            const h = bar.sub ? 6 : 10;
            const rowH = bar.sub ? 28 : 36;
            const isSel = selected === bar.key;
            const l = pct(bar.start);
            const w = Math.max(pct(bar.end) - l, 0.4);
            const dur = Math.max(bar.end - bar.start, 1);
            const inBar = (v: number) => ((v - bar.start) / dur) * 100;
            const color = bar.sub ? `var(--${bar.status})` : machineVar(bar.host);
            const next = bars[n + 1];
            const divider = !next || !next.sub;
            return (
              <div
                key={bar.id}
                role="button"
                tabIndex={0}
                aria-label={`${bar.label}, ${bar.status}`}
                aria-pressed={isSel}
                onClick={() => onSelect(bar.key)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onSelect(bar.key);
                  }
                }}
                className={isSel ? '' : 'hover:bg-hover'}
                style={{
                  position: 'relative', display: 'flex', alignItems: 'center', height: rowH, cursor: 'pointer',
                  background: isSel ? 'var(--hover)' : undefined,
                  borderBottom: divider ? '1px solid var(--border)' : 'none',
                }}
              >
                <div
                  style={{
                    width: LABEL_W, flex: 'none', display: 'flex', alignItems: 'center', gap: 8, overflow: 'hidden',
                    paddingLeft: bar.sub ? 32 : 16, paddingRight: 8, fontSize: 13,
                    color: bar.sub ? 'var(--text-2)' : 'var(--text)',
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{bar.label}</span>
                  {!bar.sub && <MachineBadge host={bar.host} />}
                </div>
                <div style={{ position: 'relative', flex: 1, height: h }}>
                  <div
                    onMouseMove={(e) => showTip(e, bar)}
                    onMouseLeave={() => setTip(null)}
                    style={{ position: 'absolute', left: `${l}%`, width: `${w}%`, top: 0, height: h, borderRadius: 3, overflow: 'hidden' }}
                  >
                    <div style={{ position: 'absolute', inset: 0, background: color, opacity: isSel ? 0.9 : 0.6 }} />
                    {bar.waits.map(([x, y], i) => (
                      <div
                        key={i}
                        style={{
                          position: 'absolute', top: 0, bottom: 0, left: `${inBar(x)}%`,
                          width: `${Math.max(inBar(y) - inBar(x), 0.5)}%`, background: 'var(--waiting)',
                        }}
                      />
                    ))}
                    {!bar.sub && bar.tools.map((v, i) => (
                      <div
                        key={i}
                        style={{ position: 'absolute', top: 2, bottom: 2, left: `${inBar(v)}%`, width: 1, background: 'var(--text-3)' }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
          <div style={{ position: 'absolute', top: 0, bottom: 0, left: LABEL_W, right: 0, pointerEvents: 'none' }}>
            <div style={nowLine} />
          </div>
        </div>
      </Panel>
      <div style={{ marginTop: 16 }}>
        <Scrubber range={range} t={t} live={live} onChange={onScrub} onLive={onLive} />
      </div>

      {tip && (
        <div
          className="glass"
          style={{
            position: 'fixed', left: tip.x + 12, top: tip.y + 12, zIndex: 50, pointerEvents: 'none',
            border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px',
            fontSize: 12, color: 'var(--text-2)', display: 'grid', gap: 2, fontVariantNumeric: 'tabular-nums',
          }}
        >
          <div style={{ fontSize: 13, color: 'var(--text)' }}>{tip.bar.label}</div>
          <div style={{ display: 'flex' }}><StatusBadge status={tip.bar.status as Status} /></div>
          <div>Started {clock(tip.bar.start)}</div>
          <div>Duration {fmtDur(tip.bar.end - tip.bar.start)}</div>
          <div>{tip.bar.toolCount} tool calls</div>
        </div>
      )}
    </div>
  );
}
