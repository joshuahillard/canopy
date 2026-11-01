import { useEffect, useMemo, useState } from 'react';
import type { HookEvent, State } from './shared';
import { computeInsights } from './insightsLogic';
import type { Insight } from './insightsLogic';
import { PageHeader } from './ui';

interface Lesson { date: string; text: string }

interface Props {
  state: State;
  events: HookEvent[] | null;
  now: number;
  onOpen: (sessionKey: string) => void;
}

const LABEL = { info: 'Info', warn: 'Warning', bad: 'Problem' } as const;
const DOT = { info: 'bg-working', warn: 'bg-waiting', bad: 'bg-stale' } as const;

function Row({ i, onOpen }: { i: Insight; onOpen: Props['onOpen'] }) {
  const key = i.sessionKey;
  const cls = `flex w-full gap-3 rounded-lg px-3 py-3 text-left ${key ? 'cursor-pointer hover:bg-hover' : ''}`;
  const style = { transition: 'background var(--ease)' };
  const body = (
    <>
      <span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${DOT[i.severity]}`} aria-hidden="true" />
      <span className="sr-only">{LABEL[i.severity]}: </span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-text">{i.title}</div>
        <div className="mt-1 text-[13px] text-text-2" style={{ overflowWrap: 'anywhere' }}>{i.evidence}</div>
        <div className="mt-2 text-[13px] text-text-3">
          Suggested rule <span className="text-text-2">{i.rule}</span>
        </div>
      </div>
    </>
  );
  return key ? (
    <button type="button" onClick={() => onOpen(key)} className={cls} style={style}>{body}</button>
  ) : (
    <div className={cls} style={style}>{body}</div>
  );
}

function Section({ title, meta, children }: { title: string; meta?: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-border pt-6 first:border-t-0 first:pt-0">
      <div className="mb-3 flex items-baseline justify-between px-3">
        <h2 className="text-base font-semibold text-text">{title}</h2>
        {meta && <span className="text-[13px] text-text-3">{meta}</span>}
      </div>
      {children}
    </section>
  );
}

export function Insights({ state, events, now, onOpen }: Props) {
  const insights = useMemo(() => computeInsights(state, events, now), [state, events, now]);
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    fetch('api/lessons')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { lessons: Lesson[] }) => { if (live) setLessons(d.lessons); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, []);

  const today = new Date(now).toLocaleDateString('en-CA');
  const todays = (lessons ?? []).filter((l) => l.date === today);
  const shown = todays.length ? todays : (lessons ?? []);
  const muted = 'px-3 text-[13px] text-text-3';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Insights" subtitle="Patterns worth a rule, and the rules already in force." />
      <div className="flex flex-col gap-8" style={{ maxWidth: 'var(--measure)' }}>
        <Section title="Worth improving" meta={insights.length ? String(insights.length) : undefined}>
          {insights.length === 0 ? (
            <div className={muted}>Nothing to improve right now.</div>
          ) : (
            <div className="flex flex-col">
              {insights.map((i) => <Row key={i.id} i={i} onOpen={onOpen} />)}
            </div>
          )}
        </Section>
        <Section title="Learned today" meta={`${lessons?.length ?? '-'} rules in force`}>
          {failed ? (
            <div className={muted}>Lessons could not be loaded.</div>
          ) : lessons === null ? (
            <div className={muted}>Loading...</div>
          ) : shown.length === 0 ? (
            <div className={muted}>No lessons recorded yet.</div>
          ) : (
            <ul className="m-0 flex list-none flex-col p-0">
              {shown.map((l, idx) => (
                <li key={idx} className="rounded-lg px-3 py-2">
                  <div className="text-xs text-text-3">{l.date}</div>
                  <div className="text-[13px] text-text">{l.text}</div>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}
