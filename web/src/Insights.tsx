import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { AlertTriangle, BookOpen, Info, ListChecks, XCircle } from 'lucide-react';
import type { HookEvent, State } from './shared';
import { computeInsights } from './insightsLogic';
import type { Insight } from './insightsLogic';

interface Lesson { date: string; text: string }

interface Props {
  state: State;
  events: HookEvent[] | null;
  now: number;
  onOpen: (sessionKey: string) => void;
}

const ICON = { info: Info, warn: AlertTriangle, bad: XCircle } as const;
const COLOR = { info: 'var(--working)', warn: 'var(--waiting)', bad: 'var(--stale)' } as const;

const panel: CSSProperties = {
  background: 'var(--surface)',
  border: '1px solid var(--border)',
  borderRadius: 12,
  padding: 20,
  boxShadow: '0 1px 2px rgba(0,0,0,.3), 0 8px 24px rgba(0,0,0,.25)',
};

function Card({ i, onOpen }: { i: Insight; onOpen: Props['onOpen'] }) {
  const Icon = ICON[i.severity];
  const key = i.sessionKey;
  return (
    <div
      onClick={key ? () => onOpen(key) : undefined}
      style={{ ...panel, display: 'flex', gap: 12, cursor: key ? 'pointer' : 'default', transition: 'transform 180ms ease-out, border-color 180ms ease-out' }}
      onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-1px)'; e.currentTarget.style.borderColor = 'var(--text-3)'; }}
      onMouseLeave={(e) => { e.currentTarget.style.transform = ''; e.currentTarget.style.borderColor = 'var(--border)'; }}
    >
      <span style={{ color: COLOR[i.severity], flexShrink: 0, marginTop: 1 }}><Icon size={20} /></span>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{i.title}</div>
        <div style={{ fontSize: 13, color: 'var(--text-2)', marginTop: 4, overflowWrap: 'anywhere' }}>{i.evidence}</div>
        <div style={{ marginTop: 12, background: 'var(--surface-2)', borderRadius: 8, padding: '8px 12px' }}>
          <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 2 }}>Suggested rule</div>
          <div style={{ fontSize: 13, color: 'var(--text)' }}>{i.rule}</div>
        </div>
      </div>
    </div>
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
  const muted: CSSProperties = { fontSize: 13, color: 'var(--text-3)' };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 360px', gap: 16, alignItems: 'start' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {insights.length === 0 ? (
          <div style={{ ...panel, textAlign: 'center', color: 'var(--text-2)', fontSize: 14 }}>Nothing to improve right now.</div>
        ) : insights.map((i) => <Card key={i.id} i={i} onOpen={onOpen} />)}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ ...panel, display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ color: 'var(--done)' }}><ListChecks size={20} /></span>
          <div>
            <div style={{ fontSize: 28, fontWeight: 600, color: 'var(--text)', lineHeight: 1.1 }}>{lessons?.length ?? '-'}</div>
            <div style={{ fontSize: 13, color: 'var(--text-2)' }}>Rules in force</div>
          </div>
        </div>
        <div style={panel}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 16, fontWeight: 600, color: 'var(--text)', marginBottom: 12 }}>
            <BookOpen size={16} /> Learned today
          </div>
          {failed ? (
            <div style={muted}>Lessons could not be loaded.</div>
          ) : lessons === null ? (
            <div style={muted}>Loading...</div>
          ) : shown.length === 0 ? (
            <div style={muted}>No lessons recorded yet.</div>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {shown.map((l, idx) => (
                <li key={idx}>
                  <div style={{ fontSize: 12, color: 'var(--text-3)' }}>{l.date}</div>
                  <div style={{ fontSize: 13, color: 'var(--text)' }}>{l.text}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
