// Dev-only preview of every dashboard tile with a year of seeded sample data. Not imported by the app.
// Mount with: createRoot(el).render(<DashPreview />) after injecting `dashCss` into a <style>.
import { type ReactNode, useMemo, useState } from 'react';
import { BlockGraph, dayKey } from './BlockGraph';
import { AgentOutcomes, type CostDay, CostByDayChart, FolderList, LiveStrip, ModelTable, modelLabel } from './UsageCharts';
import { dashCss } from './dashCss';
import { fmtCost, fmtTokens } from '../components/homeParts';

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MODEL_IDS = ['claude-opus-5-5', 'claude-fable-5-1', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'gpt-6-astra', 'gpt-6.1-sol', 'grok-4.7-high'];
const PRICE: Record<string, number> = { 'claude-opus-5-5': 15, 'claude-fable-5-1': 20, 'claude-sonnet-5-5': 3, 'claude-haiku-5-5': 0.8, 'gpt-6-astra': 12, 'gpt-6.1-sol': 4, 'grok-4.7-high': 5 };
const FOLDERS = ['C:/Users/joshb/Documents/Personal/agent-watch', 'C:/Users/joshb/Documents/Personal/two-pc', 'C:/Users/joshb/Documents/Library Nook', 'C:/Users/joshb/agent-rules', 'C:/Users/joshb/Documents/Personal/gen3-3ds/tools/sprites'];
const AGENTS = ['Explore', 'cursor', 'codex', 'grok', 'foreman', 'general-purpose'];

function makeYear(end: Date) {
  const rnd = mulberry32(20261101);
  const days: CostDay[] = [];
  const commits: Record<string, number> = {};
  const commits2: Record<string, number> = {};
  const folderTotals: Record<string, { tokens: number; cost: number }> = {};
  const modelTotals: Record<string, { tokens: number; cost: number; msgs: number }> = {};
  const agents: Record<string, { ok: number; failed: number }> = {};
  // A few busy streaks of 5 to 12 days.
  const streaks = Array.from({ length: 7 }, () => { const s = Math.floor(rnd() * 350); return [s, s + 5 + Math.floor(rnd() * 8)] as const; });
  for (let i = 364; i >= 0; i--) {
    const d = new Date(end.getFullYear(), end.getMonth(), end.getDate() - i);
    const key = dayKey(d);
    const idx = 364 - i;
    const weekend = d.getDay() === 0 || d.getDay() === 6;
    const streak = streaks.some(([a, b]) => idx >= a && idx <= b);
    const base = weekend ? 0.25 : 1;
    const activity = rnd() < (weekend ? 0.55 : 0.12) ? 0 : base * (streak ? 2.2 + rnd() : 0.4 + rnd() * 0.9);
    const byModel: Record<string, number> = {};
    let value = 0;
    for (const m of MODEL_IDS) {
      if (activity === 0 || rnd() > (m.startsWith('claude-opus') || m.startsWith('claude-fable') ? 0.8 : 0.45)) continue;
      const tokens = Math.round(activity * (40_000 + rnd() * 400_000));
      const cost = (tokens / 1e6) * PRICE[m] * (1.6 + rnd());
      byModel[m] = cost;
      value += cost;
      const mt = (modelTotals[m] ??= { tokens: 0, cost: 0, msgs: 0 });
      mt.tokens += tokens; mt.cost += cost; mt.msgs += Math.round(tokens / 2500);
      const f = FOLDERS[Math.floor(rnd() ** 2 * FOLDERS.length)];
      const ft = (folderTotals[f] ??= { tokens: 0, cost: 0 });
      ft.tokens += tokens; ft.cost += cost;
    }
    days.push({ day: key, value, byModel });
    commits[key] = activity === 0 ? 0 : Math.round(activity * (1 + rnd() * 6));
    commits2[key] = rnd() < 0.7 ? 0 : Math.round(rnd() * 3 * (streak ? 2 : 1));
    if (activity > 0) for (const a of AGENTS) {
      if (rnd() > 0.3) continue;
      const n = Math.round(rnd() * 4 * activity);
      const ag = (agents[a] ??= { ok: 0, failed: 0 });
      const failed = Math.round(n * (a === 'grok' ? 0.2 : 0.05) * rnd() * 2);
      ag.ok += n - failed; ag.failed += failed;
    }
  }
  const tokSum = Object.values(modelTotals).reduce((a, m) => a + m.tokens, 0);
  const modelRows = Object.entries(modelTotals).map(([model, m]) => ({ model, ...m, share: m.tokens / tokSum })).sort((a, b) => b.tokens - a.tokens);
  const folderRows = Object.entries(folderTotals).map(([path, f]) => ({ path, ...f, share: f.tokens / tokSum })).sort((a, b) => b.tokens - a.tokens);
  const agentRows = Object.entries(agents).map(([type, a]) => ({ type, ...a }));
  const now = Date.now();
  const buckets = Array.from({ length: 60 }, (_, i) => ({ t: now - (59 - i) * 60_000, count: rnd() < 0.5 ? 0 : Math.round(rnd() * 6) }));
  buckets[59].count = 3;
  return { days, commits, commits2, modelRows, folderRows, agentRows, buckets };
}

