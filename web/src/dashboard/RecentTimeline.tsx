import { useMemo, useState } from 'react';
import { Panel } from './UsageWidgets';
import { timelineBars } from './usageMath';

type Chat = { key: string; title: string; host: string; project: string; since: number; last: number; status: string };

const HOUR = 3_600_000;
const STATUS = {
  working: { word: 'working', color: 'var(--working)' },
  waiting: { word: 'waiting', color: 'var(--waiting)' },
  done: { word: 'done', color: 'var(--done)' },
} as const;
const statusOf = (s: string) => STATUS[s as keyof typeof STATUS] ?? STATUS.done;
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const hourLabel = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric' });

/** Chats of the last few hours on a time axis: one row per chat, a bar from its first to its latest activity. */
export function RecentTimeline({ chats, now, onOpen, showHost }: {
  chats: Chat[]; now: number; onOpen: (key: string) => void; showHost: boolean;
}) {
  const [tip, setTip] = useState<{ key: string; x: number } | null>(null);
  const { rows, span } = useMemo(() => {
    // Span: from the oldest chat still shown, between 2 and 8 whole hours.
    const first = chats.reduce((m, c) => Math.min(m, c.since), now);
    const hours = Math.min(8, Math.max(2, Math.ceil((now - first) / HOUR)));
    const span = hours * HOUR;
    return { span, rows: timelineBars(chats, now, span).slice(0, 12) };
  }, [chats, now]);
  const ticks = useMemo(() => {
    const out: { at: number; label: string }[] = [];
    const hours = span / HOUR;
    const step = hours > 4 ? 2 : 1;
    const top = new Date(now); top.setMinutes(0, 0, 0);
    for (let t = top.getTime(); t > now - span; t -= step * HOUR) { const at = (t - (now - span)) / span; if (at < 0.9) out.push({ at, label: hourLabel(t) }); }
    return out;
  }, [now, span]);

  return (
    <Panel id="dg-timeline" title="Recent chats" meta={rows.length ? `${rows.length} in ${span / HOUR} h` : undefined}>
      {rows.length === 0 ? <p className="hm-empty dg-pending">No chat activity in the last {span / HOUR} hours</p> : (
        <div className="dtl">
          <div className="dtl-axis" aria-hidden>
            <span />
            <span className="dtl-ticks">{ticks.map((t) => <i key={t.at} style={{ left: `${t.at * 100}%` }}>{t.label}</i>)}<i className="dtl-now" style={{ left: '100%' }}>now</i></span>
            <span />
          </div>
          <ol className="dtl-rows" aria-label="Chats on a time axis, newest first">
            {rows.map((c) => {
              const st = statusOf(c.status);
              const detail = `${c.title}. ${c.project}${showHost ? ` on ${c.host}` : ''}. ${st.word}. ${clock(c.since)} to ${clock(c.last)}.`;
              return (
                <li key={c.key}>
                  <button type="button" className="dtl-row" title={detail} aria-label={`${detail} Open chat.`} onClick={() => onOpen(c.key)}
                    onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setTip({ key: c.key, x: e.clientX - r.left }); }}
                    onMouseLeave={() => setTip(null)}>
                    <span className="dtl-label">
                      <span className="dtl-title">{c.title}</span>
                      <span className="dtl-sub">{c.project}{showHost ? ` · ${c.host}` : ''}</span>
                    </span>
                    <span className="dtl-track" aria-hidden>
                      {ticks.map((t) => <i key={t.at} className="dtl-grid" style={{ left: `${t.at * 100}%` }} />)}
                      <i className="dtl-bar" style={{ left: `${c.left * 100}%`, width: `${c.width * 100}%`, background: st.color }} />
                    </span>
                    <span className="dtl-status" style={{ color: 'var(--text-2)' }}><i style={{ background: st.color }} aria-hidden />{st.word}</span>
                    {tip?.key === c.key && <span className="dg-tip dtl-tip" style={{ left: tip.x }} aria-hidden><b>{c.title}</b><span className="dg-tip-detail">{c.project} · {st.word} · {clock(c.since)} to {clock(c.last)}</span></span>}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </Panel>
  );
}
