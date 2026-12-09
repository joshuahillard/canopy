import { lazy, Suspense, useState, type ReactNode } from 'react';
import { PageHeader, Segmented } from '../ui';
import { usePoll } from '../components/homeParts';
import { setInfraTab, useInfraView, type InfraTab } from './route';
import { Systems } from './Systems';
import { subtitle, type Infra } from './types';

const Page = ({ children }: { children: ReactNode }) => (
  <div className="ifr-page relative isolate !p-[var(--space-6)]">
    <div className="dg-field-pin !absolute !-z-10 inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
    {children}
  </div>
);

const WorkGraphView = lazy(() => import('../workgraph/WorkGraphView').then((m) => ({ default: m.WorkGraphView })));

const TABS: { value: InfraTab; label: string }[] = [{ value: 'systems', label: 'Systems' }, { value: 'graph', label: 'Work graph' }];

export function InfraPage() {
  const data = usePoll<Infra>('/api/infra', 60_000, ['cards']);
  const { tab } = useInfraView();
  const [selected, setSelected] = useState<string | null>(null);
  const now = data?.generatedAt ?? Date.now();
  return (
    <Page>
      <PageHeader title="Infrastructure" subtitle={data ? subtitle(data.cards) : 'Reading your systems'} actions={<Segmented label="Infrastructure view" value={tab} options={TABS} onChange={setInfraTab} />} />
      {tab === 'graph' ? <Suspense fallback={<p className="ifr-quiet" role="status">Loading the work graph</p>}><WorkGraphView /></Suspense>
        : !data ? <p className="ifr-quiet" role="status">Reading your systems. If this stays, check that the Canopy server is running.</p>
        : <Systems data={data} now={now} selectedId={selected} onSelect={setSelected} />}
    </Page>
  );
}