function Tile({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className="hm-tile" style={{ gridColumn: wide ? '1 / -1' : undefined, background: 'var(--raised)', border: '1px solid var(--border)', borderRadius: 'var(--radius-m)', padding: '14px 16px 16px', minWidth: 0 }}>
      <h3 style={{ margin: '0 0 10px', fontSize: 12, fontWeight: 500, color: 'var(--text-2)' }}>{title}</h3>
      {children}
    </section>
  );
}

export function DashPreview() {
  const end = useMemo(() => new Date(), []);
  const data = useMemo(() => makeYear(end), [end]);
  const [metric, setMetric] = useState<'cost' | 'tokens'>('cost');
  const last30 = data.days.slice(-30);
  const tokenDays = useMemo(() => data.days.map((d) => ({ ...d, value: d.value * 60_000, byModel: Object.fromEntries(Object.entries(d.byModel).map(([m, v]) => [m, v * 60_000])) })), [data]);
  const endKey = dayKey(end);
  const costValues = Object.fromEntries(data.days.map((d) => [d.day, d.value]));
  return (
    <div style={{ padding: 24, background: 'var(--bg)', color: 'var(--text)', minHeight: '100vh' }}>
      <style>{dashCss}</style>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 16, maxWidth: 1100 }}>
        <Tile title="Spend, past year" wide>
          <BlockGraph values={costValues} end={endKey} format={fmtCost} label="Spend per day over the past year"
            detail={(day) => { const d = data.days.find((x) => x.day === day); const ms = d ? Object.keys(d.byModel) : []; return ms.length ? ms.map(modelLabel).join(', ') : 'No usage'; }}
            summary={<>{fmtCost(data.days.reduce((a, d) => a + d.value, 0))} over the past year</>} onSelect={(d) => console.log('select', d)} />
        </Tile>
        <Tile title="agent-watch, commits" wide>
          <BlockGraph values={data.commits} end={endKey} format={(v) => `${v} commit${v === 1 ? '' : 's'}`} label="agent-watch commits" color="var(--main)" compact
            summary={<>{Object.values(data.commits).reduce((a, b) => a + b, 0)} commits</>} />
        </Tile>
        <Tile title="two-pc, commits" wide>
          <BlockGraph values={data.commits2} end={endKey} format={(v) => `${v} commits`} label="two-pc commits" color="var(--stream)" compact />
        </Tile>
        <Tile title={`${metric === 'cost' ? 'Cost' : 'Tokens'} by day, 30 days`} wide>
          <button type="button" style={{ fontSize: 11, marginBottom: 8, color: 'var(--text-2)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '2px 8px' }} onClick={() => setMetric(metric === 'cost' ? 'tokens' : 'cost')}>
            Switch to {metric === 'cost' ? 'tokens' : 'cost'}
          </button>
          <CostByDayChart days={metric === 'cost' ? last30 : tokenDays.slice(-30)} metric={metric} budget={metric === 'cost' ? 25 : null} height={180} />
        </Tile>
        <Tile title="Models"><ModelTable rows={data.modelRows} /></Tile>
        <Tile title="Agents"><AgentOutcomes rows={data.agentRows} /></Tile>
        <Tile title="Folders"><FolderList rows={data.folderRows} /></Tile>
        <Tile title="Live, last hour"><LiveStrip buckets={data.buckets} /><p style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 8 }}>{fmtTokens(1_234_567)} tokens today</p></Tile>
      </div>
    </div>
  );
}
