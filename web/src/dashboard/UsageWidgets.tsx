import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

// recharts loads in its own chunk, after the block graph and tiles have painted.
const CostByDayChart = lazy(() => import('./CostChart').then((m) => ({ default: m.CostByDayChart })));
import { BlockGraph } from './BlockGraph';
import { AgentOutcomes, costText, FolderList, LiveStrip, ModelBars, ModelTable, modelLabel, Sparkline } from './UsageCharts';
import { fmtCost, fmtTokens } from '../components/homeParts';
import { agentRows, bucketSeries, dailySeries, dayKey, fmtMinutes, grainFor, dayValues, folderRows, homeRelative, inRange, modelRows, periodChange, RANGE_LABEL, streaks, totals, type UsageRange } from './usageMath';
import type { RepoGraph, ReposResponse, UsageDay, UsageResponse } from './usageTypes';
import { useRangeLabel, useRangeSlot } from './rangeSlot';
import { BarsSkeleton, BlockGraphSkeleton, HeatmapSkeleton, RowsSkeleton, TileSkeleton } from './Skeletons';
import type { ChatResolver } from './MoreWidgets';
import { ExportCsv } from './ToolWidgets';
import { ChartBoundary } from './ChartBoundary';
import { Info } from './Info';
import { agentMinutesByDay, filterFacts, isSubscription, metricTotal, type Facts } from './facts';

const prettyDay = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
};

const COST_INFO = 'Claude 5.5 models at list prices; older Claude models use the Sonnet 5.5 price as an estimate. Codex and Cursor models run on subscription plans and show as subscription, not $0.';
const SCANNING_INFO = 'Still reading usage history. These numbers will grow.';

export function Panel({ id, title, meta, children, scanning, info }: { id: string; title: string; meta?: ReactNode; children: ReactNode; scanning?: boolean; info?: string }) {
  const range = useRangeSlot();
  return (
    <section className="hm-section dg-panel" id={`${id}-panel`} aria-labelledby={id}>
      <div className="hm-section-head dg-panel-head">
        <span className="dg-title"><h2 id={id}>{title}</h2>{(info || scanning) && <Info text={[info, scanning ? SCANNING_INFO : ''].filter(Boolean).join(' ')} label={`About ${title}`} />}</span>
        {(meta || range || scanning) && <span className="hm-section-meta dg-panel-meta">{scanning && <span className="dg-scanning" role="status">Updating</span>}{meta}{range}</span>}
      </div>
      {children}
    </section>
  );
}

const SKELETONS = { graph: () => <BlockGraphSkeleton />, bars: () => <BarsSkeleton />, rows: (n: number) => <RowsSkeleton rows={n} />, chats: (n: number) => <RowsSkeleton rows={n} twoLine />, heat: () => <HeatmapSkeleton />, tile: () => <TileSkeleton /> };

/** A skeleton while history loads or the first scan runs, then a plain message when the widget has nothing to show. */
export function Pending({ usage, empty = 'No usage in this range', kind = 'rows', rows = 6 }: { usage: UsageResponse | null; empty?: string; kind?: keyof typeof SKELETONS; rows?: number }) {
  if (!usage || usage.scanning) return SKELETONS[kind](rows);
  // A data set's converted usage carries no sources; only a scan that found no files means no history.
  const none = usage.sources.length > 0 && usage.sources.every(x => x.files === 0);
  return <p className="hm-empty dg-pending">{none ? 'No agent history on this computer yet' : empty}</p>;
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <span className="dg-seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'is-on' : ''} onClick={() => onChange(v)}>{text}</button>
      ))}
    </span>
  );
}

