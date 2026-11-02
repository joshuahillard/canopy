import { useEffect, useMemo, useState } from 'react';
import type { State } from '../shared';
import { colorOf, SWATCHES, useProjects } from '../projects/projects';
import { fmtCost, fmtTokens } from '../components/homeParts';
import { Info } from './Info';
import { Panel } from './UsageWidgets';
import { CountUp, useArmed } from './CountUp';
import { fmtDuration, pctChange, productivity, type Bucket, type ProjectRef, type Slice } from './timeByProject';
import { RANGE_LABEL, type UsageRange } from './usageMath';
import type { UsageResponse } from './usageTypes';
import { refreshUsage } from './useUsage';
import { isWorking } from '../numbers';
import { useRangeSlot } from './rangeSlot';

const NEUTRAL = 'var(--text-3)';
const sliceColor = (s: Slice, i: number) => (s.id === null ? NEUTRAL : colorOf(s.color) ?? SWATCHES[(i % (SWATCHES.length - 1)) + 1].hex);

function useProductivity(state: State, usage: UsageResponse | null, range: UsageRange, now: number) {
  const { projects, local } = useProjects();
  const refs: ProjectRef[] = useMemo(() => projects.map((p) => ({ id: p.id, name: p.name, host: p.host, folder: p.folder, color: p.color, archived: p.archived })), [projects]);
  // The clock ticks every second; a five second step keeps the live numbers moving without recomputing every frame.
  const tick = Math.floor(now / 5000) * 5000;
  // While a chat works, read the usage scan every 10 seconds instead of every 30.
  const busy = Object.values(state.sessions).some((s) => isWorking(s, tick));
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void refreshUsage(), 10_000);
    return () => clearInterval(t);
  }, [busy]);
  const days = usage?.days;
  return useMemo(() => productivity({ usage: days ?? [], sessions: state.sessions, local, projects: refs }, range, tick), [days, state.sessions, local, refs, range, tick]);
}

/** "+12% vs previous 7 days" with an arrow, or a plain label when there is no earlier period. */
function Trend({ cur, prev, range, fmt }: { cur: number; prev: number; range: UsageRange; fmt: (n: number) => string }) {
  const pct = pctChange(cur, prev);
  // Today is only part of a day, so it is set beside yesterday's whole day instead of as a percentage.
  if (range === 'today') return <span className="pr-trend">Yesterday {fmt(prev)}</span>;
  const span = `previous ${RANGE_LABEL[range].toLowerCase()}`;
  if (pct == null) return <span className="pr-trend">{cur > 0 ? `New, nothing in ${span}` : `Nothing in ${span}`}</span>;
  const dir = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
  return <span className="pr-trend" data-dir={dir}><span aria-hidden>{dir === 'up' ? '↑' : dir === 'down' ? '↓' : '→'}</span>{pct > 0 ? '+' : ''}{pct}% vs {span}</span>;
}

