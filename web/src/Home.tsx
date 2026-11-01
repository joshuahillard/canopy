import { useMemo, useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { PageHeader } from './ui/PageHeader';
import { leafIn, leafStagger } from './ui/motion';
import { HostActivityChart, TrendChart, type HomeBucket } from './Charts';
import { Changes, MiniBars, PullList, TokenBar, fmtCost, fmtSecs, fmtTokens, useAnimatedNumber, useHistory, usePoll, type Metrics, type Pull } from './components/homeParts';
import { homeCss } from './components/homeStyles';

const M_KEYS = ['agentsWorking', 'waitingOnYou', 'tokensToday', 'costToday'];
const P_KEYS = ['pulls'];
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const total = (b: { byHost: Record<string, number> }) => sum(Object.values(b.byHost ?? {}));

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

export function Home(_props: { [k: string]: unknown }) {
  const reduce = useReducedMotion();
  const [now] = useState(() => new Date());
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

  const dash = '-';
  const int = (v: number | null) => (v == null ? dash : String(Math.round(v)));
  const wait = m?.waitingOnYou ?? 0;
  const failed = m?.chatsFailed ?? 0;
  const models = m ? Object.keys(m.tokensToday.byModel).length : 0;
  const weekday = now.toLocaleDateString([], { weekday: 'long' });

  return (
    <div className="h-full overflow-y-auto">
      <style>{homeCss}</style>
      <div className="mx-auto max-w-[1400px]" style={{ padding: '24px 32px' }}>
        <PageHeader title="Home" subtitle={`${weekday}, ${online} PC${online === 1 ? '' : 's'} online`} />
        <motion.div className="hm-grid" variants={reduce ? { hidden: {}, shown: {} } : leafStagger} initial="hidden" animate="shown" style={{ marginTop: 16 }}>
          <Tile value={int(working)} label="Agents working now" trend={agentTrend || 'No data yet'} ariaValue={m ? String(m.agentsWorking) : 'no data'}
            chart={hWorking.length >= 2 ? <TrendChart values={hWorking} color="var(--working)" kind="bars" /> : act && act.length ? <MiniBars values={bars} color="var(--working)" /> : undefined} />
          <Tile value={int(waiting)} label="Waiting on you" trend={wait > 0 ? 'Needs a reply' : m ? 'Nothing waiting' : 'No data yet'}
            numColor={wait > 0 ? 'var(--waiting)' : undefined} trendColor={wait > 0 ? 'var(--waiting)' : undefined} ariaValue={m ? String(wait) : 'no data'}
            chart={<TrendChart values={hWaiting} color="var(--waiting)" kind="area" />} />
          <Tile value={tokens == null ? dash : fmtTokens(tokens)} label="Tokens today" trend={m ? `Across ${models} model${models === 1 ? '' : 's'}` : 'No data yet'}
            ariaValue={m ? fmtTokens(m.tokensToday.total) : 'no data'} chart={m ? <TokenBar byModel={m.tokensToday.byModel} /> : undefined} />
          <Tile value={cost == null ? dash : fmtCost(cost)} label="Cost today" trend={m ? 'Estimated from tokens' : 'No data yet'} ariaValue={m ? fmtCost(m.costToday) : 'no data'}
            chart={<TrendChart values={hCost} color="var(--accent)" kind="line" />} />
          <Tile value={int(done)} label="Chats finished" trend={failed > 0 ? `${failed} failed` : m ? 'None failed' : 'No data yet'}
            trendColor={failed > 0 ? 'var(--waiting)' : undefined} ariaValue={m ? `${m.chatsFinished}, ${failed} failed` : 'no data'}
            chart={m ? <MiniBars values={[m.chatsFinished, failed]} color="var(--done)" width={36} /> : undefined} />
          <Tile value={reply == null ? dash : fmtSecs(reply)} label="Median first reply" trend={m && m.medianFirstReplyMs > 0 ? 'From prompt to first token' : 'No replies yet'}
            ariaValue={m && m.medianFirstReplyMs > 0 ? fmtSecs(m.medianFirstReplyMs) : 'no data'}
            chart={<TrendChart values={hReply} color="var(--working)" kind="bars" />} />
        </motion.div>

        <div className="hm-lower">
          <section className="hm-card" aria-labelledby="hm-act">
            <div className="hm-card-head">
              <h2 id="hm-act">Activity, last 2 hours</h2>
              <div className="hm-legend">
                <span><i className="hm-dot" style={{ background: 'var(--main)' }} />MAIN-PC</span>
                <span><i className="hm-dot" style={{ background: 'var(--stream)' }} />STREAM-PC</span>
              </div>
            </div>
            {data.length ? <HostActivityChart data={data} /> : <p className="hm-empty" style={{ padding: '80px 0', textAlign: 'center' }}>No activity yet</p>}
          </section>
          <div className="hm-col">
            <section className="hm-card" aria-labelledby="hm-pr">
              <div className="hm-card-head"><h2 id="hm-pr">Pull requests</h2></div>
              <PullList pulls={pr?.pulls ?? []} />
            </section>
            <section className="hm-card" aria-labelledby="hm-ch">
              <div className="hm-card-head"><h2 id="hm-ch">What changed today</h2></div>
              <Changes changes={m?.changes ?? []} />
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