function DayDetail({ day, model, onClose, resolve, onOpen }: { day: UsageDay; model: string; onClose: () => void; resolve: ChatResolver; onOpen: (key: string) => void }) {
  const models = Object.entries(day.byModel).filter(([m]) => !model || m === model).sort((a, b) => b[1].tokens - a[1].tokens);
  const headRef = useRef<HTMLElement>(null);
  useEffect(() => { headRef.current?.focus(); }, [day.day]);
  const folders = folderRows([day], 4).map((r): [string, { tokens: number }] => [r.path, r]);
  const chats = Object.entries(day.bySession ?? {}).filter(([, x]) => !x.old).sort((a, b) => b[1].cost - a[1].cost || b[1].tokens - a[1].tokens).slice(0, 6);
  const cost = models.reduce((s, [, x]) => s + x.cost, 0), tokens = models.reduce((s, [, x]) => s + x.tokens, 0);
  const tail = (p: string) => p.split(/[\\/]+/).filter(Boolean).slice(-2).join('/');
  return (
    <div className="dg-day" role="region" aria-label={`Usage on ${prettyDay(day.day)}`} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <div className="dg-day-head">
        <b ref={headRef} tabIndex={-1}>{prettyDay(day.day)}</b>
        <span>{fmtTokens(tokens)} tokens (excl. cache reads), {models.length && models.every(([m]) => isSubscription(m)) ? 'subscription' : fmtCost(cost)}, {fmtMinutes(day.activeMinutes)} of agent time</span>
        <button type="button" className="dg-link" onClick={onClose}>Close</button>
      </div>
      <div className="dg-day-cols">
        <div><h3>{model ? `${modelLabel(model)} only` : 'Models'}</h3>{models.map(([m, x]) => <div key={m} className="dg-day-row"><span>{modelLabel(m)}</span><b>{fmtTokens(x.tokens)}</b><b>{costText(m, x.cost)}</b></div>)}</div>
        <div><h3>{model ? 'Folders, all models' : 'Folders'}</h3>{folders.map(([f, x]) => <div key={f} className="dg-day-row" title={f}><span>{tail(f)}</span><b>{fmtTokens(x.tokens)}</b></div>)}</div>
        <div><h3>{model ? 'Chats, all models' : 'Chats'}</h3>{chats.length ? chats.map(([id, x]) => {
          const chat = resolve(id);
          const label = chat?.title ?? `${x.engine === 'codex' ? 'Codex' : 'Claude'} chat in ${tail(x.folder)}`;
          return chat
            ? <button key={id} type="button" className="dg-day-row dg-day-open" onClick={() => onOpen(chat.key)} title={`Open ${label}`}><span>{label}</span><b>{x.engine === 'codex' ? 'subscription' : fmtCost(x.cost)}</b></button>
            : <div key={id} className="dg-day-row" title={label}><span>{label}</span><b>{x.engine === 'codex' ? 'subscription' : fmtCost(x.cost)}</b></div>;
        }) : <p className="hm-empty">No chat detail for this day</p>}</div>
      </div>
    </div>
  );
}

const sourcesLine = (u: UsageResponse) => {
  const parts = u.sources.filter(x => x.files > 0).map(x => `${x.files.toLocaleString()} ${x.engine === 'codex' ? 'Codex session' : 'Claude Code transcript'}${x.files === 1 ? '' : 's'}`);
  return `Read from ${parts.join(' and ')} on this computer${u.scanning ? ', still scanning' : ''}. Nothing leaves this machine.`;
};

/** First run on a machine with no agent history yet. */
function NoSources() {
  return (
    <div className="hm-empty dg-pending" style={{ flexDirection: 'column', gap: 6 }}>
      <b style={{ color: 'var(--text)', fontWeight: 500 }}>No agent history on this computer yet</b>
      <span>Run a chat to start<Info text="Canopy reads Claude Code transcripts from ~/.claude/projects and Codex sessions from ~/.codex/sessions. Run a chat in either, or point Canopy elsewhere with the CLAUDE_CONFIG_DIR or CODEX_HOME environment variables." label="Where Canopy looks for history" /></span>
    </div>
  );
}