function DayBars({ buckets, unit, label }: { buckets: Bucket[]; unit: 'hour' | 'day'; label: string }) {
  const armed = useArmed();
  const max = Math.max(1, ...buckets.map((b) => b.ms));
  const fmt = (t: number) => new Date(t).toLocaleString([], unit === 'hour' ? { hour: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' });
  return (
    <div className="pr-bars" role="img" aria-label={label}>
      {buckets.map((b, i) => (
        <span key={b.from} className="pr-bar" data-last={i === buckets.length - 1 || undefined} title={`${fmt(b.from)}: ${fmtDuration(b.ms)}`}>
          <i style={{ height: armed ? `${Math.max(b.ms > 0 ? 6 : 0, (b.ms / max) * 100)}%` : '0%' }} />
        </span>
      ))}
    </div>
  );
}

export function ProductivityWidget({ state, usage, now, range }: { state: State; usage: UsageResponse | null; now: number; range: UsageRange }) {
  const p = useProductivity(state, usage, range, now);
  const slot = useRangeSlot();
  const count = (n: number) => String(Math.round(n));
  const stats: { key: string; label: string; value: number; fmt: (n: number) => string; prev: number; info: string }[] = [
    { key: 'time', label: 'Active time', value: p.cur.ms, fmt: fmtDuration, prev: p.prev.ms, info: 'Time chats spent working: the gaps between the events of a chat, with a pause over 5 minutes counted as 5. Subagents running in parallel are not added on top.' },
    { key: 'finished', label: 'Chats finished', value: p.cur.finished, fmt: count, prev: p.prev.finished, info: 'Chats whose last activity fell in this range and that are not running or waiting on you.' },
    { key: 'agents', label: 'Agents run', value: p.cur.agents, fmt: count, prev: p.prev.agents, info: 'Chats that did work in this range plus the subagents they started.' },
  ];
  return (
    <section className="hm-section dg-panel pr" id="pr-panel" aria-labelledby="pr-h">
      <div className="hm-section-head dg-panel-head">
        <span className="dg-title"><h2 id="pr-h">Productivity, {RANGE_LABEL[range].toLowerCase()}</h2><Info text="Counted from the chats Canopy has seen on your PCs. Each number is compared with the same stretch just before it." label="About Productivity" /></span>
        {slot && <span className="hm-section-meta dg-panel-meta">{slot}</span>}
      </div>
      <div className="pr-grid">
        {stats.map((s) => (
          <div key={s.key} className="pr-card" data-stat={s.key} role="group" aria-label={`${s.label}: ${s.fmt(s.value)}`}>
            <p className="hm-label">{s.label}<Info text={s.info} label={`About ${s.label}`} /></p>
            <div className="pr-num"><CountUp value={s.value} format={s.fmt} /></div>
            <Trend cur={s.value} prev={s.prev} range={range} fmt={s.fmt} />
            {s.key === 'time' && <DayBars buckets={p.buckets} unit={p.bucketUnit} label={`Active time per ${p.bucketUnit}, ${RANGE_LABEL[range]}`} />}
          </div>
        ))}
        <TopProject top={p.byProject[0]} />
      </div>
    </section>
  );
}

function TopProject({ top }: { top: Slice | undefined }) {
  return (
    <div className="pr-card" data-stat="top" role="group" aria-label={`Top project: ${top?.name ?? 'none'}`}>
      <p className="hm-label">Top project<Info text="The project with the most working time in this range." label="About Top project" /></p>
      <div className="pr-top" title={top?.name}>{top ? <i className="tp-dot" style={{ background: sliceColor(top, 0) }} aria-hidden /> : null}{top?.name ?? 'None yet'}</div>
      <span className="pr-trend">{top ? `${Math.round(top.share * 100)}% of the time, ${fmtDuration(top.ms)}` : 'No chat time in this range'}</span>
    </div>
  );
}

/** Opens the chat list filtered to a project. The sidebar reads the filter from the address, as it does after a reload. */
export function openProjectChats(id: string) {
  history.pushState(null, '', `?view=chats&project=${encodeURIComponent(id)}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function RankRows({ rows, kind, hot, setHot, total }: { rows: Slice[]; kind: 'project' | 'topic'; hot: string | null; setHot: (k: string | null) => void; total: number }) {
  const armed = useArmed();
  const top = rows[0]?.ms || 1;
  return (
    <ol className="tp-list" aria-label={kind === 'project' ? 'Time by project' : 'Time by topic'}>
      {rows.map((r, i) => {
        const key = `${kind}:${r.id ?? r.name}`;
        const color = kind === 'project' ? sliceColor(r, i) : 'var(--accent-fill)';
        const open = kind === 'project' && r.id !== null;
        const body = (
          <>
            <span className="tp-name"><i className="tp-dot" style={{ background: color }} aria-hidden />{r.name}</span>
            <span className="tp-track" aria-hidden><i className="tp-fill" style={{ width: armed ? `${Math.max(2, (r.ms / top) * 100)}%` : '0%', background: color }} /></span>
            <span className="tp-time dg-num">{fmtDuration(r.ms)}</span>
            <span className="tp-pct dg-num">{Math.round((total ? r.ms / total : 0) * 100)}%</span>
          </>
        );
        const tipId = `tp-tip-${kind}-${i}`;
        return (
          <li key={key} className="tp-item" data-hot={hot === key || undefined} onMouseEnter={() => setHot(key)} onMouseLeave={() => setHot(null)}>
            {open
              ? <button type="button" className="tp-row" data-project={r.id!} aria-describedby={tipId} onFocus={() => setHot(key)} onBlur={() => setHot(null)} onClick={() => openProjectChats(r.id!)}>{body}</button>
              : <div className="tp-row tp-static" tabIndex={0} aria-describedby={tipId} onFocus={() => setHot(key)} onBlur={() => setHot(null)}>{body}</div>}
            <span id={tipId} role="tooltip" className="tp-pop">
              <b>{r.name}</b>
              <span>{fmtDuration(r.ms)} across {r.chats} chat{r.chats === 1 ? '' : 's'}</span>
              <span>{fmtTokens(Math.round(r.tokens))} tokens, about {fmtCost(r.cost)}</span>
              {open && <span className="tp-pop-hint">Click to show these chats</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function TimeByProjectWidget({ state, usage, now, range }: { state: State; usage: UsageResponse | null; now: number; range: UsageRange }) {
  const p = useProductivity(state, usage, range, now);
  const [hot, setHot] = useState<string | null>(null);
  const armed = useArmed();
  const total = p.cur.ms;
  return (
    <Panel id="tp-h" title={`Where your time went, ${RANGE_LABEL[range].toLowerCase()}`} meta={total > 0 ? <span className="tp-total dg-num">{fmtDuration(total)}</span> : undefined}
      info="Working time per project and per topic. A chat belongs to a project when it runs on the project's PC inside its folder. A topic is the folder a chat works in, with worktree folders counted under their repo. Tokens and cost are spread over the range by working time.">
      {total <= 0 ? <p className="hm-empty">No chat time in this range yet</p> : (
        <div className="tp">
          <div className="tp-stack" role="img" aria-label={`Share of time by project: ${p.byProject.map((s) => `${s.name} ${Math.round(s.share * 100)}%`).join(', ')}`}>
            {p.byProject.map((s, i) => (
              <i key={s.id ?? s.name} className="tp-seg" data-dim={hot && hot !== `project:${s.id ?? s.name}` ? true : undefined}
                style={{ flexGrow: armed ? s.ms : 0, background: sliceColor(s, i) }} />
            ))}
          </div>
          <div className="tp-cols">
            <div><h3 className="tp-sub">By project</h3><RankRows rows={p.byProject} kind="project" hot={hot} setHot={setHot} total={total} /></div>
            <div><h3 className="tp-sub">By topic</h3><RankRows rows={p.byTopic} kind="topic" hot={hot} setHot={setHot} total={total} /></div>
          </div>
        </div>
      )}
    </Panel>
  );
}
