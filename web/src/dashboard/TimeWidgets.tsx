import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { State } from '../shared';
import { colorOf, SWATCHES, useProjects } from '../projects/projects';
import { fmtCost, fmtTokens } from '../components/homeParts';
import { Info } from './Info';
import { Panel } from './UsageWidgets';
import { CountUp, useArmed } from './CountUp';
import { factsProductivity, fmtDuration, pctChange, productivity, type ProjectRef, type SeriesPoint, type Slice, type StatKey } from './timeByProject';
import { RANGE_LABEL, type UsageRange } from './usageMath';
import type { UsageResponse } from './usageTypes';
import { refreshUsage } from './useUsage';
import { refreshFacts, type Facts } from './facts';
import { isWorking } from '../numbers';
import { useRangeLabel, useRangeSlot } from './rangeSlot';

const NEUTRAL = 'var(--text-3)';
const sliceColor = (s: Slice, i: number) => (s.id === null ? NEUTRAL : colorOf(s.color) ?? SWATCHES[(i % (SWATCHES.length - 1)) + 1].hex);
const count = (n: number) => String(Math.round(n));
const minutesAsMs = (m: number) => m * 60_000;

type WidgetProps = { state: State; usage: UsageResponse | null; now: number; range: UsageRange; facts?: Facts | null };

/** While a chat works, read the data again every 10 seconds instead of every 30. Returns the clock in five second steps. */
function useBusyRefresh(state: State, now: number, refresh: () => Promise<void>) {
  const tick = Math.floor(now / 5000) * 5000;
  const busy = Object.values(state.sessions).some((s) => isWorking(s, tick));
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void refresh(), 10_000);
    return () => clearInterval(t);
  }, [busy, refresh]);
  return tick;
}

function useProductivity(state: State, usage: UsageResponse | null, range: UsageRange, now: number) {
  const { projects, local } = useProjects();
  const refs: ProjectRef[] = useMemo(() => projects.map((p) => ({ id: p.id, name: p.name, host: p.host, folder: p.folder, folders: p.folders, color: p.color, archived: p.archived })), [projects]);
  // The clock ticks every second; a five second step keeps the live numbers moving without recomputing every frame.
  const tick = useBusyRefresh(state, now, refreshUsage);
  const days = usage?.days;
  return useMemo(() => productivity({ usage: days ?? [], sessions: state.sessions, local, projects: refs }, range, tick), [days, state.sessions, local, refs, range, tick]);
}

/** "+12% vs previous 7 days" with an arrow, or a plain label when there is no earlier period. */
function Trend({ cur, prev, range, fmt }: { cur: number; prev: number; range: UsageRange; fmt: (n: number) => string }) {
  if (range === 'all') return null;
  const pct = pctChange(cur, prev);
  // Today is only part of a day, so it is set beside yesterday's whole day instead of as a percentage.
  if (range === 'today') return <span className="pr-trend">Yesterday {fmt(prev)}</span>;
  const span = `previous ${RANGE_LABEL[range].toLowerCase()}`;
  if (pct == null) return <span className="pr-trend">{cur > 0 ? `New, nothing in ${span}` : `Nothing in ${span}`}</span>;
  const dir = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
  return <span className="pr-trend" data-dir={dir}><span aria-hidden>{dir === 'up' ? '↑' : dir === 'down' ? '↓' : '→'}</span>{pct > 0 ? '+' : ''}{pct}% vs {span}</span>;
}

type BarPoint = { key: string; label: string; value: number };

/** Thin bars, one per point. Hover a bar for its value. */
function Bars({ points, fmt, label }: { points: BarPoint[]; fmt: (n: number) => string; label: string }) {
  const armed = useArmed();
  const max = Math.max(1, ...points.map((b) => b.value));
  return (
    <div className="pr-bars" role="img" aria-label={label}>
      {points.map((b, i) => (
        <span key={b.key} className="pr-bar" data-last={i === points.length - 1 || undefined} title={`${b.label}: ${fmt(b.value)}`}>
          <i style={{ height: armed ? `${Math.max(b.value > 0 ? 6 : 0, (b.value / max) * 100)}%` : '0%' }} />
        </span>
      ))}
    </div>
  );
}

const shortDay = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
};
const seriesPoints = (series: SeriesPoint[], scale = 1): BarPoint[] => series.map((x) => ({ key: x.day, label: shortDay(x.day), value: x.value * scale }));

type Stat = { key: string; series?: StatKey; label: string; value: number; fmt: (n: number) => string; prev: number | null; info: string };