export function UsageGraphWidget({ usage, now, resolve, onOpen }: { usage: UsageResponse | null; now: number; resolve: ChatResolver; onOpen: (key: string) => void }) {
  const [metric, setMetric] = useState<'tokens' | 'cost'>('tokens');
  const [picked, setPicked] = useState<string | null>(null);
  const closeDay = () => {
    setPicked(null);
    requestAnimationFrame(() => document.querySelector<SVGElement>('#dg-usage-panel .dg-bg-svg')?.focus());
  };
  const [model, setModel] = useState<string>('');
  const days = useMemo(() => inRange(usage?.days ?? [], 'year', now), [usage, now]);
  const models = useMemo(() => modelRows(days), [days]);
  const values = useMemo(() => dayValues(days, metric, model || null), [days, metric, model]);
  const byDay = useMemo(() => new Map(days.map(d => [d.day, d])), [days]);
  const fmt = metric === 'cost' ? fmtCost : fmtTokens;
  const sum = Object.values(values).reduce((a, b) => a + b, 0);
  const busiest = Object.entries(values).sort((a, b) => b[1] - a[1])[0];
  const run = streaks(values, now);
  const active = Object.keys(values).length;

  const detail = (day: string) => {
    const d = byDay.get(day);
    if (!d) return null;
    const rows = Object.entries(d.byModel).filter(([m]) => !model || m === model).sort((a, b) => b[1][metric] - a[1][metric]).slice(0, 4);
    return (
      <div className="dg-detail">
        {rows.map(([m, x]) => <div key={m}><span>{modelLabel(m)}</span><b>{fmt(x[metric])}</b></div>)}
        {d.activeMinutes > 0 && <div className="dg-detail-sub"><span>Agent time</span><b>{fmtMinutes(d.activeMinutes)}</b></div>}
      </div>
    );
  };

  return (
    <Panel id="dg-usage" title="Usage" info={usage && usage.sources.some(x => x.files > 0) ? sourcesLine(usage) : undefined} scanning={Boolean(usage?.scanning && days.length)} meta={
      <span className="dg-controls">
        <select className="hm-dash-range" aria-label="Model filter" value={model} onChange={e => setModel(e.target.value)}>
          <option value="">All models</option>
          {models.map(r => <option key={r.model} value={r.model}>{modelLabel(r.model)}</option>)}
        </select>
        <Seg label="Shade by" value={metric} onChange={setMetric} options={[['tokens', 'Tokens'], ['cost', 'Cost']]} />
      </span>
    }>
      {days.length === 0 ? (usage && !usage.scanning && usage.sources.length > 0 && usage.sources.every(x => x.files === 0) ? <NoSources /> : <Pending usage={usage} kind="graph" />) : (
        <BlockGraph values={values} end={dayKey(now)} format={fmt} label={`${metric === 'cost' ? 'Estimated cost' : 'Tokens, excl. cache reads,'} per day, past year. Press Enter or click a day for detail.`} detail={detail}
          onSelect={(day) => setPicked(day === picked ? null : day)}
          summary={
            <span className="dg-summary">
              <span title="Past year; tokens exclude cache reads"><b>{fmt(sum)}</b> {metric === 'cost' ? 'estimated' : 'tokens'}</span>
              <span><b>{active}</b> active day{active === 1 ? '' : 's'}</span>
              {busiest && <span>Busiest <b>{prettyDay(busiest[0])}</b>, {fmt(busiest[1])}</span>}
              <span title="Consecutive days with any agent usage">Streak <b>{run.current}</b>d, best <b>{run.longest}</b>d</span>
            </span>
          } />
      )}
            {picked && byDay.get(picked) && <DayDetail day={byDay.get(picked)!} model={model} onClose={closeDay} resolve={resolve} onOpen={onOpen} />}
    </Panel>
  );
}

type Commit = { hash: string; author: string; time: string; subject: string; repo: string };

