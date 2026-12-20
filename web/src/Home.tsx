import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Activity, CircleAlert, CircleCheck, Coins, Hash, Hourglass, Monitor, Plus, Timer, type LucideIcon } from 'lucide-react';
import { getSetup } from './setup/api';
import type { State } from './shared';
import { PageHeader } from './ui/PageHeader';
import { Button, GlassOverlay } from './ui';
import type { HomeBucket } from './Charts';
import { Donut } from './dashboard/Donut';
// recharts loads in its own chunk so the dashboard paints before the charts arrive.
const HostActivityChart = lazy(() => import('./Charts').then((m) => ({ default: m.HostActivityChart })));
import { RecentChats, fmtCost, fmtSecs, fmtTokens, usePoll, type Metrics, type Pull } from './components/homeParts';
import { dashboardActivity, ESTIMATED_COST_BASIS, HOME_USAGE_BASIS } from './numbers';
import { homeCss } from './components/homeStyles';
import { mergeArchived } from './archive';
import { mergeLive, workingChats as busyChats } from './Sidebar';
import { useLiveSessions, useTitles } from './useSession';
import { useProjects } from './projects/projects';
import { projectOf } from './dashboard/timeByProject';
import { useArchivedKeys, useDeletedKeys } from './archive';
import { AddWidgetTray } from './dashboard/AddWidgetTray';
import { DashboardWidget } from './dashboard/DashboardWidget';
import { useDashboardLayout } from './dashboard/useDashboardLayout';
import { MAX_SETS } from './dashboard/storage';
import { isChartItem, rangesOf, type HomeRangeMetrics, type ItemId } from './dashboard/types';
import { dashCss } from './dashboard/dashCss';
import { useBudget, useRepos, useUsage, useUsageSettled } from './dashboard/useUsage';
import { dailySeries, inRange, modelRows, periodChange, RANGE_LABEL, totals, type UsageRange } from './dashboard/usageMath';
import type { UsageResponse } from './dashboard/usageTypes';
import { dataSetWindow, filterFacts, usageFromFacts, type CustomChart, type Facts } from './dashboard/facts';
import { useFacts } from './dashboard/factsStore';
import { DataSetManager } from './dashboard/DataSetManager';
import { dataSetCss } from './dashboard/dataSetCss';
import { RecentTimeline } from './dashboard/RecentTimeline';
import { TodaySummary } from './dashboard/TodaySummary';
import { CloudAgentsWidget } from './dashboard/CloudWidgets';
import { CostByProjectWidget } from './dashboard/CostWidgets';
import { CustomChartWidget } from './dashboard/CustomChart';
import { CustomChartBuilder } from './dashboard/CustomChartBuilder';
import { customCss } from './dashboard/customCss';
import { modelColor, modelLabel, Sparkline } from './dashboard/UsageCharts';
import { AgentTimeWidget, AgentsWidget, CostByDayWidget, FoldersWidget, LiveStripWidget, ModelsWidget, RepoGraphsWidget, UsageGraphWidget } from './dashboard/UsageWidgets';
import { Info } from './dashboard/Info';
import { LayoutPicker } from './dashboard/LayoutPicker';
import { LayoutMenu, RangeSegment } from './dashboard/HomeControls';
import { ChartBoundary } from './dashboard/ChartBoundary';
import { HoursWidget, MonthWidget, TopChatsWidget } from './dashboard/MoreWidgets';
import { moreCss } from './dashboard/moreCss';
import { timeCss } from './dashboard/timeCss';
import { ProductivityWidget, TimeByProjectWidget } from './dashboard/TimeWidgets';
import { CacheWidget, ToolsWidget } from './dashboard/ToolWidgets';
import { toolCss } from './dashboard/toolCss';
import { skeletonCss } from './dashboard/skeletonCss';
import { SourceLabel, useRangeSlot } from './dashboard/rangeSlot';
import { sharedPollStore } from './api';
import { useServerStatus } from './useLive';
import { hostColor, hostNames } from './machines';
import { useMachines } from './useMachines';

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


