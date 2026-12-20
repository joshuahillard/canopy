import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { PageHeader, Segmented } from '../ui';
import { usePoll } from '../components/homeParts';
import { setInfraTab, useInfraView, type InfraTab } from './route';
import { infraAttentionCount, subtitle } from './model';
import { setSystemsAttention, useInfraAttention } from './attention';
import { SystemsA } from './SystemsA';
import type { Infra } from './types';

const Page = ({ children }: { children: ReactNode }) => (
  <div className="ifr-page relative isolate !p-[var(--space-6)]">
    <div className="dg-field-pin !absolute !-z-10 inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
    {children}
  </div>
);

const WorkGraphView = lazy(() => import('../workgraph/WorkGraphView').then((m) => ({ default: m.WorkGraphView })));

const withCount = (label: string, n: number) => (n > 0 ? `${label} ${n}` : label);

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** g then s opens Systems, g then w opens Work graph. */
function useTabKeys() {
  useEffect(() => {
    let g = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('[role=dialog]')) return;
      if (e.key === 'g') { g = e.timeStamp; return; }
      if (e.timeStamp - g < 1000 && (e.key === 's' || e.key === 'w')) { g = 0; setInfraTab(e.key === 's' ? 'systems' : 'graph'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function InfraPage() {
  const data = usePoll<Infra>('/api/infra', 60_000, ['cards']);
  const { tab } = useInfraView();
  useTabKeys();
  const now = data?.generatedAt ?? Date.now();
  const att = useInfraAttention();
  useEffect(() => { if (data) setSystemsAttention(infraAttentionCount(data.cards, now)); }, [data, now]);
  const tabs: { value: InfraTab; label: string }[] = [{ value: 'systems', label: withCount('Systems', att.systems) }, { value: 'graph', label: withCount('Work graph', att.graph) }];
  return (
    <Page>
      <PageHeader title="Infrastructure" subtitle={data ? subtitle(data.cards, now) : 'Reading your systems'} actions={<Segmented label="Infrastructure view" value={tab} options={tabs} onChange={setInfraTab} />} />
      {tab === 'graph' ? <Suspense fallback={<p className="ifr-quiet" role="status">Loading the work graph</p>}><WorkGraphView /></Suspense>
        : !data ? <p className="ifr-quiet" role="status">Reading your systems. If this stays, check that the Canopy server is running.</p>
        : <SystemsA data={data} now={now} />}
    </Page>
  );
}
