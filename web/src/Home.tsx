import { Overview } from './Overview';
import { Timeline } from './Timeline';
import { Insights } from './Insights.tsx';
import type { HookEvent, State } from './shared';

type Props = {
  state: State;
  events: HookEvent[] | null;
  range: [number, number];
  t: number;
  live: boolean;
  now: number;
  onScrub: (t: number) => void;
  onLive: () => void;
  onOpen: (key: string) => void;
};

export function Home({ state, events, range, t, live, now, onScrub, onLive, onOpen }: Props) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1400px]" style={{ padding: '24px 32px' }}>
        <div className="flex flex-col gap-8">
          <section id="Overview">
            <Overview state={state} events={events} range={range} onOpen={(k) => onOpen(k)} />
          </section>
          <section id="Timeline">
            <h2 className="mb-3 text-[15px] font-semibold text-text">Timeline</h2>
            <Timeline state={state} events={events} range={range} t={t} live={live} onScrub={onScrub} onLive={onLive} selected={null} onSelect={onOpen} />
          </section>
          <section id="Insights">
            <Insights state={state} events={events} now={now} onOpen={onOpen} />
          </section>
        </div>
      </div>
    </div>
  );
}