/** The Home title: a greeting that changes once a day, so it stays put while you look at it. */
export function greeting(user: string, now: Date): string {
  const name = user.trim();
  const hour = now.getHours();
  const timeOfDay = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const lines = name
    ? [`Welcome back, ${name}`, 'Your work at a glance', `Big day today, ${name}`, `${timeOfDay}, ${name}`, `Good to see you, ${name}`]
    : ['Welcome back', 'Your work at a glance', 'Big day today', timeOfDay];
  const day = Math.floor(new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 86_400_000);
  return lines[day % lines.length];
}

/* Sentiment panel 3: the Edit dashboard border reads at 3:1 (--border-strong), and narrow layouts let tile text wrap instead of clipping. */
const homeFixCss = `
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

function Tile({ value, label, short, icon: Icon, context, tone, extra, ariaValue, title }: {
  value: string; label: string; short: string; icon: LucideIcon; context: string; tone?: 'waiting'; extra?: ReactNode; ariaValue: string; title?: string;
}) {
  const color = tone === 'waiting' ? 'var(--waiting)' : undefined;
  const range = useRangeSlot();
  return (
    <div className="hm-tile" role="group" title={title ? `${label}. ${title}` : label} aria-label={`${label}: ${ariaValue}`}>
      <div className="dg-tile-head"><p className="hm-label dg-kpi-label" style={{ whiteSpace: 'normal' }}><Icon size={16} aria-hidden /><span aria-hidden>{short}</span><span className="sr-only">{label}</span></p>{range}</div>
      <MetricNumber value={value} color={color} />
      {extra}
      <p className="hm-context" style={{ color }}>{context}</p>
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
  const facts = useFacts();
  const [managing, setManaging] = useState(false);
  const [adding, setAdding] = useState(false);
  const [builder, setBuilder] = useState<{ initial?: CustomChart } | null>(null);
  // Each data set a visible widget reads becomes usage-shaped data and filtered facts once per minute, not once per second.
  const setSources = useMemo(() => {
    const out = new Map<string, { usage: UsageResponse; facts: Facts }>();
    if (!facts) return out;
    for (const it of dash.visible) {
      const set = it.dataSet && !out.has(it.dataSet) ? dash.dataSets.find((d) => d.id === it.dataSet) : undefined;
      if (!set) continue;
      const f = filterFacts(facts, set, 'all', minute);
      out.set(set.id, { usage: usageFromFacts(f), facts: f });
    }
    return out;
  }, [facts, dash.visible, dash.dataSets, minute]);
  // Today's token split can come from metrics or the usage scan; it is drawn once both have answered, so the bar does not redraw a moment later.
  const usageSettled = useUsageSettled();
  const repos = useRepos();
  const [budget, setBudget] = useBudget();
  const m = useSyncExternalStore(metricsStore.subscribe, metricsStore.getSnapshot);
  const phase = useSyncExternalStore(subscribeMetrics, () => metricsPhase);
  const server = useServerStatus();
  const unavailable = server === 'offline' || phase === 'error';
  const pending = !unavailable && (server === 'loading' || phase === 'loading');
  const statusText = unavailable ? 'Offline, retrying' : pending ? 'Loading...' : null;
  const [user, setUser] = useState('');
  useEffect(() => { const c = new AbortController(); getSetup(c.signal).then((s) => setUser(s.user ?? '')).catch(() => {}); return () => c.abort(); }, []);
  const pr = usePoll<{ pulls: Pull[] }>('/api/pulls', 300_000, P_KEYS);
  const { sessions: lives } = useLiveSessions();
  const titles = useTitles();
  const pulls = useMemo(() => (pr?.pulls ?? []).map((p) => ({ ...p })), [pr]);

  const activity = useMemo(() => dashboardActivity(state, lives, now), [state, lives, now]);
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
  // Runs a script started are not chats; Home lists and counts chats only, with the sidebar's archive and delete flags.
  const archivedKeys = useArchivedKeys();
  const deletedKeys = useDeletedKeys();
  const merged = useMemo(() => mergeLive(state, lives, titles).filter(r => !r.headless && !deletedKeys[r.key])
    .map(r => ({ ...r, archived: mergeArchived(r.key, r.archived, archivedKeys) })), [state, lives, titles, archivedKeys, deletedKeys]);
  const chats = useMemo(() => {
    const statuses = new Map(activity.chats.map(chat => [chat.key, chat.status]));
    return merged.map(chat => ({ ...chat, status: (statuses.get(chat.key) ?? chat.status) as typeof chat.status }));
  }, [merged, activity]);
  // Working agents (parent or subagent, active in the last 30 minutes) and the distinct chats they belong to, counted from the same
  // chat set the sidebar lists. Archived and deleted chats do not count.
  const workingNow = useMemo(() => {
    const busy = busyChats(merged.filter(r => !r.archived), activity.chats, now);
    return { agents: busy.reduce((n, c) => n + c.agents, 0), chats: busy.length };
  }, [activity, merged, now]);
  const workingChats = workingNow.chats;
  const working = m ? workingNow.agents : null;
  const { projects, local } = useProjects();
  const recent = chats.filter(chat => !chat.empty && !chat.archived).slice(0, 8)
    .map(({ key, title, host, cwd, since, last, status }) =>
      ({ key, title, host, project: projectOf(host || local, cwd, projects)?.name ?? '', since, last, status }));
  // Usage rows name Claude transcript ids; match sidebar rows by hook suffix or live claudeSessionId.
  const chatById = useMemo(() => {
    const m = new Map<string, { key: string; title: string }>();
    for (const chat of chats) {
      if (!chat.key.startsWith('live:')) m.set(chat.key.slice(chat.key.lastIndexOf(':') + 1), { key: chat.key, title: chat.title });
      if (chat.live?.claudeSessionId) m.set(chat.live.claudeSessionId, { key: chat.key, title: chat.title });
    }
    return m;
  }, [chats]);
  const resolveChat = useCallback((id: string) => {
    const chat = chatById.get(id);
    return chat ? { key: chat.key, title: chat.title } : null;
  }, [chatById]);
  const attention = chats.filter(chat => !chat.archived && (chat.status === 'waiting' || chat.status === 'stale'))
    .sort((a, b) => Number(b.status === 'waiting') - Number(a.status === 'waiting') || b.last - a.last);
  const waitingChats = attention.filter(chat => chat.status === 'waiting');

  const int = (v: number | null) => (v == null ? DASH : String(Math.round(v)));
  // Counted from the listed chats, not the server's metric, so an archived or deleted chat does not count as waiting.
  const wait = waitingChats.length;
  const waiting = m ? wait : null;
  const failed = m?.chatsFailed ?? 0;
  const date = new Date(now).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });

  const rangeOf = (id: ItemId): UsageRange => dash.items.find((i) => i.id === id)?.range ?? 'today';
  /** Cost and tokens for a range: live metrics for today, the usage history otherwise. */
  const usageFor = (r: UsageRange, src: UsageResponse | null = usage, live = true) => {
    if (r === 'today' && live) {
      const scan = src ? inRange(src.days, 'today', now) : [];
      const t = totals(scan);
      if (m && m.tokensToday.total >= t.tokens) return { cost: m.costToday, tokens: m.tokensToday.total, byModel: labelModels(m.tokensToday.byModel) };
      if (!m && !src) return null;
      return { cost: Math.max(t.cost, m?.costToday ?? 0), tokens: t.tokens, byModel: labelModels(Object.fromEntries(modelRows(scan).map((x) => [x.model, x.tokens]))) };
    }
    if (!src) return null;
    const days = inRange(src.days, r, now);
    const t = totals(days);
    return { cost: t.cost, tokens: t.tokens, byModel: labelModels(Object.fromEntries(modelRows(days).map((x) => [x.model, x.tokens]))) };
  };
  const todayCost = usageFor('today')?.cost ?? cost;
  const overBudget = budget != null && todayCost != null && todayCost > budget;
  /** "Up 12% from the previous 30 days" for a range, against the same-length period before it. */
  const change = (r: UsageRange, metric: 'cost' | 'tokens', current: number | null) =>
    usage && !usage.scanning && current != null ? periodChange(usage.days, r, now, metric) : null;

  const todayTokens = usageFor('today')?.tokens ?? null;
  const slab = [
    { key: 'w', label: 'Agents working', Icon: Activity, value: int(working), word: 'Working' },
    { key: 'q', label: 'Waiting on you', Icon: Hourglass, value: int(waiting), word: 'Waiting', tone: wait > 0 ? 'var(--waiting)' : undefined },
    { key: 'c', label: 'Estimated cost, today', Icon: Coins, value: todayCost == null ? DASH : fmtCost(todayCost), word: 'Cost' },
    { key: 't', label: 'Tokens, today', Icon: Hash, value: todayTokens == null ? DASH : fmtTokens(todayTokens), word: 'Tokens' },
  ];

  const renderWidget = (id: ItemId, index: number) => {
    const item = dash.items.find((i) => i.id === id)!;
    const tall = Boolean(item.tall);
    // A widget pointed at a data set reads that set's facts for all time; the set holds the time frame.
    const set = item.dataSet ? dash.dataSets.find((d) => d.id === item.dataSet) ?? null : null;
    const source = set ? setSources.get(set.id) ?? null : null;
    const u = set ? source?.usage ?? null : usage;
    const fx = set ? source?.facts ?? null : facts;
    const rng: UsageRange = set ? (set.range === 'custom' ? 'all' : set.range) : rangeOf(id);
    // A custom set's bars start and end on its own dates.
    const win = set?.range === 'custom' && (set.from || set.to) ? dataSetWindow(set, rng, minute) : undefined;
    const chart = isChartItem(id) ? dash.charts.find((c) => `chart:${c.id}` === id) : undefined;
    const showCost = item.showCost ?? dash.activeLayout === 'Cost';
    const wrap = (body: ReactNode) => (
      <DashboardWidget
        key={id}
        item={item}
        label={dash.labelOf(id)}
        dataSets={dash.dataSets}
        onSource={(sid) => dash.setSource(id, sid)}
        onEditChart={chart ? () => setBuilder({ initial: chart }) : undefined}
        onRemoveChart={chart ? () => dash.removeChart(chart.id) : undefined}
        index={index}
        total={dash.visible.length}
        editing={dash.editing}
        canRange={Boolean(rangesOf(id)) && !set}
        onSize={(s) => dash.setSize(id, s)}
        onHide={() => dash.hide(id)}
        onTall={(tall) => dash.setTall(id, tall)}
        costOn={showCost}
        onCost={(on) => dash.setShowCost(id, on)}
        onRange={(r) => dash.setRange(id, r)}
        onDrop={dash.dropOn}
        onMoveKey={(wid, d) => dash.moveByKey(wid, d)}
      >
        <SourceLabel.Provider value={set?.name ?? null}>{body}</SourceLabel.Provider>
      </DashboardWidget>
    );

    if (isChartItem(id)) {
      if (!chart) return null;
      const cset = chart.dataSet ? dash.dataSets.find((d) => d.id === chart.dataSet) ?? null : null;
      return wrap(<CustomChartWidget chart={chart} facts={facts} set={cset} range={dash.commonRange ?? 'days30'} now={minute} />);
    }

    switch (id) {
      case 'agentsWorking': {
        const where = hostList(workingHosts);
        return wrap(
          <Tile value={int(working)} label="Agents working" short="Working" icon={Activity} title={`Agents, parent or subagent, that did something in the last 30 minutes, on any PC. In ${workingChats} chat${workingChats === 1 ? '' : 's'}.`} ariaValue={working != null ? String(Math.round(working)) : 'no data'}
            context={statusText ?? (working && where ? `${where}, ${agentTrend.toLowerCase()}` : agentTrend)} />,
        );
      }
      case 'waitingOnYou': {
        return wrap(
          <Tile value={int(waiting)} label="Waiting on you" short="Waiting" icon={Hourglass} title="Chats where the agent stopped and needs your reply or approval." tone={wait > 0 ? 'waiting' : undefined} ariaValue={m ? String(wait) : 'no data'}
            context={statusText ?? (wait > 0 ? 'Needs a reply' : m ? 'Nothing waiting' : 'No data yet')}
            extra={waitingChats.length > 0 && <RecentChats chats={waitingChats.slice(0, 3)} now={now} onOpen={onOpen} showHost={hosts.length > 1} />} />,
        );
      }
      case 'costToday': {
        const r = rng;
        const when = set ? set.name : RANGE_LABEL[r].toLowerCase();
        const n = usageFor(r, u, !set)?.cost ?? null;
        const warn = r === 'today' && overBudget;
        const share = budget && todayCost != null ? Math.round((todayCost / budget) * 100) : null;
        const spark = u ? dailySeries(u.days, 'days30', now, 'cost').slice(-14).map((d) => d.value) : [];
        if (!set && spark.length && todayCost != null) spark[spark.length - 1] = Math.max(spark[spark.length - 1], todayCost);
        return wrap(
          <Tile value={n == null ? DASH : fmtCost(n)} label={`Estimated cost, ${when}`} short="Cost" icon={Coins} title={ESTIMATED_COST_BASIS} ariaValue={n != null ? fmtCost(n) : 'no data'}
            tone={warn ? 'waiting' : undefined}
            // Until usage loads, an empty block holds the sparkline's height so the context line below it does not move.
            extra={spark.length > 0 ? <Sparkline values={spark} budget={budget} label={`Estimated cost, last ${spark.length} days`} /> : !u && <span className="dg-spark" style={{ height: 36 }} aria-hidden />}
            context={statusText && r === 'today' ? statusText
              : n == null ? 'Reading usage history...'
              : warn ? `Over the ${fmtCost(budget!)} daily budget`
              : r === 'today' && share != null ? `${share}% of ${fmtCost(budget!)} budget`
              : set ? set.name
              : change(r, 'cost', n) ?? (r === 'today' ? 'Since midnight' : RANGE_LABEL[r])} />,
        );
      }
      case 'tokensToday': {
        const r = rng;
        const when = set ? set.name : RANGE_LABEL[r].toLowerCase();
        const tu = usageFor(r, u, !set);
        const val = tu?.tokens ?? null;
        const byModel = tu?.byModel;
        const count = byModel ? Object.keys(byModel).length : 0;
        const hold = !tu || (r === 'today' && (phase === 'loading' || !usageSettled));
        return wrap(
          <Tile value={val == null ? DASH : fmtTokens(val)} label={`Tokens, ${when} (excl. cache reads)`} short="Tokens" icon={Hash} ariaValue={val != null ? fmtTokens(val) : 'no data'} title={HOME_USAGE_BASIS}
            context={statusText && r === 'today' ? statusText : tu ? (set ? null : change(r, 'tokens', val)) ?? `Across ${count} model${count === 1 ? '' : 's'}` : 'Reading usage history...'}
            extra={hold ? <div style={{ height: 28 }} aria-hidden /> : byModel && count > 0 && <Donut size={88} format={fmtTokens} rows={Object.entries(byModel).map(([m, t]) => ({ key: m, label: modelLabel(m), value: t, color: modelColor(m) }))} />} />,
        );
      }
      case 'stats':
        return wrap(
          <div className="hm-stats" role="group" aria-label="Chats finished and first reply">
            <span title="Chats finished"><CircleCheck size={16} aria-hidden /><b>{int(done)}</b> done</span>
            <span title="Chats failed" style={{ color: failed > 0 ? 'var(--waiting)' : undefined }}><CircleAlert size={16} aria-hidden /><b style={{ color: failed > 0 ? 'var(--waiting)' : 'var(--text)' }}>{m ? failed : DASH}</b> failed</span>
            <span title="Median first reply"><Timer size={16} aria-hidden /><b>{reply == null ? DASH : fmtSecs(reply)}</b> reply</span>
            <span title="PCs active"><Monitor size={16} aria-hidden /><b>{online.length}</b> on</span>
          </div>,
        );
      case 'activity':
        return wrap(
          <Section id="hm-act" title="Activity, last 2 hours" meta={
            <span className="hm-legend">
              {hosts.map((host, i) => <span key={host}><i aria-hidden style={{ width: 16, borderTop: `2px ${i ? 'dashed' : 'solid'} ${hostColor(host)}` }} />{host} ({i ? 'dashed' : 'solid'}){statusText || data.some(b => b[host] > 0) ? '' : ': No activity'}</span>)}
            </span>
          }>
            {data.length ? <ChartBoundary height={240}><Suspense fallback={<div style={{ height: 240 }} />}><ActivityChart data={data} hosts={hosts} /></Suspense></ChartBoundary> : <p className="hm-empty" style={{ height: 240, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{statusText ?? 'No activity yet'}</p>}
          </Section>,
        );
      case 'recent':
        return wrap(recent.length
          ? <RecentTimeline chats={recent} now={now} onOpen={onOpen} showHost={hosts.length > 1} />
          : <Section id="hm-recent" title="Recent chats"><p className="hm-empty">{statusText ?? 'No chats yet'}</p></Section>);
      case 'today':
        return wrap(<TodaySummary facts={facts} changes={m?.changes ?? []} pulls={pulls} now={now} />);
      case 'cloudAgents':
        return wrap(<CloudAgentsWidget localRunning={workingNow.agents} local={chats.filter(c => !c.empty && !c.archived).slice(0, 20).map(c => ({ id: c.key, name: c.title, status: c.status, startedAt: c.since, durationMs: Math.max(0, c.last - c.since) }))} />);
      case 'costByProject':
        return wrap(<CostByProjectWidget facts={fx} now={minute} range={rng} />);
      case 'productivity':
        return wrap(<ProductivityWidget state={state} usage={u} facts={fx} now={now} range={rng} />);
      case 'timeByProject':
        return wrap(<TimeByProjectWidget state={state} usage={u} facts={fx} now={now} range={rng} />);
      case 'liveStrip':
        return wrap(<LiveStripWidget activity={act} now={minute} />);
      case 'usageGraph':
        return wrap(<UsageGraphWidget usage={u} now={minute} resolve={resolveChat} onOpen={onOpen} />);
      case 'repoGraphs':
        return wrap(<RepoGraphsWidget repos={repos} now={minute} tall={tall} />);
      case 'costByDay':
        return wrap(<CostByDayWidget usage={u} now={minute} range={rng} win={win} budget={budget} onBudget={setBudget} />);
      case 'models':
        return wrap(<ModelsWidget usage={u} now={minute} range={rng} showCost={showCost} />);
      case 'agentOutcomes':
        return wrap(<AgentsWidget usage={u} now={minute} range={rng} />);
      case 'folders':
        return wrap(<FoldersWidget usage={u} now={minute} range={rng} tall={tall} showCost={showCost} />);
      case 'month':
        return wrap(<MonthWidget usage={u} now={minute} budget={budget} />);
      case 'topChats':
        return wrap(<TopChatsWidget usage={u} facts={fx} now={minute} range={rng} resolve={resolveChat} onOpen={onOpen} tall={tall} />);
      case 'hours':
        return wrap(<HoursWidget usage={u} now={minute} range={rng} />);
      case 'tools':
        return wrap(<ToolsWidget usage={u} now={minute} range={rng} tall={tall} />);
      case 'cache':
        return wrap(<CacheWidget usage={u} now={minute} range={rng} win={win} />);
      case 'agentTime':
        return wrap(<AgentTimeWidget usage={u} facts={fx} now={minute} range={rng} win={win} />);
      default:
        return null;
    }
  };

  const picker = <LayoutPicker names={dash.layoutNames} active={dash.activeLayout} custom={dash.isCustom} editing={dash.editing}
    onPick={dash.applyLayout} onSaveAs={dash.saveAs} onDelete={dash.removeLayout} onExport={dash.exportLayout} onImport={dash.importLayout} />;
  const offlineInfo = unavailable ? <Info text="Server cannot be reached. Retrying automatically." label="About the connection" /> : null;
  const addWidget = <Button icon={Plus} onClick={() => setAdding(true)}>Add widget</Button>;
  const headerActions = dash.editing ? (
    <div className="hm-dash-actions">
      {offlineInfo}
      {picker}
      {addWidget}
      <Button onClick={() => setManaging(true)}>Data sets</Button>
      <Button onClick={() => setBuilder({})}>Add chart</Button>
      <Button onClick={dash.reset}>Reset</Button>
      <Button variant="primary" className="hm-dash-primary" onClick={() => dash.setEditing(false)}>Done</Button>
    </div>
  ) : (
    <div className="hm-dash-actions">
      {offlineInfo}
      <RangeSegment value={dash.commonRange} onChange={dash.setAllRanges} />
      {addWidget}
      <LayoutMenu names={dash.layoutNames} active={dash.activeLayout} onPick={dash.applyLayout} onEdit={() => dash.setEditing(true)} label="Layout and edit" />
    </div>
  );

  return (
    <div className="h-full overflow-y-auto dg-pane">
      <div className="dg-field-pin" aria-hidden><div className="dg-field" /></div>
      <style>{homeCss + dashCss + moreCss + timeCss + toolCss + skeletonCss + dataSetCss + customCss + homeFixCss}</style>
      <span role="status" aria-live="polite" className="sr-only">{labelRanges(dash.announce)}</span>
      <div className="hm-page dg-page">
        <PageHeader title={greeting(user, new Date(now))} subtitle={date} actions={headerActions} />
        {!dash.editing && (
          <div className="dg-slab-wrap">
            <div className="dg-slab cg-glass" role="group" aria-label="Today at a glance">
              {slab.map(({ key, label, Icon, value, word, tone }) => (
                <div key={key} className="dg-slab-fig" role="group" aria-label={`${label}: ${value}`} style={{ color: tone }}>
                  <span className="dg-slab-chip"><Icon size={26} aria-hidden /></span>
                  <span className="dg-slab-num">{value}</span>
                  <span className="dg-slab-word">{word}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="dg-grid-wrap">
          <div className="hm-dash-grid">
            {dash.visible.map((row, index) => renderWidget(row.id, index))}
          </div>
        </div>
        <GlassOverlay open={adding} onClose={() => setAdding(false)} labelledBy="hm-dash-tray-title" className="dt-tray-overlay">
          <AddWidgetTray hidden={dash.hidden} onAdd={dash.show} labelOf={dash.labelOf} onClose={() => setAdding(false)} />
        </GlassOverlay>
        {managing && <DataSetManager dataSets={dash.dataSets} facts={facts} onSave={dash.saveDataSet} onDelete={dash.deleteDataSet} onClose={() => setManaging(false)} />}
        {builder && (
          <CustomChartBuilder dataSets={dash.dataSets} facts={facts} initial={builder.initial} full={dash.charts.length >= MAX_SETS}
            onSave={(c) => { if (dash.charts.some((x) => x.id === c.id)) dash.updateChart(c); else dash.addChart(c); setBuilder(null); }}
            onClose={() => setBuilder(null)} />
        )}
      </div>
    </div>
  );
}

export default Home;
