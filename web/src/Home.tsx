import { useMemo, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { State } from './shared';
import { PageHeader } from './ui/PageHeader';
import { leafIn, leafSpring, leafStagger } from './ui/motion';
import { HostActivityChart, TrendChart, type HomeBucket } from './Charts';
import { Changes, MiniBars, PullList, TokenBar, fmtCost, fmtSecs, fmtTokens, useAnimatedNumber, useHistory, usePoll, type Metrics, type Pull } from './components/homeParts';
import { homeCss } from './components/homeStyles';
import { AddWidgetTray } from './dashboard/AddWidgetTray';
import { DashboardWidget } from './dashboard/DashboardWidget';
import { useDashboardLayout } from './dashboard/useDashboardLayout';
import type { Days7Metric, HomeRangeMetrics, IndicatorTileId, WidgetId } from './dashboard/types';

const M_KEYS = ['agentsWorking', 'waitingOnYou', 'tokensToday', 'costToday'];
const P_KEYS = ['pulls'];
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const total = (b: { byHost: Record<string, number> }) => sum(Object.values(b.byHost ?? {}));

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

function numFromDays7(v: Days7Metric | undefined): number | null {
  if (v == null) return null;
  return typeof v === 'number' ? v : v.total;
}

function tokensFromDays7(v: Days7Metric | undefined): { total: number; byModel: Record<string, number> } | null {
  if (v == null) return null;
  if (typeof v === 'number') return { total: v, byModel: {} };
  return { total: v.total, byModel: v.byModel ?? {} };
}

function hasDays7(rangeMetrics: HomeRangeMetrics | undefined, id: IndicatorTileId) {
  return rangeMetrics?.[id]?.days7 != null;
}

function Tile({ value, label, trend, trendColor, numColor, chart, ariaValue }: {
  value: string; label: string; trend: string; trendColor?: string; numColor?: string; chart?: ReactNode; ariaValue: string;
}) {
  const reduce = useReducedMotion();
  const v = reduce ? { hidden: { opacity: 0 }, shown: { opacity: 1 } } : leafIn;
  return (
    <motion.div variants={v} className="hm-tile" role="group" aria-label={`${label}: ${ariaValue}`}>
      <div className="hm-tile-main">
        <div className="hm-num" style={{ color: numColor }}>{value}</div>
        <p className="hm-label">{label}</p>
        <p className="hm-trend" style={{ color: trendColor }}>{trend}</p>
      </div>
      {chart}
    </motion.div>
  );
}

export function Home(props: HomeProps) {
  const { now, rangeMetrics } = props;
  const reduce = useReducedMotion();
  const dash = useDashboardLayout();
  const m = usePoll<Metrics>('/api/metrics', 5000, M_KEYS);
  const pr = usePoll<{ pulls: Pull[] }>('/api/pulls', 60000, P_KEYS);

  const hWorking = useHistory(m, m ? m.agentsWorking : null);
  const hWaiting = useHistory(m, m ? m.waitingOnYou : null);
  const hCost = useHistory(m, m ? m.costToday : null);
  const hReply = useHistory(m, m && m.medianFirstReplyMs > 0 ? m.medianFirstReplyMs : null);
  const working = useAnimatedNumber(m ? m.agentsWorking : null);
  const waiting = useAnimatedNumber(m ? m.waitingOnYou : null);
  const tokens = useAnimatedNumber(m ? m.tokensToday.total : null);
  const cost = useAnimatedNumber(m ? m.costToday : null);
  const done = useAnimatedNumber(m ? m.chatsFinished : null);
  const reply = useAnimatedNumber(m && m.medianFirstReplyMs > 0 ? m.medianFirstReplyMs : null);

  const act = m?.activity;
  const data: HomeBucket[] = useMemo(
    () => (act ?? []).map((b) => ({ t: b.t, 'MAIN-PC': b.byHost?.['MAIN-PC'] ?? 0, 'STREAM-PC': b.byHost?.['STREAM-PC'] ?? 0 })), [act]);
  const online = (['MAIN-PC', 'STREAM-PC'] as const).filter((h) => data.slice(-15).some((b) => b[h] > 0)).length;
  const bars = useMemo(() => {
    const a = act ?? [];
    const n = 8, size = Math.max(1, Math.floor(a.length / n));
    return Array.from({ length: n }, (_, i) => sum(a.slice(a.length - (n - i) * size, a.length - (n - i - 1) * size).map(total)));
  }, [act]);
  const last = sum((act ?? []).slice(-60).map(total)), prev = sum((act ?? []).slice(-120, -60).map(total));
  const agentTrend = !act || act.length === 0 ? '' : last > prev * 1.2 ? 'Busier than last hour' : last < prev * 0.8 ? 'Quieter than last hour' : 'Steady this hour';

  const dashChar = '-';
  const int = (v: number | null) => (v == null ? dashChar : String(Math.round(v)));
  const wait = m?.waitingOnYou ?? 0;
  const failed = m?.chatsFailed ?? 0;
  const models = m ? Object.keys(m.tokensToday.byModel).length : 0;
  const weekday = new Date(now).toLocaleDateString([], { weekday: 'long' });

  const tileRange = (id: IndicatorTileId) => {
    const item = dash.items.find((i) => i.id === id);
    const want7 = item?.range === 'days7' && hasDays7(rangeMetrics, id);
    return want7 ? 'days7' as const : 'today' as const;
  };

  const renderWidget = (id: WidgetId, index: number) => {
    const item = dash.items.find((i) => i.id === id)!;
    const wrap = (body: ReactNode, className?: string) => (
      <DashboardWidget
        key={id}
        item={item}
        index={index}
        total={dash.visible.length}
        editing={dash.editing}
        canRange={id !== 'activity' && id !== 'pulls' && id !== 'changes' && hasDays7(rangeMetrics, id)}
        onSize={(s) => dash.setSize(id, s)}
        onHide={() => dash.hide(id)}
        onRange={(r) => dash.setRange(id, r)}
        onDrop={dash.dropOn}
        onMoveKey={(wid, d) => dash.moveByKey(wid as WidgetId, d)}
        className={className}
      >
        {body}
      </DashboardWidget>
    );

    switch (id) {
      case 'agentsWorking': {
        const r = tileRange('agentsWorking');
        const n = r === 'days7' ? numFromDays7(rangeMetrics?.agentsWorking?.days7) : working;
        const live = r === 'today' ? m?.agentsWorking : numFromDays7(rangeMetrics?.agentsWorking?.days7);
        return wrap(
          <Tile value={int(n)} label="Agents working now" trend={r === 'days7' ? 'Last 7 days' : (agentTrend || 'No data yet')} ariaValue={live != null ? String(live) : 'no data'}
            chart={r === 'today' && hWorking.length >= 2 ? <TrendChart values={hWorking} color="var(--working)" kind="bars" /> : r === 'today' && act && act.length ? <MiniBars values={bars} color="var(--working)" /> : undefined} />,
        );
      }
      case 'waitingOnYou': {
        const r = tileRange('waitingOnYou');
        const n = r === 'days7' ? numFromDays7(rangeMetrics?.waitingOnYou?.days7) : waiting;
        const w = r === 'days7' ? (numFromDays7(rangeMetrics?.waitingOnYou?.days7) ?? 0) : wait;
        return wrap(
          <Tile value={int(n)} label="Waiting on you" trend={r === 'days7' ? 'Last 7 days' : (w > 0 ? 'Needs a reply' : m ? 'Nothing waiting' : 'No data yet')}
            numColor={w > 0 ? 'var(--waiting)' : undefined} trendColor={w > 0 ? 'var(--waiting)' : undefined} ariaValue={m || r === 'days7' ? String(w) : 'no data'}
            chart={r === 'today' ? <TrendChart values={hWaiting} color="var(--waiting)" kind="area" /> : undefined} />,
        );
      }
      case 'tokensToday': {
        const r = tileRange('tokensToday');
        const tok7 = tokensFromDays7(rangeMetrics?.tokensToday?.days7);
        const val = r === 'days7' ? tok7?.total ?? null : tokens;
        const byModel = r === 'days7' ? tok7?.byModel : m?.tokensToday.byModel;
        const modelCount = byModel ? Object.keys(byModel).length : models;
        return wrap(
          <Tile value={val == null ? dashChar : fmtTokens(val)} label="Tokens today" trend={r === 'days7' ? 'Last 7 days' : (m ? `Across ${modelCount} model${modelCount === 1 ? '' : 's'}` : 'No data yet')}
            ariaValue={val != null ? fmtTokens(val) : 'no data'} chart={byModel ? <TokenBar byModel={byModel} /> : undefined} />,
        );
      }
      case 'costToday': {
        const r = tileRange('costToday');
        const n = r === 'days7' ? numFromDays7(rangeMetrics?.costToday?.days7) : cost;
        return wrap(
          <Tile value={n == null ? dashChar : fmtCost(n)} label="Cost today" trend={r === 'days7' ? 'Last 7 days' : (m ? 'Estimated from tokens' : 'No data yet')}
            ariaValue={n != null ? fmtCost(n) : 'no data'} chart={r === 'today' ? <TrendChart values={hCost} color="var(--accent)" kind="line" /> : undefined} />,
        );
      }
      case 'chatsFinished': {
        const r = tileRange('chatsFinished');
        const n = r === 'days7' ? numFromDays7(rangeMetrics?.chatsFinished?.days7) : done;
        return wrap(
          <Tile value={int(n)} label="Chats finished" trend={r === 'days7' ? 'Last 7 days' : (failed > 0 ? `${failed} failed` : m ? 'None failed' : 'No data yet')}
            trendColor={failed > 0 && r === 'today' ? 'var(--waiting)' : undefined} ariaValue={m || r === 'days7' ? `${n ?? 0}, ${failed} failed` : 'no data'}
            chart={r === 'today' && m ? <MiniBars values={[m.chatsFinished, failed]} color="var(--done)" width={36} /> : undefined} />,
        );
      }
      case 'medianFirstReply': {
        const r = tileRange('medianFirstReply');
        const ms = r === 'days7' ? numFromDays7(rangeMetrics?.medianFirstReply?.days7) : reply;
        return wrap(
          <Tile value={ms == null ? dashChar : fmtSecs(ms)} label="Median first reply" trend={r === 'days7' ? 'Last 7 days' : (m && m.medianFirstReplyMs > 0 ? 'From prompt to first token' : 'No replies yet')}
            ariaValue={ms != null ? fmtSecs(ms) : 'no data'} chart={r === 'today' ? <TrendChart values={hReply} color="var(--working)" kind="bars" /> : undefined} />,
        );
      }
      case 'activity':
        return wrap(
          <section className="hm-card hm-card-tall" aria-labelledby="hm-act">
            <div className="hm-card-head">
              <h2 id="hm-act">Activity, last 2 hours</h2>
              <div className="hm-legend">
                <span><i className="hm-dot" style={{ background: 'var(--main)' }} />MAIN-PC</span>
                <span><i className="hm-dot" style={{ background: 'var(--stream)' }} />STREAM-PC</span>
              </div>
            </div>
            {data.length ? <HostActivityChart data={data} /> : <p className="hm-empty" style={{ padding: '80px 0', textAlign: 'center' }}>No activity yet</p>}
          </section>,
        );
      case 'pulls':
        return wrap(
          <section className="hm-card" aria-labelledby="hm-pr">
            <div className="hm-card-head"><h2 id="hm-pr">Pull requests</h2></div>
            <PullList pulls={pr?.pulls ?? []} />
          </section>,
        );
      case 'changes':
        return wrap(
          <section className="hm-card" aria-labelledby="hm-ch">
            <div className="hm-card-head"><h2 id="hm-ch">What changed today</h2></div>
            <Changes changes={m?.changes ?? []} />
          </section>,
        );
      default:
        return null;
    }
  };

  const headerActions = dash.editing ? (
    <div className="hm-dash-actions">
      <button type="button" className="hm-dash-primary" onClick={() => dash.setEditing(false)}>Done</button>
      <button type="button" onClick={dash.reset}>Reset to default</button>
    </div>
  ) : (
    <div className="hm-dash-actions">
      <button type="button" onClick={() => dash.setEditing(true)}>Edit dashboard</button>
    </div>
  );

  return (
    <div className="h-full overflow-y-auto">
      <style>{homeCss}</style>
      <span role="status" aria-live="polite" className="sr-only">{dash.announce}</span>
      <div className="mx-auto max-w-[1400px]" style={{ padding: '24px 32px' }}>
        <PageHeader title="Home" subtitle={`${weekday}, ${online} PC${online === 1 ? '' : 's'} online`} actions={headerActions} />
        <motion.div
          className="hm-dash-grid"
          layout={!reduce}
          transition={reduce ? { duration: 0 } : leafSpring}
          variants={reduce ? { hidden: {}, shown: {} } : leafStagger}
          initial="hidden"
          animate="shown"
          style={{ marginTop: 16 }}
        >
          {dash.visible.map((row, index) => renderWidget(row.id, index))}
        </motion.div>
        {dash.editing && <AddWidgetTray hidden={dash.hidden} onAdd={dash.show} />}
      </div>
    </div>
  );
}
