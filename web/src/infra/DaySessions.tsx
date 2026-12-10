import { useEffect, useState } from 'react';
import { Network, X } from 'lucide-react';
import { Button, IconButton, Panel } from '../ui';
import { setInfraParams, setInfraTab } from './route';
import type { DayData } from './types';

const time = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The sessions recorded on one Work Memory day. */
export function DaySessions({ day, onClose }: { day: string; onClose: () => void }) {
  const [data, setData] = useState<DayData | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setData(null); setFailed(false);
    void fetch(`api/infra/day?date=${encodeURIComponent(day)}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: DayData) => { if (live) setData(d); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [day]);
  const showInGraph = () => { setInfraTab('graph'); setInfraParams({ gday: day }, { push: false }); };
  return (
    <Panel glass title={day} className="ifr-day" actions={<>
      <Button icon={Network} onClick={showInGraph}>Show in graph</Button>
      <IconButton icon={X} label="Close day" onClick={onClose} />
    </>}>
      {failed ? <p className="ifr-quiet">Could not read this day.</p>
        : !data ? <p className="ifr-quiet">Reading the day...</p>
        : data.sessions.length ? (
          <ul className="ifr-notes">
            {data.sessions.map((s) => (
              <li key={s.session} className="st-row ifr-session">
                <span className="ifr-body">{time(s.firstAt)} to {time(s.lastAt)}</span>
                <span className="ifr-body ifr-ellip">{s.repo ?? 'No repo'}</span>
                <span className="ifr-chip">{s.source}</span>
                <span className="ifr-meta">{plural(s.receipts, 'receipt', 'receipts')}, {plural(s.commits, 'commit', 'commits')}</span>
              </li>
            ))}
          </ul>
        ) : <p className="ifr-quiet">{data.note ?? 'No sessions recorded that day.'}</p>}
    </Panel>
  );
}
