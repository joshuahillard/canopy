import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Session, State, Subagent } from '../shared';

const KEY = 'aw-build-collapsed';
const FOREMAN = 'foreman';
const CREW = ['foreman-builder', 'foreman-worker', 'foreman-light'];

const box: React.CSSProperties = {
  position: 'fixed', right: 16, bottom: 64, zIndex: 2147483000, minWidth: 180, maxWidth: 320,
  background: 'rgba(24,24,27,0.72)', backdropFilter: 'blur(12px) saturate(140%)',
  WebkitBackdropFilter: 'blur(12px) saturate(140%)', border: '1px solid rgba(255,255,255,0.08)',
  borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.24)', color: '#ededef', fontSize: 12,
  fontFamily: 'inherit', padding: '0 8px',
};
const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, height: 24, whiteSpace: 'nowrap' };
const muted: React.CSSProperties = { color: '#a0a0a8' };
const ellipsis: React.CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 };

function ago(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

interface Group { key: string; foremen: Subagent[]; crew: Subagent[] }

// Subagent.parent is the session key, so crew tie to foremen only by sharing a session.
function group(state: State | null): Group[] {
  if (!state) return [];
  return Object.values(state.sessions as Record<string, Session>).map((s) => {
    const live = Object.values(s.subagents).filter((a) => a.status === 'working');
    return {
      key: s.key,
      foremen: live.filter((a) => a.agent_type === FOREMAN),
      crew: live.filter((a) => a.agent_type && CREW.includes(a.agent_type)),
    };
  }).filter((g) => g.foremen.length || g.crew.length);
}

function CrewRows({ crew, indent }: { crew: Subagent[]; indent: number }) {
  const counts = new Map<string, number>();
  for (const c of crew) counts.set(c.agent_type!, (counts.get(c.agent_type!) ?? 0) + 1);
  return <>{[...counts].map(([t, n]) => (
    <div key={t} style={{ ...row, ...muted, paddingLeft: indent }}><span style={ellipsis}>{t}</span><span style={{ marginLeft: 'auto' }}>{n}</span></div>
  ))}</>;
}

function Strip() {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(KEY) === '1');
  const [builtAt, setBuiltAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [state, setState] = useState<State | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let first: number | null = null;
    let stop = false;
    const tick = async () => {
      try {
        const v = await (await fetch('api/version', { cache: 'no-store' })).json();
        if (stop) return;
        if (v.builtAt) setBuiltAt(Date.parse(v.builtAt));
        if (first === null) first = v.version;
        else if (v.version && v.version !== first) location.reload();
      } catch { /* server restarting */ }
    };
    tick();
    const t = setInterval(tick, 1500);
    return () => { stop = true; clearInterval(t); };
  }, []);

  useEffect(() => {
    if (collapsed) return;
    let stop = false;
    const tick = () => fetch('api/state', { cache: 'no-store' }).then((r) => r.json())
      .then((s) => { if (!stop) setState(s); }).catch(() => {});
    tick();
    const t = setInterval(tick, 3000);
    return () => { stop = true; clearInterval(t); };
  }, [collapsed]);

  const toggle = () => {
    const next = !collapsed;
    localStorage.setItem(KEY, next ? '1' : '0');
    setCollapsed(next);
  };

  const groups = group(state);
  const foremen = groups.reduce((n, g) => n + g.foremen.length, 0);
  const crew = groups.reduce((n, g) => n + g.crew.length, 0);
  const orphans = groups.filter((g) => !g.foremen.length && g.crew.length);

  return (
    <div style={box}>
      <div style={row}>
        <span>Build</span>
        <span style={muted}>{builtAt ? `built ${ago(now - builtAt)}` : ''}</span>
        <button onClick={toggle} aria-label={collapsed ? 'Expand build strip' : 'Collapse build strip'}
          style={{ marginLeft: 'auto', background: 'none', border: 0, color: '#a0a0a8', cursor: 'pointer', font: 'inherit', padding: 0 }}>
          {collapsed ? '▴' : '▾'}
        </button>
      </div>
      {!collapsed && (
        <div style={{ paddingBottom: 4 }}>
          {foremen + crew === 0 ? <div style={{ ...row, ...muted }}>No foremen running</div> : (
            <>
              <div style={{ ...row, ...muted }}>{foremen} {foremen === 1 ? 'foreman' : 'foremen'}, {crew} crew</div>
              {groups.filter((g) => g.foremen.length).map((g) => (
                <div key={g.key}>
                  {g.foremen.map((f) => <div key={f.agent_id} style={row}><span style={ellipsis}>{f.description || 'foreman'}</span></div>)}
                  <CrewRows crew={g.crew} indent={12} />
                </div>
              ))}
              {orphans.length > 0 && (
                <>
                  <div style={row}>crew</div>
                  <CrewRows crew={orphans.flatMap((g) => g.crew)} indent={12} />
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

const host = document.createElement('div');
document.body.appendChild(host);
createRoot(host).render(<Strip />);
