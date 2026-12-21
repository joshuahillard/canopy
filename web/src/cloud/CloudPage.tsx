import { useEffect, useState, type ReactNode } from 'react';
import { PageHeader, Segmented } from '../ui';
import { usePoll } from '../components/homeParts';
import { setCloudAttention } from './attention';
import { CloudCharts } from './CloudCharts';
import { Bottom, Crews, Fleet, Kpis, Mid } from './CloudParts';
import { subtitle } from './model';
import type { CloudFleet } from './types';

const Page = ({ children }: { children: ReactNode }) => (
  <div className="cl-page relative isolate">
    <div className="dg-field-pin !absolute !-z-10 inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
    <div className="cl-wrap">{children}</div>
  </div>
);

export function CloudPage() {
  const data = usePoll<CloudFleet>('/api/cloud-fleet', 30_000, ['agents', 'crews']);
  const [win, setWin] = useState<'today' | 'week'>('today');
  const [q, setQ] = useState('');
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 60_000); return () => clearInterval(id); }, []);
  const now = Date.now();
  useEffect(() => { if (data) setCloudAttention(data.needs.length); }, [data]);
  const search = <input className="st-input cl-search" type="search" aria-label="Search agents or crews" placeholder="Search agents" value={q} onChange={(e) => setQ(e.target.value)} />;
  const actions = (
    <>
      <Segmented label="Chart window" value={win} onChange={setWin} options={[{ value: 'today', label: 'Last 7 days' }, { value: 'week', label: 'Last 14 days' }]} />
      {search}
    </>
  );
  if (!data) {
    return (
      <Page>
        <PageHeader title="Cloud agents" subtitle="Reading the work vault" />
        <div className="cl-card cg-glass cl-shimmer" role="status"><span className="aw-sk cl-sk" /><span className="sr-only">Loading</span></div>
      </Page>
    );
  }
  if (!data.ok) {
    return (
      <Page>
        <PageHeader title="Cloud agents" subtitle="Work vault not read" />
        <section className="cl-card cg-glass"><p className="cl-body" role="status">{data.note ?? 'The work vault could not be read.'}</p></section>
      </Page>
    );
  }
  return (
    <Page>
      <PageHeader title="Cloud agents" subtitle={subtitle(data, now)} actions={actions} />
      <Kpis fleet={data} now={now} />
      <CloudCharts fleet={data} now={now} nDays={win === 'today' ? 7 : 14} />
      <Mid fleet={data} now={now} />
      <Crews fleet={data} now={now} />
      <Fleet fleet={data} now={now} q={q} />
      <Bottom fleet={data} now={now} />
    </Page>
  );
}
