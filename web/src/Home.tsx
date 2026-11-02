import { useMemo, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { State } from './shared';
import { PageHeader } from './ui/PageHeader';
import { leafIn, leafSpring, leafStagger } from './ui/motion';
import { HostActivityChart, type HomeBucket } from './Charts';
import { RecentChats, TodayList, TokenBar, fmtCost, fmtSecs, fmtTokens, useAnimatedNumber, useMetrics, usePoll, type Metrics, type Pull } from './components/homeParts';
import { estimatedCost, ESTIMATED_COST_BASIS, isWorking, TOKEN_BASIS } from './numbers';
import { homeCss } from './components/homeStyles';
import { mergeLive } from './Sidebar';
import { useLiveSessions, useTitles } from './useSession';
import { AddWidgetTray } from './dashboard/AddWidgetTray';
import { DashboardWidget } from './dashboard/DashboardWidget';
import { useDashboardLayout } from './dashboard/useDashboardLayout';
import type { Days7Metric, HomeRangeMetrics, IndicatorTileId, WidgetId } from './dashboard/types';

const P_KEYS = ['pulls'];
const HOSTS = ['MAIN-PC', 'STREAM-PC'] as const;
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const total = (b: { byHost: Record<string, number> }) => sum(Object.values(b.byHost ?? {}));
const DASH = '-';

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

/** "2 agents working on MAIN-PC. Nothing is waiting on you." */
function situation(m: Metrics | null, hosts: string[]): string {
  if (!m) return 'Waiting for the first metrics.';
  const n = m.agentsWorking;
  const where = hosts.length === 2 ? 'both PCs' : hosts[0] ?? '';
  const first = n === 0 ? 'No agents working.' : `${n} agent${n === 1 ? '' : 's'} working${where ? ` on ${where}` : ''}.`;
  const w = m.waitingOnYou;
  const second = w === 0 ? 'Nothing is waiting on you.' : `${w} chat${w === 1 ? ' is' : 's are'} waiting on you.`;
  return `${first} ${second}`;
}

function Tile({ value, label, context, tone, extra, ariaValue, title }: {
  value: string; label: string; context: string; tone?: 'waiting'; extra?: ReactNode; ariaValue: string; title?: string;
}) {
  const reduce = useReducedMotion();
  const v = reduce ? { hidden: { opacity: 0 }, shown: { opacity: 1 } } : leafIn;
  const color = tone === 'waiting' ? 'var(--waiting)' : undefined;
  return (
    <motion.div variants={v} className="hm-tile" role="group" title={title} aria-label={`${label}: ${ariaValue}`}>
      <p className="hm-label" style={{ whiteSpace: 'normal' }}>{label}</p>
      <div className="hm-num" style={{ color }}>{value}</div>
      {extra}
      <p className="hm-context" style={{ color }}>{context}</p>
    </motion.div>
  );
}

function Section({ id, title, meta, children }: { id: string; title: string; meta?: ReactNode; children: ReactNode }) {
  const reduce = useReducedMotion();
  const v = reduce ? { hidden: { opacity: 0 }, shown: { opacity: 1 } } : leafIn;
  return (
    <motion.section variants={v} className="hm-section" aria-labelledby={id}>
      <div className="hm-section-head">
        <h2 id={id}>{title}</h2>
        {meta && <span className="hm-section-meta">{meta}</span>}
      </div>
      {children}
    </motion.section>
  );
}

export function Home(props: HomeProps) {
  const { state, now, rangeMetrics, onOpen } = props;
  const reduce = useReducedMotion();
  const dash = useDashboardLayout();
  const m = useMetrics();
  const pr = usePoll<{ pulls: Pull[] }>('/api/pulls', 300_000, P_KEYS);
  const { sessions: lives } = useLiveSessions();
  const titles = useTitles();

  const working = useAnimatedNumber(m ? m.agentsWorking : null);
  const waiting = useAnimatedNumber(m ? m.waitingOnYou : null);
  const tokens = useAnimatedNumber(m ? m.tokensToday.total : null);
  const cost = useAnimatedNumber(m ? estimatedCost(null, null, m.tokensToday.tokensByModel) : null);
  const done = useAnimatedNumber(m ? m.chatsFinished : null);
  const reply = useAnimatedNumber(m && m.medianFirstReplyMs > 0 ? m.medianFirstReplyMs : null);

  const act = m?.activity;
  const data: HomeBucket[] = useMemo(
    () => (act ?? []).map((b) => ({ t: b.t, 'MAIN-PC': b.byHost?.['MAIN-PC'] ?? 0, 'STREAM-PC': b.byHost?.['STREAM-PC'] ?? 0 })), [act]);
  const online = HOSTS.filter((h) => data.slice(-15).some((b) => b[h] > 0));
  const last = sum((act ?? []).slice(-60).map(total)), prev = sum((act ?? []).slice(-120, -60).map(total));
  const agentTrend = !act || act.length === 0 ? 'No data yet' : last > prev * 1.2 ? 'Busier than last hour' : last < prev * 0.8 ? 'Quieter than last hour' : 'Steady this hour';

  const workingHosts = useMemo(
    () => HOSTS.filter((h) => Object.values(state.sessions).some((s) => s.host === h
      && [s, ...Object.values(s.subagents)].some(w => isWorking(w, now)))), [state.sessions, now]);
  const recent = useMemo(
    () => mergeLive(state, lives, titles).filter((r) => !r.empty && !r.archived).slice(0, 5), [state, lives, titles]);

  const int = (v: number | null) => (v == null ? DASH : String(Math.round(v)));
  const wait = m?.waitingOnYou ?? 0;
  const failed = m?.chatsFailed ?? 0;
  const date = new Date(now).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });

  const tileRange = (id: IndicatorTileId) => {
    const item = dash.items.find((i) => i.id === id);
    return item?.range === 'days7' && hasDays7(rangeMetrics, id) ? 'days7' as const : 'today' as const;
  };

  const renderWidget = (id: WidgetId, index: number) => {
    const item = dash.items.find((i) => i.id === id)!;
    const isTile = id === 'agentsWorking' || id === 'waitingOnYou' || id === 'costToday' || id === 'tokensToday';
    const wrap = (body: ReactNode) => (
      <DashboardWidget
        key={id}
        item={item}
        index={index}
        total={dash.visible.length}
        editing={dash.editing}
        canRange={isTile && hasDays7(rangeMetrics, id as IndicatorTileId)}
        onSize={(s) => dash.setSize(id, s)}
        onHide={() => dash.hide(id)}
        onRange={(r) => dash.setRange(id, r)}
        onDrop={dash.dropOn}
        onMoveKey={(wid, d) => dash.moveByKey(wid as WidgetId, d)}
      >
        {body}
      </DashboardWidget>
    );

    switch (id) {
      case 'agentsWorking': {
        const r = tileRange('agentsWorking');
        const n = r === 'days7' ? numFromDays7(rangeMetrics?.agentsWorking?.days7) : working;
        const where = workingHosts.length === 2 ? 'Both PCs' : workingHosts[0];
        return wrap(
          <Tile value={int(n)} label="Working now" ariaValue={n != null ? String(Math.round(n)) : 'no data'}
            context={r === 'days7' ? 'Last 7 days' : m && m.agentsWorking > 0 && where ? `${where}, ${agentTrend.toLowerCase()}` : agentTrend} />,
        );
      }
      case 'waitingOnYou': {
        const r = tileRange('waitingOnYou');
        const n = r === 'days7' ? numFromDays7(rangeMetrics?.waitingOnYou?.days7) : waiting;
        const w = r === 'days7' ? (n ?? 0) : wait;
        return wrap(
          <Tile value={int(n)} label="Waiting on you" tone={w > 0 ? 'waiting' : undefined} ariaValue={m || r === 'days7' ? String(w) : 'no data'}
            context={r === 'days7' ? 'Last 7 days' : w > 0 ? 'Needs a reply' : m ? 'Nothing waiting' : 'No data yet'} />,
        );
      }
      case 'costToday': {
        const r = tileRange('costToday');
        const n = r === 'days7' ? numFromDays7(rangeMetrics?.costToday?.days7) : cost;
        return wrap(
          <Tile value={n == null ? DASH : fmtCost(n)} label="Estimated cost" title={ESTIMATED_COST_BASIS} ariaValue={n != null ? fmtCost(n) : 'no data'}
            context={r === 'days7' ? 'Last 7 days' : m ? 'Today, includes cache reads' : 'No data yet'} />,
        );
      }
      case 'tokensToday': {
        const r = tileRange('tokensToday');
        const tok7 = tokensFromDays7(rangeMetrics?.tokensToday?.days7);
        const val = r === 'days7' ? tok7?.total ?? null : tokens;
        const byModel = r === 'days7' ? tok7?.byModel : m?.tokensToday.byModel;
        const count = byModel ? Object.keys(byModel).length : 0;
        return wrap(
          <Tile value={val == null ? DASH : fmtTokens(val)} label={`Tokens ${r === 'days7' ? 'last 7 days' : 'today'} (${TOKEN_BASIS})`} ariaValue={val != null ? fmtTokens(val) : 'no data'}
            context={r === 'days7' ? 'Last 7 days' : m ? `Across ${count} model${count === 1 ? '' : 's'}` : 'No data yet'}
            extra={byModel ? <TokenBar byModel={byModel} /> : undefined} />,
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
              {HOSTS.map(host => <span key={host}><i className="hm-dot" style={{ background: host === 'MAIN-PC' ? 'var(--main)' : 'var(--stream)' }} />{host}{data.some(b => b[host] > 0) ? '' : ': No activity'}</span>)}
            </span>
          }>
            {data.length ? <HostActivityChart data={data} /> : <p className="hm-empty" style={{ height: 160, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>No activity yet</p>}
          </Section>,
        );
      case 'recent':
        return wrap(
          <Section id="hm-recent" title="Recent chats">
            <RecentChats chats={recent} now={now} onOpen={onOpen} />
          </Section>,
        );
      case 'today':
        return wrap(
          <Section id="hm-today" title="Today" meta={pr?.pulls.length ? `${pr.pulls.length} pull request${pr.pulls.length === 1 ? '' : 's'}` : undefined}>
            <TodayList changes={m?.changes ?? []} pulls={pr?.pulls ?? []} />
          </Section>,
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
      <div className="hm-page mx-auto max-w-[1400px]" style={{ padding: '24px 32px' }}>
        <PageHeader title={situation(m, workingHosts)} subtitle={date} actions={headerActions} />
        <motion.div
          className="hm-dash-grid"
          layout={!reduce}
          transition={reduce ? { duration: 0 } : leafSpring}
          variants={reduce ? { hidden: {}, shown: {} } : leafStagger}
          initial="hidden"
          animate="shown"
          style={{ marginTop: 20 }}
        >
          {dash.visible.map((row, index) => renderWidget(row.id, index))}
        </motion.div>
        {dash.editing && <AddWidgetTray hidden={dash.hidden} onAdd={dash.show} />}
      </div>
    </div>
  );
}