function StatCards({ stats, range, top, bars, noPrev }: { stats: Stat[]; range: UsageRange; top: Slice | undefined; bars: (s: Stat) => ReactNode; noPrev: string }) {
  return (
    <div className="pr-grid">
      {stats.map((s) => (
        <div key={s.key} className="pr-card" data-stat={s.key} role="group" aria-label={`${s.label}: ${s.fmt(s.value)}`}>
          <p className="hm-label">{s.label}<Info text={s.info} label={`About ${s.label}`} /></p>
          <div className="pr-num"><CountUp value={s.value} format={s.fmt} /></div>
          {s.prev == null ? (noPrev ? <span className="pr-trend">{noPrev}</span> : null) : <Trend cur={s.value} prev={s.prev} range={range} fmt={s.fmt} />}
          {bars(s)}
        </div>
      ))}
      <TopProject top={top} />
    </div>
  );
}

function ProductivityShell({ range, children }: { range: UsageRange; children: ReactNode }) {
  const slot = useRangeSlot();
  const label = useRangeLabel(range);
  return (
    <section className="hm-section dg-panel pr" id="pr-panel" aria-labelledby="pr-h">
      <div className="hm-section-head dg-panel-head">
        <span className="dg-title"><h2 id="pr-h">Productivity, {label}</h2><Info text="Counted from the chats Canopy has seen on your PCs. Each number is compared with the same stretch just before it." label="About Productivity" /></span>
        {slot && <span className="hm-section-meta dg-panel-meta">{slot}</span>}
      </div>
      {children}
    </section>
  );
}

export function ProductivityWidget(props: WidgetProps) {
  return props.facts ? <FactsProductivityWidget {...props} facts={props.facts} /> : <UsageProductivityWidget {...props} />;
}

function FactsProductivityWidget({ state, now, range, facts }: WidgetProps & { facts: Facts }) {
  const tick = useBusyRefresh(state, now, refreshFacts);
  const runningKey = Object.values(state.sessions).filter((s) => s.status === 'waiting' || isWorking(s, tick)).map((s) => s.session_id).sort().join(',');
  const p = useMemo(() => factsProductivity(facts, range, tick, new Set(runningKey ? runningKey.split(',') : [])), [facts, range, tick, runningKey]);
  const prev = p.prev;
  const stats: Stat[] = [
    { key: 'time', series: 'active', label: 'Active time', value: minutesAsMs(p.cur.activeMin), fmt: fmtDuration, prev: prev && minutesAsMs(prev.activeMin),
      info: 'Wall-clock time with at least one chat working. Chats that run side by side count once.' },
    { key: 'agentTime', series: 'agent', label: 'Agent time', value: minutesAsMs(p.cur.agentMin), fmt: fmtDuration, prev: prev && minutesAsMs(prev.agentMin),
      info: 'Sum of chats: working minutes of every chat added together, so parallel chats add up. Higher than active time when chats run in parallel.' },
    { key: 'finished', series: 'finished', label: 'Chats finished', value: p.cur.finished, fmt: count, prev: prev && prev.finished,
      info: 'Chats that worked in this range and are not running or waiting on you. The chart shows chats with activity per day.' },
    { key: 'agents', series: 'agents', label: 'Agents run', value: p.cur.agents, fmt: count, prev: prev && prev.agents,
      info: 'Subagents the chats started and that returned a result. The chart shows runs per day.' },
  ];
  return (
    <ProductivityShell range={range}>
      <StatCards stats={stats} range={range} top={p.byProject[0]} noPrev=""
        bars={(s) => {
          const time = s.series === 'active' || s.series === 'agent';
          return <Bars points={seriesPoints(p.series[s.series!], time ? 60_000 : 1)} fmt={time ? fmtDuration : count} label={`${s.label} per day`} />;
        }} />
    </ProductivityShell>
  );
}

