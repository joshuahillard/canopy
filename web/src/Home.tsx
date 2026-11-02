import { lazy, memo, Suspense, useCallback, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { State } from './shared';
import { PageHeader } from './ui/PageHeader';
import type { HomeBucket } from './Charts';
// recharts loads in its own chunk so the dashboard paints before the charts arrive.
const HostActivityChart = lazy(() => import('./Charts').then((m) => ({ default: m.HostActivityChart })));
import { RecentChats, TodayList, TokenBar, fmtCost, fmtSecs, fmtTokens, usePoll, type Metrics, type Pull } from './components/homeParts';
import { dashboardActivity, ESTIMATED_COST_BASIS, HOME_USAGE_BASIS } from './numbers';
import { homeCss } from './components/homeStyles';
import { mergeLive, workingChats as busyChats } from './Sidebar';
import { useLiveSessions, useTitles } from './useSession';
import { AddWidgetTray } from './dashboard/AddWidgetTray';
import { DashboardWidget } from './dashboard/DashboardWidget';
import { useDashboardLayout } from './dashboard/useDashboardLayout';
import { WIDGET_RANGES, type HomeRangeMetrics, type WidgetId } from './dashboard/types';
import { dashCss } from './dashboard/dashCss';
import { useBudget, useRepos, useUsage, useUsageSettled } from './dashboard/useUsage';
import { dailySeries, inRange, modelRows, periodChange, RANGE_LABEL, totals, type UsageRange } from './dashboard/usageMath';
import { modelLabel, Sparkline } from './dashboard/UsageCharts';
import { AgentTimeWidget, AgentsWidget, CostByDayWidget, FoldersWidget, LiveStripWidget, ModelsWidget, RepoGraphsWidget, UsageGraphWidget } from './dashboard/UsageWidgets';
import { LayoutPicker } from './dashboard/LayoutPicker';
import { ChartBoundary } from './dashboard/ChartBoundary';
import { HoursWidget, MonthWidget, TopChatsWidget } from './dashboard/MoreWidgets';
import { moreCss } from './dashboard/moreCss';
import { CacheWidget, ToolsWidget } from './dashboard/ToolWidgets';
import { toolCss } from './dashboard/toolCss';
import { skeletonCss } from './dashboard/skeletonCss';
import { useRangeSlot } from './dashboard/rangeSlot';
import { sharedPollStore } from './api';
import { useServerStatus } from './useLive';
import { hostColor, hostNames, useMachines } from './machines';

const P_KEYS = ['pulls'];
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const total = (b: { byHost: Record<string, number> }) => sum(Object.values(b.byHost ?? {}));
const DASH = '-';
const ActivityChart = memo(HostActivityChart, (prev, next) => prev.hosts === next.hosts && prev.data.length === next.data.length
  && prev.data.every((bucket, i) => bucket.t === next.data[i].t && prev.hosts.every(h => bucket[h] === next.data[i][h])));

const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const numeric = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const numberMap = (v: unknown) => record(v) && Object.values(v).every(numeric);
function validMetrics(v: unknown): v is Metrics {
  if (!record(v) || !record(v.tokensToday)) return false;
  const tok = v.tokensToday;
  return ['agentsWorking', 'waitingOnYou', 'costToday', 'chatsFinished', 'chatsFailed'].every(k => numeric(v[k]))
    && (v.medianFirstReplyMs === null || numeric(v.medianFirstReplyMs))
    && numeric(tok.total) && numberMap(tok.byModel)
    && record(tok.tokensByModel) && Object.values(tok.tokensByModel).every(numberMap)
    && Array.isArray(v.activity) && v.activity.every(b => record(b) && numeric(b.t) && numberMap(b.byHost))
    && Array.isArray(v.changes) && v.changes.every(c => record(c) && typeof c.text === 'string');
}

let metricsPhase: 'loading' | 'ready' | 'error' = 'loading';
const metricsListeners = new Set<() => void>();
const metricsStore = sharedPollStore<Metrics | null>('api/metrics', 10_000, async () => {
  try {
    const response = await fetch('api/metrics', { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Metrics: ${response.status}`);
    const data: unknown = await response.json().catch(() => null);
    metricsPhase = 'ready';
    return validMetrics(data) ? data : null;
  } catch (error) {
    metricsPhase = 'error';
    throw error;
  } finally {
    for (const listener of metricsListeners) listener();
  }
});
const subscribeMetrics = (listener: () => void) => {
  metricsListeners.add(listener);
  return () => { metricsListeners.delete(listener); };
};

export type HomeProps = {
  state: State;
  events: unknown;
  range: [number, number];
  t: number;
  live: boolean;
  now: number;
  onScrub: (t: number) => void;
  onLive: () => void;
  onOpen: (key: string) => void;
  rangeMetrics?: HomeRangeMetrics;
};

/** Token counts keyed by model label ("Haiku 4.5") instead of id ("claude-haiku-4-5-20251001"); ids that share a label add up. */
function labelModels(byModel: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, tokens] of Object.entries(byModel)) out[modelLabel(id)] = (out[modelLabel(id)] ?? 0) + tokens;
  return out;
}

/** Range ids in a live-region message ("All widgets set to days30") read as their labels. */
const labelRanges = (text: string) => text.replace(/\b(today|days7|days30|days90|year)\b/g, (id) => RANGE_LABEL[id as UsageRange]);

/** "MAIN-PC", "MAIN-PC and LAPTOP", "A, B and C". */
const hostList = (hosts: string[]) => hosts.length < 2 ? hosts[0] ?? '' : `${hosts.slice(0, -1).join(', ')} and ${hosts[hosts.length - 1]}`;

/** Reads a key list the sidebar keeps in localStorage (canopy.archived is a map, canopy.deleted an array). */
const storedKeys = (key: string): Set<string> => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return new Set(Array.isArray(v) ? v.map(String) : record(v) ? Object.keys(v) : []);
  } catch { return new Set(); }
};

/** "10 agents in 4 chats on MAIN-PC. Nothing is waiting on you." Agents are parents plus subagents; chats are the distinct chats they belong to, the same count the sidebar shows. */
function situation(m: Metrics | null, hosts: string[], working: number, chats: number): string {
  if (!m) return 'Waiting for the first metrics.';
  const n = working;
  // Non-breaking hyphens keep a host name such as MAIN-PC on one line.
  const where = hostList(hosts).replace(/-/g, '‑');
  const inChats = ` in ${chats} chat${chats === 1 ? '' : 's'}`;
  const first = n === 0 ? 'No agents working.' : `${n} agent${n === 1 ? '' : 's'}${inChats}${where ? ` on ${where}` : ''}.`;
  const w = m.waitingOnYou;
  const second = w === 0 ? 'Nothing is waiting on you.' : `${w} chat${w === 1 ? ' is' : 's are'} waiting on you.`;
  return `${first} ${second}`;
}

/* Sentiment panel 3: the Edit dashboard border reads at 3:1 (--border-strong), and narrow layouts let tile text wrap instead of clipping. */
const homeFixCss = `
.hm-dash-actions button.hm-dash-edit { border-color: var(--border-strong); }
.hm-dash-actions button.hm-dash-edit:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: var(--focus-ring-offset); }
@container (max-width: 975px) {
  .hm-tile { min-height: 0; }
  .hm-tile .hm-context, .hm-tile .hm-num { white-space: normal; overflow: visible; text-overflow: clip; }
  .dg-summary { flex-wrap: wrap; row-gap: 4px; }
  .dg-summary > span { white-space: normal; }
}
`;

const MetricNumber = memo(function MetricNumber({ value, color }: { value: string; color?: string }) {
  return <div className="hm-num" style={{ color }}>{value}</div>;
});

function Tile({ value, label, context, tone, extra, ariaValue, title, basis }: {
  value: string; label: string; context: string; tone?: 'waiting'; extra?: ReactNode; ariaValue: string; title?: string; basis?: string;
}) {
  const color = tone === 'waiting' ? 'var(--waiting)' : undefined;
  const range = useRangeSlot();
  return (
    <div className="hm-tile" role="group" title={title} aria-label={`${label}: ${ariaValue}`}>
      <div className="dg-tile-head"><p className="hm-label" style={{ whiteSpace: 'normal' }}>{label}</p>{range}</div>
      <MetricNumber value={value} color={color} />
      {extra}
      <p className="hm-context" style={{ color }}>{context}</p>
      {basis && <p className="hm-context" style={{ whiteSpace: 'normal', marginTop: 'auto' }}>{basis}</p>}
    </div>
  );
}

function Section({ id, title, meta, children }: { id: string; title: string; meta?: ReactNode; children: ReactNode }) {
  return (
    <section className="hm-section" aria-labelledby={id}>
      <div className="hm-section-head">
        <h2 id={id}>{title}</h2>
        {meta && <span className="hm-section-meta">{meta}</span>}
      </div>
      {children}
    </section>
  );
}

export function Home(props: HomeProps) {
  const { state, now, onOpen } = props;
  // Widgets work in whole minutes, so the one-second clock does not recompute every chart.
  const minute = Math.floor(now / 60_000) * 60_000;
  const dash = useDashboardLayout();
  const usage = useUsage();
  // Today's token split can come from metrics or the usage scan; it is drawn once both have answered, so the bar does not redraw a moment later.
  const usageSettled = useUsageSettled();
  const repos = useRepos();
  const [budget, setBudget] = useBudget();
  const m = useSyncExternalStore(metricsStore.subscribe, metricsStore.getSnapshot);
  const phase = useSyncExternalStore(subscribeMetrics, () => metricsPhase);
  const server = useServerStatus();
  const unavailable = server === 'offline' || phase === 'error';
  const pending = !unavailable && (server === 'loading' || phase === 'loading');
  const statusText = unavailable ? 'Server cannot be reached. Retrying automatically.' : pending ? 'Loading server data...' : null;
  const pr = usePoll<{ pulls: Pull[] }>('/api/pulls', 300_000, P_KEYS);
  const { sessions: lives } = useLiveSessions();
  const titles = useTitles();

  const activity = useMemo(() => dashboardActivity(state, lives, now), [state, lives, now]);
  const waiting = m?.waitingOnYou ?? null;
  const cost = m?.costToday ?? null;
  const done = m?.chatsFinished ?? null;
  const reply = m && m.medianFirstReplyMs > 0 ? m.medianFirstReplyMs : null;

  const act = m?.activity;
  useMachines();
  const configured = hostNames();
  // Before the machine config loads, or when /api/setup is missing, draw the hosts the activity data names.
  const seen = useMemo(() => [...new Set((act ?? []).flatMap((b) => Object.keys(b.byHost ?? {})))].sort(), [act]);
  const hosts = configured.length ? configured : seen;
  const data: HomeBucket[] = useMemo(
    () => (act ?? []).map((b) => Object.assign({ t: b.t }, ...hosts.map(h => ({ [h]: b.byHost?.[h] ?? 0 })))), [act, hosts]);
  const online = hosts.filter((h) => data.slice(-15).some((b) => b[h] > 0));
  const last = sum((act ?? []).slice(-60).map(total)), prev = sum((act ?? []).slice(-120, -60).map(total));
  const agentTrend = !act || act.length === 0 ? 'No data yet' : last > prev * 1.2 ? 'Busier than last hour' : last < prev * 0.8 ? 'Quieter than last hour' : 'Steady this hour';

  const workingHosts = activity.workingHosts;
  const merged = useMemo(() => mergeLive(state, lives, titles), [state, lives, titles]);
  const chats = useMemo(() => {
    const statuses = new Map(activity.chats.map(chat => [chat.key, chat.status]));
    return merged.map(chat => ({ ...chat, status: (statuses.get(chat.key) ?? chat.status) as typeof chat.status }));
  }, [merged, activity]);
  // Working agents (parent or subagent, active in the last 30 minutes) and the distinct chats they belong to, counted from the same
  // chat set the sidebar lists. Archived and deleted chats do not count.
  const workingNow = useMemo(() => {
    const hidden = new Set([...storedKeys('canopy.archived'), ...storedKeys('canopy.deleted'), ...merged.filter(r => r.archived).map(r => r.key)]);
    const busy = busyChats(merged.filter(r => !hidden.has(r.key)), activity.chats, now);
    return { agents: busy.reduce((n, c) => n + c.agents, 0), chats: busy.length };
  }, [activity, merged, now]);
  const workingChats = workingNow.chats;
  const working = m ? workingNow.agents : null;
  const recent = chats.filter(chat => !chat.empty && !chat.archived).slice(0, dash.items.find((i) => i.id === 'recent')?.tall ? 10 : 5);
  // Hook chat keys end in the Claude session id, which is the transcript file name the usage scan reports.
  const chatById = useMemo(() => new Map(chats.map(chat => [chat.key.slice(chat.key.lastIndexOf(':') + 1), chat])), [chats]);
  const resolveChat = useCallback((id: string) => {
    const chat = chatById.get(id);
    return chat ? { key: chat.key, title: chat.title } : null;
  }, [chatById]);
  const attention = chats.filter(chat => chat.status === 'waiting' || chat.status === 'stale')
    .sort((a, b) => Number(b.status === 'waiting') - Number(a.status === 'waiting') || b.last - a.last);
  const waitingChats = attention.filter(chat => chat.status === 'waiting');

  const int = (v: number | null) => (v == null ? DASH : String(Math.round(v)));
  const wait = m?.waitingOnYou ?? 0;
  const failed = m?.chatsFailed ?? 0;
  const date = new Date(now).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });

  const rangeOf = (id: WidgetId): UsageRange => dash.items.find((i) => i.id === id)?.range ?? 'today';
  /** Cost and tokens for a range: live metrics for today, the usage history otherwise. */
  const usageFor = (r: UsageRange) => {
    if (r === 'today') {
      const scan = usage ? inRange(usage.days, 'today', now) : [];
      const t = totals(scan);
      if (m && m.tokensToday.total >= t.tokens) return { cost: m.costToday, tokens: m.tokensToday.total, byModel: labelModels(m.tokensToday.byModel) };
      if (!m && !usage) return null;
      return { cost: Math.max(t.cost, m?.costToday ?? 0), tokens: t.tokens, byModel: labelModels(Object.fromEntries(modelRows(scan).map((x) => [x.model, x.tokens]))) };
    }
    if (!usage) return null;
    const days = inRange(usage.days, r, now);
    const t = totals(days);
    return { cost: t.cost, tokens: t.tokens, byModel: labelModels(Object.fromEntries(modelRows(days).map((x) => [x.model, x.tokens]))) };
  };
  const todayCost = usageFor('today')?.cost ?? cost;
  const overBudget = budget != null && todayCost != null && todayCost > budget;
  /** "Up 12% from the previous 30 days" for a range, against the same-length period before it. */
  const change = (r: UsageRange, metric: 'cost' | 'tokens', current: number | null) =>
    usage && !usage.scanning && current != null ? periodChange(usage.days, r, now, metric) : null;

  const renderWidget = (id: WidgetId, index: number) => {
    const item = dash.items.find((i) => i.id === id)!;
    const tall = Boolean(item.tall);
    const wrap = (body: ReactNode) => (
      <DashboardWidget
        key={id}
        item={item}
        index={index}
        total={dash.visible.length}
        editing={dash.editing}
        canRange={Boolean(WIDGET_RANGES[id])}
        onSize={(s) => dash.setSize(id, s)}
        onHide={() => dash.hide(id)}
        onTall={(tall) => dash.setTall(id, tall)}
        onRange={(r) => dash.setRange(id, r)}
        onDrop={dash.dropOn}
        onMoveKey={(wid, d) => dash.moveByKey(wid as WidgetId, d)}
      >
        {body}
      </DashboardWidget>
    );

    switch (id) {
      case 'agentsWorking': {
        const where = hostList(workingHosts);
        return wrap(
          <Tile value={int(working)} label="Agents working" title={`Agents, parent or subagent, that did something in the last 30 minutes, on any PC. In ${workingChats} chat${workingChats === 1 ? '' : 's'}.`} ariaValue={working != null ? String(Math.round(working)) : 'no data'}
            context={statusText ?? (working && where ? `${where}, ${agentTrend.toLowerCase()}` : agentTrend)} />,
        );
      }
      case 'waitingOnYou': {
        return wrap(
          <Tile value={int(waiting)} label="Waiting on you" title="Chats where the agent stopped and needs your reply or approval." tone={wait > 0 ? 'waiting' : undefined} ariaValue={m ? String(wait) : 'no data'}
            context={statusText ?? (wait > 0 ? 'Needs a reply' : m ? 'Nothing waiting' : 'No data yet')}
            extra={waitingChats.length > 0 && <div style={{ maxHeight: 112, overflowY: 'auto' }}><RecentChats chats={waitingChats} now={now} onOpen={onOpen} /></div>} />,
        );
      }
      case 'costToday': {
        const r = rangeOf('costToday');
        const n = usageFor(r)?.cost ?? null;
        const warn = r === 'today' && overBudget;
        const share = budget && todayCost != null ? Math.round((todayCost / budget) * 100) : null;
        const spark = usage ? dailySeries(usage.days, 'days30', now, 'cost').slice(-14).map((d) => d.value) : [];
        if (spark.length && todayCost != null) spark[spark.length - 1] = Math.max(spark[spark.length - 1], todayCost);
        return wrap(
          <Tile value={n == null ? DASH : fmtCost(n)} label={`Estimated cost, ${RANGE_LABEL[r].toLowerCase()}`} title={ESTIMATED_COST_BASIS} ariaValue={n != null ? fmtCost(n) : 'no data'}
            tone={warn ? 'waiting' : undefined}
            // Until usage loads, an empty block holds the sparkline's height so the context line below it does not move.
            extra={spark.length > 0 ? <Sparkline values={spark} budget={budget} label={`Estimated cost, last ${spark.length} days`} /> : !usage && <span className="dg-spark" style={{ height: 36 }} aria-hidden />}
            context={statusText && r === 'today' ? statusText
              : n == null ? 'Reading usage history...'
              : warn ? `Over the ${fmtCost(budget!)} daily budget`
              : r === 'today' && share != null ? `${share}% of ${fmtCost(budget!)} budget`
              : change(r, 'cost', n) ?? (r === 'today' ? 'Since midnight' : RANGE_LABEL[r])} />,
        );
      }
      case 'tokensToday': {
        const r = rangeOf('tokensToday');
        const u = usageFor(r);
        const val = u?.tokens ?? null;
        const byModel = u?.byModel;
        const count = byModel ? Object.keys(byModel).length : 0;
        const hold = !u || (r === 'today' && (phase === 'loading' || !usageSettled));
        return wrap(
          <Tile value={val == null ? DASH : fmtTokens(val)} label={`Tokens, ${RANGE_LABEL[r].toLowerCase()}`} ariaValue={val != null ? fmtTokens(val) : 'no data'} title={HOME_USAGE_BASIS}
            context={statusText && r === 'today' ? statusText : u ? change(r, 'tokens', val) ?? `Across ${count} model${count === 1 ? '' : 's'}` : 'Reading usage history...'}
            extra={hold ? <div style={{ height: 28 }} aria-hidden /> : byModel && count > 0 && <TokenBar byModel={byModel} />} />,
        );
      }
      case 'stats':
        return wrap(
          <div className="hm-stats" role="group" aria-label="Chats finished and first reply">
            <span><b>{int(done)}</b> chat{Math.round(done ?? 0) === 1 ? '' : 's'} finished</span>
            <span style={{ color: failed > 0 ? 'var(--waiting)' : undefined }}><b style={{ color: 'inherit' }}>{m ? failed : DASH}</b> failed</span>
            <span><b>{reply == null ? DASH : fmtSecs(reply)}</b> median first reply</span>
            <span><b>{online.length}</b> PC{online.length === 1 ? '' : 's'} active</span>
          </div>,
        );
      case 'activity':
        return wrap(
          <Section id="hm-act" title="Activity, last 2 hours" meta={
            <span className="hm-legend">
              {hosts.map((host, i) => <span key={host}><i aria-hidden style={{ width: 16, borderTop: `2px ${i ? 'dashed' : 'solid'} ${hostColor(host)}` }} />{host} ({i ? 'dashed' : 'solid'}){statusText || data.some(b => b[host] > 0) ? '' : ': No activity'}</span>)}
            </span>
          }>
            {data.length ? <ChartBoundary height={160}><Suspense fallback={<div style={{ height: 160 }} />}><ActivityChart data={data} hosts={hosts} /></Suspense></ChartBoundary> : <p className="hm-empty" style={{ height: 160, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{statusText ?? 'No activity yet'}</p>}
          </Section>,
        );
      case 'recent':
        return wrap(
          <div>
            <Section id="hm-attention" title="Needs attention">
              <div style={{ height: 160, overflowY: 'auto' }}>{attention.length > 0
                ? <RecentChats chats={attention} now={now} onOpen={onOpen} />
                : <p className="hm-empty">{statusText ?? 'No chats need attention'}</p>}</div>
            </Section>
            <Section id="hm-recent" title="Recent chats">
              <div style={{ height: tall ? 520 : 260, overflowY: 'auto' }}>{recent.length
                ? <RecentChats chats={recent} now={now} onOpen={onOpen} />
                : <p className="hm-empty">{statusText ?? 'No chats yet'}</p>}</div>
            </Section>
          </div>,
        );
      case 'today':
        return wrap(
          <Section id="hm-today" title="Today" meta={pr?.pulls.length ? `${pr.pulls.length} pull request${pr.pulls.length === 1 ? '' : 's'}` : undefined}>
            {statusText && !m?.changes.length && !pr?.pulls.length ? <p className="hm-empty">{statusText}</p> : <TodayList changes={m?.changes ?? []} pulls={pr?.pulls ?? []} />}
          </Section>,
        );
      case 'liveStrip':
        return wrap(<LiveStripWidget activity={act} now={minute} />);
      case 'usageGraph':
        return wrap(<UsageGraphWidget usage={usage} now={minute} resolve={resolveChat} onOpen={onOpen} />);
      case 'repoGraphs':
        return wrap(<RepoGraphsWidget repos={repos} now={minute} tall={tall} />);
      case 'costByDay':
        return wrap(<CostByDayWidget usage={usage} now={minute} range={rangeOf(id)} budget={budget} onBudget={setBudget} />);
      case 'models':
        return wrap(<ModelsWidget usage={usage} now={minute} range={rangeOf(id)} />);
      case 'agentOutcomes':
        return wrap(<AgentsWidget usage={usage} now={minute} range={rangeOf(id)} />);
      case 'folders':
        return wrap(<FoldersWidget usage={usage} now={minute} range={rangeOf(id)} tall={tall} />);
      case 'month':
        return wrap(<MonthWidget usage={usage} now={minute} budget={budget} />);
      case 'topChats':
        return wrap(<TopChatsWidget usage={usage} now={minute} range={rangeOf(id)} resolve={resolveChat} onOpen={onOpen} tall={tall} />);
      case 'hours':
        return wrap(<HoursWidget usage={usage} now={minute} range={rangeOf(id)} />);
      case 'tools':
        return wrap(<ToolsWidget usage={usage} now={minute} range={rangeOf(id)} tall={tall} />);
      case 'cache':
        return wrap(<CacheWidget usage={usage} now={minute} range={rangeOf(id)} />);
      case 'agentTime':
        return wrap(<AgentTimeWidget usage={usage} now={minute} range={rangeOf(id)} />);
      default:
        return null;
    }
  };

  const picker = <LayoutPicker names={dash.layoutNames} active={dash.activeLayout} custom={dash.isCustom} editing={dash.editing}
    onPick={dash.applyLayout} onSaveAs={dash.saveAs} onDelete={dash.removeLayout} onExport={dash.exportLayout} onImport={dash.importLayout} />;
  const rangePicker = (
    <label className="dg-layout">
      <span className="dg-layout-label">Range</span>
      <select className="hm-dash-range dg-layout-select" value={dash.commonRange ?? 'mixed'} onChange={(e) => dash.setAllRanges(e.target.value as UsageRange)}
        title="Sets the range of every widget that has one. The past-year graphs and the month card keep their own periods. Change one widget in Edit dashboard.">
        {!dash.commonRange && <option value="mixed" disabled>Per widget</option>}
        {(['today', 'days7', 'days30', 'days90', 'year'] as const).map((r) => <option key={r} value={r}>{RANGE_LABEL[r]}</option>)}
      </select>
    </label>
  );
  const headerActions = dash.editing ? (
    <div className="hm-dash-actions">
      {picker}
      <button type="button" className="dg-layout-action" onClick={dash.reset}>Reset</button>
      <button type="button" className="hm-dash-primary" onClick={() => dash.setEditing(false)}>Done</button>
    </div>
  ) : (
    <div className="hm-dash-actions">
      {rangePicker}
      {picker}
      <button type="button" className="hm-dash-edit" onClick={() => dash.setEditing(true)}>Edit dashboard</button>
    </div>
  );

  return (
    <div className="h-full overflow-y-auto">
      <style>{homeCss + dashCss + moreCss + toolCss + skeletonCss + homeFixCss}</style>
      <span role="status" aria-live="polite" className="sr-only">{labelRanges(dash.announce)}</span>
      <div className="hm-page mx-auto max-w-[1400px]" style={{ padding: '24px 32px' }}>
        <PageHeader title={statusText ?? situation(m, workingHosts, working ?? 0, workingChats)} subtitle={date} actions={headerActions} />
        <div
          className="hm-dash-grid"
          style={{ marginTop: 20 }}
        >
          {dash.visible.map((row, index) => renderWidget(row.id, index))}
        </div>
        {dash.editing && <AddWidgetTray hidden={dash.hidden} onAdd={dash.show} />}
      </div>
    </div>
  );
}

export default Home;