/** Commits on one day: one repo, or every repo that has commits that day. */
function RepoDay({ day, repos, onClose }: { day: string; repos: RepoGraph[]; onClose: () => void }) {
  const [commits, setCommits] = useState<Commit[] | null>(null);
  const [failed, setFailed] = useState(false);
  const headRef = useRef<HTMLElement>(null);
  const key = repos.map(r => r.path).join('|');
  // Refetch when the polled counts for this day change, so an open list stays current.
  const expected = repos.reduce((n, r) => n + (r.days[day] ?? 0), 0);
  useEffect(() => {
    let live = true;
    setCommits(null); setFailed(false);
    Promise.all(repos.filter(r => (r.days[day] ?? 0) > 0).map(r =>
      fetch(`api/repos/day?path=${encodeURIComponent(r.path)}&day=${day}`)
        .then(x => { if (!x.ok) throw new Error(String(x.status)); return x.json(); })
        .then((x: { commits?: Omit<Commit, 'repo'>[]; error?: string }) => {
          if (x.error) throw new Error(x.error);
          return (x.commits ?? []).map(c => ({ ...c, repo: r.name }));
        })))
      .then(lists => { if (live) setCommits(lists.flat().sort((a, b) => b.time.localeCompare(a.time))); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [day, key, expected]);
  useEffect(() => { headRef.current?.focus(); }, [day]);
  const many = repos.length > 1;
  return (
    <div className="dg-day" role="region" aria-label={`Commits on ${prettyDay(day)}`} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <div className="dg-day-head">
        <b ref={headRef} tabIndex={-1}>{prettyDay(day)}</b>
        <span>{commits ? `${commits.length < expected ? `Latest ${commits.length} of ${expected}` : commits.length} commit${expected === 1 ? '' : 's'}${many ? '' : ` in ${repos[0]?.name}`}` : failed ? 'Could not read git history' : 'Reading git history...'}</span>
        <button type="button" className="dg-link" onClick={onClose}>Close</button>
      </div>
      {commits && commits.length > 0 && (
        <ol className="dg-commits" tabIndex={0} aria-label={`Commits on ${prettyDay(day)}`}>
          {commits.map(c => (
            <li key={`${c.repo}-${c.hash}`} className="dg-commit">
              <span className="dg-commit-time">{c.time}</span>
              {many && <span className="dg-commit-repo">{c.repo}</span>}
              <span className="dg-commit-subject" title={c.subject}>{c.subject}</span>
              <span className="dg-commit-hash" title={c.author}>{c.hash}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** One row of 53 weekly squares, newest on the right: a compact year for one repo. */
function WeekStrip({ days, now, label }: { days: Record<string, number>; now: number; label: string }) {
  const weeks = useMemo(() => {
    const today = dayKey(now);
    const d = new Date(now);
    const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay() + 6);
    const out: { start: string; n: number }[] = [];
    for (let w = 52; w >= 0; w--) {
      let n = 0;
      const first = new Date(end.getFullYear(), end.getMonth(), end.getDate() - w * 7 - 6);
      for (let i = 0; i < 7; i++) {
        const key = dayKey(new Date(first.getFullYear(), first.getMonth(), first.getDate() + i).getTime());
        if (key <= today) n += days[key] ?? 0; // the daily calendar stops at today, so the strip does too
      }
      out.push({ start: dayKey(first.getTime()), n });
    }
    return out;
  }, [days, now]);
  const max = Math.max(1, ...weeks.map(w => w.n));
  const level = (n: number) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)));
  const active = weeks.filter(w => w.n > 0).length;
  const busiest = weeks.reduce((b, w) => (w.n > b.n ? w : b), weeks[0]);
  const spoken = `${label}: ${active} active week${active === 1 ? '' : 's'}${busiest?.n ? `, busiest the week of ${prettyDay(busiest.start)} with ${busiest.n}` : ''}`;
  return (
    <svg className="dg-week-strip" role="img" aria-label={spoken} viewBox={`0 0 ${53 * 12} 12`} preserveAspectRatio="none">
      {weeks.map((w, i) => (
        <rect key={w.start} x={i * 12} y={0} width={10} height={12} rx={2} className={`dg-wk dg-wk-${level(w.n)}`}>
          <title>{`Week of ${prettyDay(w.start)}: ${w.n} commit${w.n === 1 ? '' : 's'}`}</title>
        </rect>
      ))}
    </svg>
  );
}

export function RepoGraphsWidget({ repos, now, tall = false }: { repos: ReposResponse | null; now: number; tall?: boolean }) {
  const [all, setAll] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<{ day: string; path: string | null } | null>(null);
  const pick = (path: string | null) => (day: string) => setPicked(p => (p?.day === day && p.path === path ? null : { day, path }));
  // Closing returns focus to the graph that opened the list.
  const close = (path: string | null) => {
    setPicked(null);
    requestAnimationFrame(() => document.querySelector<SVGElement>(`[data-repo-row="${CSS.escape(path ?? 'all')}"] .dg-bg-svg`)?.focus());
  };
  const list = repos?.repos.filter(r => r.total > 0) ?? [];
  const combined = useMemo(() => {
    const out: Record<string, number> = {};
    for (const r of list) for (const [d, n] of Object.entries(r.days)) out[d] = (out[d] ?? 0) + n;
    return out;
  }, [list]);
  const commits = (n: number) => `${n} commit${n === 1 ? '' : 's'}`;
  const fold = tall ? 24 : 12;
  const shown = all ? list : list.slice(0, fold);
  const total = list.reduce((s, r) => s + r.total, 0);
  return (
    <Panel id="dg-repos" title="Commits" meta={repos && list.length > 1 ? `${commits(total)} in ${list.length} repos` : undefined}>
      {!repos ? <div className="dg-repo-list">{[0, 1, 2].map(i => <div key={i} className="dg-repo-row"><div className="dg-repo-name" /><BlockGraphSkeleton compact /></div>)}</div> : list.length === 0 ? <p className="hm-empty">No commits found in the folders your chats used</p> : (
        <div className="dg-repo-list">
          <div className="dg-repo-row" data-repo-row="all">
            <div className="dg-repo-name"><b>All repos</b></div>
            <BlockGraph values={combined} end={dayKey(now)} format={commits} label="Commits per day across all repos. Press Enter or click a day for its commits." compact onSelect={pick(null)} />
          </div>
          {picked?.path === null && <RepoDay day={picked.day} repos={list} onClose={() => close(null)} />}
          <ul className="dg-strips" aria-label="Commits per week in each repo">
            {shown.map(r => {
              const open = expanded.has(r.path);
              return (
                <li key={r.path} data-repo-row={r.path}>
                  <div className="dg-strip">
                    <button type="button" className="dg-strip-name" aria-expanded={open} title={`${r.path}. Show the daily calendar.`}
                      onClick={() => {
                        // Collapsing also closes that repo's day list, so focus stays on this button.
                        if (open && picked?.path === r.path) setPicked(null);
                        setExpanded(e => { const n = new Set(e); if (n.has(r.path)) n.delete(r.path); else n.add(r.path); return n; });
                      }}>
                      <b>{r.name}</b>
                    </button>
                    <WeekStrip days={r.days} now={now} label={`Commits per week in ${r.name}, past year`} />
                    <span className="dg-strip-n">{r.total.toLocaleString()}</span>
                  </div>
                  {open && <BlockGraph values={r.days} end={dayKey(now)} format={commits} label={`Commits per day in ${r.name}. Press Enter or click a day for its commits.`} compact onSelect={pick(r.path)} />}
                  {picked?.path === r.path && <div className="dg-repo-day"><RepoDay day={picked.day} repos={[r]} onClose={() => close(r.path)} /></div>}
                </li>
              );
            })}
          </ul>
          {list.length > fold && (
            <button type="button" className="dg-more" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show all ${list.length} repos`}
            </button>
          )}
        </div>
      )}
    </Panel>
  );
}

export function CostByDayWidget({ usage, now, range, win, budget, onBudget }: {
  usage: UsageResponse | null; now: number; range: UsageRange; win?: { from: string; to: string }; budget: number | null; onBudget: (v: number | null) => void;
}) {
  const [metric, setMetric] = useState<'cost' | 'tokens'>('cost');
  const rangeLabel = useRangeLabel(range);
  const [fit, setFit] = useState<'all' | 'typical'>('typical');
  const [draft, setDraft] = useState<string | null>(null);
  const daily = useMemo(() => dailySeries(usage?.days ?? [], range, now, metric, win), [usage, range, now, metric, win?.from, win?.to]);
  const grain = grainFor(daily.length);
  const series = useMemo(() => bucketSeries(daily, grain), [daily, grain]);
  const costs = useMemo(() => dailySeries(usage?.days ?? [], range, now, 'cost', win), [usage, range, now, win?.from, win?.to]);
  const over = budget ? costs.filter(d => d.value > budget).length : 0;
  const any = series.some(d => d.value > 0);
  const commit = () => {
    if (draft == null) return;
    const text = draft.replace(/[$,\s]/g, '');
    if (text && !/^\d+(\.\d+)?$/.test(text)) return; // keep the draft open until it is a plain amount
    onBudget(text ? Number(text) : null);
    setDraft(null);
  };
  return (
    <Panel id="dg-cost" info={metric === 'cost' ? COST_INFO : undefined} scanning={Boolean(usage?.scanning) && any} title={`${metric === 'cost' ? 'Cost' : 'Tokens'} per ${grain}, ${rangeLabel}`} meta={
      <span className="dg-controls">
        {draft == null ? (
          <button type="button" className="dg-link" onClick={() => setDraft(budget ? String(budget) : '')}>
            {budget ? `Budget ${fmtCost(budget)}/day${over ? `, over on ${over} day${over === 1 ? '' : 's'}` : ''}` : 'Set daily budget'}
          </button>
        ) : (
          <form className="dg-budget" onSubmit={e => { e.preventDefault(); commit(); }}>
            <label>
              <span className="sr-only">Daily budget in dollars, empty to clear</span>
              <input autoFocus inputMode="decimal" placeholder="$ per day" value={draft} onChange={e => setDraft(e.target.value)}
                aria-invalid={/^\$?\s*(\d[\d,]*(\.\d+)?)?\s*$/.test(draft) ? undefined : true}
                onBlur={commit} onKeyDown={e => { if (e.key === 'Escape') setDraft(null); }} />
            </label>
          </form>
        )}
        <Seg label="Show" value={metric} onChange={setMetric} options={[['cost', 'Cost'], ['tokens', 'Tokens']]} />
        <Seg label="Scale" value={fit} onChange={setFit} options={[['all', 'All days'], ['typical', 'Typical days']]} />
      </span>
    }>
      {any ? <ChartBoundary height={220}><Suspense fallback={<div style={{ minHeight: 248 }}><BarsSkeleton /></div>}><CostByDayChart days={series} metric={metric} budget={metric === 'cost' && grain === 'day' ? budget : null} height={220} fit={fit} grain={grain} /></Suspense></ChartBoundary> : <Pending usage={usage} kind="bars" />}
    </Panel>
  );
}

export function ModelsWidget({ usage, now, range, showCost = true }: { usage: UsageResponse | null; now: number; range: UsageRange; showCost?: boolean }) {
  const rows = useMemo(() => modelRows(inRange(usage?.days ?? [], range, now)), [usage, range, now]);
  const rangeLabel = useRangeLabel(range);
  return (
    <Panel id="dg-models" scanning={Boolean(usage?.scanning) && rows.length > 0} title={`By model, ${rangeLabel}`} info={showCost ? "Tokens: input, output and cache writes, excl. cache reads. Cost includes cache reads." : "Tokens: input, output and cache writes, excl. cache reads."} meta={<>{rows.length ? `${rows.length} model${rows.length === 1 ? '' : 's'}` : null}{showCost && <ExportCsv usage={usage} />}</>}>
      {rows.length ? <>{showCost ? <ModelTable rows={rows} /> : <ModelBars rows={rows} />}</> : <Pending usage={usage} rows={8} />}
    </Panel>
  );
}

export function AgentsWidget({ usage, now, range }: { usage: UsageResponse | null; now: number; range: UsageRange }) {
  const rows = useMemo(() => agentRows(inRange(usage?.days ?? [], range, now)), [usage, range, now]);
  const rangeLabel = useRangeLabel(range);
  const ok = rows.reduce((s, r) => s + r.ok, 0), failed = rows.reduce((s, r) => s + r.failed, 0);
  const rate = ok + failed ? Math.round((ok / (ok + failed)) * 100) : null;
  return (
    <Panel id="dg-agents" scanning={Boolean(usage?.scanning) && rows.length > 0} title={`Agents, ${rangeLabel}`} meta={rate != null ? <span title={`${rate}% returned without error across ${ok + failed} dispatches`}>{rate}% ok, {ok + failed}</span> : undefined}>
      {rows.length ? <AgentOutcomes rows={rows} /> : <Pending usage={usage} empty="No agent dispatches in this range" />}
    </Panel>
  );
}

export function FoldersWidget({ usage, now, range, tall = false, showCost = true }: { usage: UsageResponse | null; now: number; range: UsageRange; tall?: boolean; showCost?: boolean }) {
  const rows = useMemo(() => folderRows(inRange(usage?.days ?? [], range, now), tall ? 16 : 8), [usage, range, now, tall]);
  const rangeLabel = useRangeLabel(range);
  const plan = useMemo(() => {
    const claude = new Set<string>();
    for (const d of inRange(usage?.days ?? [], range, now)) for (const x of Object.values(d.bySession ?? {})) if (x.engine !== 'codex') claude.add(homeRelative(x.folder).toLowerCase());
    return new Set(rows.filter(r => r.cost === 0 && !claude.has(r.path.toLowerCase())).map(r => r.path));
  }, [usage, range, now, rows]);
  return (
    <Panel id="dg-folders" scanning={Boolean(usage?.scanning) && rows.length > 0} title={`Folders, ${rangeLabel}`} info={showCost ? undefined : 'Tokens: input, output and cache writes, excl. cache reads.'}>
      {rows.length ? <><FolderList showCost={showCost} rows={rows.map(r => ({ ...r, subscription: plan.has(r.path) }))} /></> : <Pending usage={usage} rows={tall ? 16 : 8} />}
    </Panel>
  );
}

export function AgentTimeWidget({ usage, facts = null, now, range, win }: { usage: UsageResponse | null; facts?: Facts | null; now: number; range: UsageRange; win?: { from: string; to: string } }) {
  const days: UsageDay[] = useMemo(() => inRange(usage?.days ?? [], range, now), [usage, range, now]);
  const fromFacts = useMemo(() => {
    if (!facts) return null;
    const f = filterFacts(facts, null, range, now);
    const perDay = agentMinutesByDay(f);
    return { total: metricTotal(f, 'agentTime'), perDay };
  }, [facts, range, now]);
  const t = totals(days);
  const total = fromFacts ? fromFacts.total : t.activeMinutes;
  const values: Record<string, number> = useMemo(() => fromFacts ? fromFacts.perDay : Object.fromEntries(days.map(d => [d.day, d.activeMinutes])), [days, fromFacts]);
  const series = useMemo(() => dailySeries(days, range, now, 'tokens', win).map(d => values[d.day] ?? 0), [days, range, now, values, win?.from, win?.to]);
  const activeDays = fromFacts ? Object.values(fromFacts.perDay).filter((v) => v > 0).length : days.length;
  const perDay = activeDays ? total / activeDays : 0;
  const slot = useRangeSlot();
  const rangeLabel = useRangeLabel(range);
  const ready = Boolean(fromFacts || usage);
  const change = usage && !usage.scanning ? periodChange(usage.days, range, now, 'activeMinutes') : null;
  const m = change && /(up|down) (\d+)%|(\d+) times|same as/.exec(change);
  const short = !change ? null : !m ? change : m[1] ? `${m[1] === 'up' ? '+' : '-'}${m[2]}%` : m[3] ? `${m[3]}x` : '0%';
  const perDayText = activeDays > 1 && ready && !usage?.scanning ? `${fmtMinutes(perDay)}/day` : null;
  return (
    <div className="hm-tile" role="group" aria-label={`Agent time, ${rangeLabel}: ${fmtMinutes(total)}`}>
      <div className="dg-tile-head"><p className="hm-label">Agent time, {rangeLabel}<Info text="Agent time: minutes in which an agent wrote a message, summed across chats, so parallel chats add up and it can pass the hours in a day. A rough measure of the time agents worked for you." label="About agent time" /></p>{slot}</div>
      <div className="hm-num">{ready ? fmtMinutes(total) : '-'}</div>
      <p className="hm-context" title={[change, perDayText && `About ${fmtMinutes(perDay)} per active day in the ${RANGE_LABEL[range].toLowerCase()}`].filter(Boolean).join('. ') || undefined}>{[short, perDayText].filter(Boolean).join(' · ') || RANGE_LABEL[range]}</p>
      {range === 'year' && activeDays > 1 && <BlockGraph values={values} end={dayKey(now)} format={fmtMinutes} label="Agent minutes per day" compact />}
      {range !== 'today' && range !== 'year' && <Sparkline values={series} label={`Agent minutes per day, ${RANGE_LABEL[range]}`} height={44} />}
    </div>
  );
}

export function LiveStripWidget({ activity, now }: { activity: { t: number; byHost: Record<string, number> }[] | undefined; now: number }) {
  const buckets = useMemo(() => (activity ?? []).slice(-60).map(b => ({ t: b.t, count: Object.values(b.byHost ?? {}).reduce((a, n) => a + n, 0) })), [activity]);
  const events = buckets.reduce((s, b) => s + b.count, 0);
  const lastActive = [...buckets].reverse().find(b => b.count > 0);
  const quiet = lastActive ? Math.round((now - lastActive.t) / 60_000) : null;
  return (
    <Panel id="dg-live" title="Last hour" meta={!activity ? undefined : events ? `${events} event${events === 1 ? '' : 's'}${quiet != null && quiet > 1 ? `, last ${quiet} min ago` : ', active now'}` : 'Quiet'}>
      <LiveStrip buckets={buckets} title="Each bar counts hook events in one minute: prompts, tool calls and replies, across your PCs." />
    </Panel>
  );
}