function UsageProductivityWidget({ state, usage, now, range }: WidgetProps) {
  const p = useProductivity(state, usage, range, now);
  const stats: Stat[] = [
    { key: 'time', label: 'Active time', value: p.cur.ms, fmt: fmtDuration, prev: p.prev.ms, info: 'Time chats spent working: the gaps between the events of a chat, with a pause over 5 minutes counted as 5. Subagents running in parallel are not added on top.' },
    { key: 'finished', label: 'Chats finished', value: p.cur.finished, fmt: count, prev: p.prev.finished, info: 'Chats whose last activity fell in this range and that are not running or waiting on you.' },
    { key: 'agents', label: 'Agents run', value: p.cur.agents, fmt: count, prev: p.prev.agents, info: 'Chats that did work in this range plus the subagents they started.' },
  ];
  const when = (t: number) => new Date(t).toLocaleString([], p.bucketUnit === 'hour' ? { hour: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' });
  return (
    <ProductivityShell range={range}>
      <StatCards stats={stats} range={range} top={p.byProject[0]} noPrev=""
        bars={(s) => s.key === 'time'
          ? <Bars points={p.buckets.map((b) => ({ key: String(b.from), label: when(b.from), value: b.ms }))} fmt={fmtDuration} label={`Active time per ${p.bucketUnit}, ${RANGE_LABEL[range]}`} />
          : null} />
    </ProductivityShell>
  );
}

function TopProject({ top }: { top: Slice | undefined }) {
  return (
    <div className="pr-card" data-stat="top" role="group" aria-label={`Top project: ${top?.name ?? 'none'}`}>
      <p className="hm-label">Top project<Info text="The project with the most chat time in this range." label="About Top project" /></p>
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

function RankRows({ rows, kind, hot, setHot, total, link }: { rows: Slice[]; kind: 'project' | 'topic'; hot: string | null; setHot: (k: string | null) => void; total: number; link: boolean }) {
  const armed = useArmed();
  const top = rows[0]?.ms || 1;
  return (
    <ol className="tp-list" aria-label={kind === 'project' ? (link ? 'Time by project' : 'Chat time by project') : (link ? 'Time by topic' : 'Chat time by folder')}>
      {rows.map((r, i) => {
        const key = `${kind}:${r.id ?? r.name}`;
        const color = kind === 'project' ? sliceColor(r, i) : 'var(--accent-fill)';
        const open = link && kind === 'project' && r.id !== null;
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
              <span>{fmtTokens(Math.round(r.tokens))} input and output tokens, {r.subscription ? 'subscription, no price' : `about ${fmtCost(r.cost)}`}</span>
              {open && <span className="tp-pop-hint">Click to show these chats</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function TimePanel({ range, meta, info, projects, topics, link, total }: {
  range: UsageRange; meta: ReactNode; info: string; projects: Slice[]; topics: Slice[]; link: boolean; total: number;
}) {
  const [hot, setHot] = useState<string | null>(null);
  const armed = useArmed();
  const label = useRangeLabel(range);
  return (
    <Panel id="tp-h" title={`Where your time went, ${label}`} meta={meta} info={info}>
      {total <= 0 ? <p className="hm-empty">No chat time in this range yet</p> : (
        <div className="tp">
          <div className="tp-stack" role="img" aria-label={`Share of time by project: ${projects.map((s) => `${s.name} ${Math.round(s.share * 100)}%`).join(', ')}`}>
            {projects.map((s, i) => (
              <i key={s.id ?? s.name} className="tp-seg" data-dim={hot && hot !== `project:${s.id ?? s.name}` ? true : undefined}
                style={{ flexGrow: armed ? s.ms : 0, background: sliceColor(s, i) }} />
            ))}
          </div>
          <div className="tp-cols">
            <div><h3 className="tp-sub">By project{!link && <span className="tp-cap"> (chat time)</span>}</h3><RankRows rows={projects} kind="project" hot={hot} setHot={setHot} total={total} link={link} /></div>
            <div><h3 className="tp-sub">{link ? 'By topic' : 'By folder'}{!link && <span className="tp-cap"> (chat time)</span>}</h3><RankRows rows={topics} kind="topic" hot={hot} setHot={setHot} total={total} link={false} /></div>
          </div>
        </div>
      )}
    </Panel>
  );
}

export function TimeByProjectWidget(props: WidgetProps) {
  return props.facts ? <FactsTimeByProject {...props} facts={props.facts} /> : <UsageTimeByProject {...props} />;
}

function FactsTimeByProject({ state, now, range, facts }: WidgetProps & { facts: Facts }) {
  const tick = useBusyRefresh(state, now, refreshFacts);
  const p = useMemo(() => factsProductivity(facts, range, tick), [facts, range, tick]);
  const total = p.cur.agentMin * 60_000;
  const meta = total > 0
    ? <span className="tp-total dg-num" title="Active time is wall clock. Chat time adds every chat together, so it can be higher." aria-label={`${fmtDuration(total)} chat time, ${fmtDuration(p.cur.activeMin * 60_000)} active`}>{fmtDuration(total)} chat time, {fmtDuration(p.cur.activeMin * 60_000)} active</span>
    : undefined;
  return (
    <TimePanel range={range} meta={meta} total={total} projects={p.byProject} topics={p.byFolder} link={false}
      info="Chat time per project and per folder. The project is the repo or area the chat read and edited most, so a chat started in the vault that edits Canopy counts for Canopy. Chats that run in parallel add up, so chat time can be higher than the active time on the clock. Tokens are input and output only; cost is estimated." />
  );
}

function UsageTimeByProject({ state, usage, now, range }: WidgetProps) {
  const p = useProductivity(state, usage, range, now);
  const total = p.cur.ms;
  return (
    <TimePanel range={range} meta={total > 0 ? <span className="tp-total dg-num">{fmtDuration(total)}</span> : undefined} total={total} projects={p.byProject} topics={p.byTopic} link
      info="Working time per project and per topic. A chat belongs to a project when it runs on the project's PC inside its folder. A topic is the folder a chat works in, with worktree folders counted under their repo. Tokens and cost are spread over the range by working time." />
  );
}
