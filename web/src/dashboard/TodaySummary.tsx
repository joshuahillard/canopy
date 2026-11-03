import { useMemo, useState } from 'react';
import { fmtTokens } from '../components/homeParts';
import type { Facts } from './facts';
import { TileSkeleton } from './Skeletons';
import { Panel } from './UsageWidgets';
import { dayKey, hourTotals } from './usageMath';

const COLORS = ['var(--accent-text)', 'var(--model-sonnet, #6d91e6)', 'var(--model-haiku, #7cc096)', 'var(--model-codex, #e0a46a)', 'var(--model-fable, #d98fb0)'];
const OTHER = 'color-mix(in srgb, var(--text-3) 55%, transparent)';
const hourName = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;

/** Today at a glance: three big numbers, messages per hour, share of work by project, and the change list as a count. */
export function TodaySummary({ facts, changes, pulls, now }: {
  facts: Facts | null; changes: { text: string; [k: string]: unknown }[]; pulls: { title?: string; [k: string]: unknown }[]; now: number;
}) {
  const [tip, setTip] = useState<string | null>(null);
  const today = dayKey(now);
  const s = useMemo(() => {
    if (!facts) return null;
    const rows = facts.rows.filter((r) => r.day === today);
    // Session '_' holds day totals the /api/usage fallback cannot assign to a chat: count it in sums, not as a chat or a project.
    const chats = new Set(rows.map((r) => r.session).filter((id) => id !== '_')).size;
    const msgs = rows.reduce((n, r) => n + r.msgs, 0);
    const calls = facts.tools.filter((t) => t.day === today).reduce((n, t) => n + t.calls, 0);
    const useMsgs = msgs > 0;
    const hours = facts.derived ? null : hourTotals(rows, today, useMsgs ? 'msgs' : 'tokens');
    const by = new Map<string, number>();
    for (const r of rows) if (r.session !== '_') by.set(r.project || 'Unknown', (by.get(r.project || 'Unknown') ?? 0) + (useMsgs ? r.msgs : r.input + r.output));
    const sorted = [...by.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const top = sorted.slice(0, 5), rest = sorted.slice(5).reduce((n, [, v]) => n + v, 0);
    const parts = rest > 0 ? [...top, ['Other', rest] as [string, number]] : top;
    return { chats, msgs, calls, hours, parts, total: parts.reduce((n, [, v]) => n + v, 0), unit: useMsgs ? 'messages' : 'tokens' };
  }, [facts, today]);

  if (!s) return <Panel id="dg-today" title="Today"><TileSkeleton /></Panel>;
  const peak = s.hours ? Math.max(...s.hours, 0) : 0;
  const nowHour = new Date(now).getHours();
  const top3 = changes.slice(0, 3);
  const describe = (h: number, v: number) => `${hourName(h)}: ${s.unit === 'messages' ? `${v.toLocaleString()} messages` : `${fmtTokens(v)} tokens`}`;
  return (
    <Panel id="dg-today" title="Today" meta={s.hours && peak > 0 ? `Busiest ${hourName(s.hours.indexOf(peak))}` : undefined}>
      <div className="dts">
        <div className="dts-nums" role="group" aria-label={`Today: ${s.chats} chats, ${s.msgs.toLocaleString()} messages, ${s.calls.toLocaleString()} tool calls`}>
          <div><b className="dts-n">{s.chats.toLocaleString()}</b><span>chats</span></div>
          <div><b className="dts-n">{s.msgs.toLocaleString()}</b><span>messages</span></div>
          <div><b className="dts-n">{s.calls.toLocaleString()}</b><span>tool calls</span></div>
        </div>
        {s.hours && (
          <div className="dts-hours" role="img" aria-label={`${s.unit === 'messages' ? 'Messages' : 'Tokens'} per hour today, busiest ${peak > 0 ? hourName(s.hours.indexOf(peak)) : 'none yet'}`}>
            <div className="dts-strip">
              {s.hours.map((v, h) => (
                <span key={h} className={`dts-col${h > nowHour ? ' is-future' : ''}`} title={describe(h, v)} onMouseEnter={() => setTip(describe(h, v))} onMouseLeave={() => setTip(null)}>
                  <i style={{ height: v > 0 && peak > 0 ? `${Math.max(6, (v / peak) * 100)}%` : '2px', opacity: v > 0 ? 1 : 0.3 }} />
                </span>
              ))}
            </div>
            <div className="dts-axis" aria-hidden><span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>11 PM</span></div>
            <p className="dts-tip" aria-live="polite">{tip ?? `${s.unit === 'messages' ? 'Messages' : 'Tokens (input and output)'} per hour`}</p>
          </div>
        )}
        {s.total > 0 && (
          <div className="dts-share">
            <div className="dts-bar" role="img" aria-label={`Share of today's ${s.unit} by project: ${s.parts.map(([p, v]) => `${p} ${Math.round((v / s.total) * 100)}%`).join(', ')}`}>
              {s.parts.map(([p, v], i) => (
                <i key={p} title={`${p}: ${Math.round((v / s.total) * 100)}% of ${s.unit}`} style={{ width: `calc(${(v / s.total) * 100}% - 2px)`, background: p === 'Other' ? OTHER : COLORS[i % COLORS.length] }} />
              ))}
            </div>
            <p className="hm-legend dg-chart-legend">
              {s.parts.map(([p, v], i) => <span key={p}><i className="hm-dot" style={{ background: p === 'Other' ? OTHER : COLORS[i % COLORS.length] }} />{p} {Math.round((v / s.total) * 100)}%</span>)}
            </p>
          </div>
        )}
        {(changes.length > 0 || pulls.length > 0) && (
          <div className="dts-changes">
            <p className="hm-context"><b>{changes.length}</b> change{changes.length === 1 ? '' : 's'}{pulls.length > 0 && <>, <b>{pulls.length}</b> pull request{pulls.length === 1 ? '' : 's'}</>}</p>
            {top3.length > 0 && <ul>{top3.map((c, i) => <li key={i} title={c.text}>{c.text}</li>)}</ul>}
          </div>
        )}
        {s.chats === 0 && changes.length === 0 && <p className="hm-empty dg-pending">No agent activity yet today</p>}
      </div>
    </Panel>
  );
}
