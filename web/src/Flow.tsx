import { motion } from 'motion/react';
import type { CurrentTool, Session } from './shared';
import { Elapsed } from './ui';

const W = 1130, ROW = 120, NODE_H = 64;
const X = { session: 24, sub: 464, tool: 864 }, NW = { session: 240, sub: 240, tool: 240 };
const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function Node({ x, y, w, title, sub, accent, dim, since }: { x: number; y: number; w: number; title: string; sub?: string; accent?: boolean; dim?: boolean; since?: string }) {
  return (
    <g transform={`translate(${x},0)`}>
    <motion.g initial={{ opacity: 0, y: y + 8 }} animate={{ opacity: dim ? 0.55 : 1, y }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
      <rect width={w} height={NODE_H} rx={14} fill="rgba(23,23,26,.85)" stroke={accent ? '#5b8def' : 'rgba(255,255,255,.1)'} strokeWidth={accent ? 1.5 : 1} />
      <text x={16} y={26} fill="#e8e8ec" fontSize={14} fontWeight={600}>{trunc(title, 28)}</text>
      <text x={16} y={47} fill="#a3a3ad" fontSize={12} fontFamily="var(--font-mono)">{sub ? trunc(sub, 30) : ''}</text>
      {since && (
        <foreignObject x={w - 76} y={8} width={64} height={20}>
          <div className="text-right text-[11px] text-faint"><Elapsed since={since} /></div>
        </foreignObject>
      )}
    </motion.g>
    </g>
  );
}

function Edge({ x1, y1, x2, y2, label, live }: { x1: number; y1: number; x2: number; y2: number; label?: string; live?: boolean }) {
  const mx = (x1 + x2) / 2;
  return (
    <g>
      <motion.path d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} fill="none" stroke={live ? '#5b8def' : 'rgba(255,255,255,.18)'} strokeWidth={1.5}
        className={live ? 'flow-dash' : ''} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.5 }} />
      {label && (
        <foreignObject x={mx - 90} y={(y1 + y2) / 2 - 30} width={180} height={40}>
          <div className="flex h-full items-end justify-center">
            <span className="line-clamp-2 rounded bg-bg/90 px-1.5 py-0.5 text-center text-[11px] leading-tight text-muted">{label}</span>
          </div>
        </foreignObject>
      )}
    </g>
  );
}

function toolText(t: CurrentTool) { return t.summary === t.name ? '' : t.summary; }

export function Flow({ session: s }: { session: Session | undefined }) {
  if (!s) return <p className="py-16 text-center text-sm text-faint">Pick a session to see its flow.</p>;
  const subs = Object.values(s.subagents).sort((a, b) => Date.parse(a.started) - Date.parse(b.started));
  const rows = Math.max(subs.length, 1);
  const H = rows * ROW + (s.current_tool ? ROW : 0) + 24;
  const sy = 12 + ((rows - 1) * ROW) / 2;

  return (
    <div className="glass overflow-x-auto rounded-2xl p-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto block w-full min-w-[900px]" style={{ maxWidth: W }} role="img" aria-label={`Flow for ${s.project}`}>
        {subs.map((sub, i) => {
          const y = 12 + i * ROW, done = sub.status === 'done';
          return (
            <g key={sub.agent_id}>
              <Edge x1={X.session + NW.session} y1={sy + NODE_H / 2} x2={X.sub} y2={y + NODE_H / 2} label={sub.reason ?? sub.description ?? undefined} live={!done} />
              <Node x={X.sub} y={y} w={NW.sub} title={sub.agent_type ?? 'subagent'} sub={sub.description ?? undefined} accent={!done} dim={done} since={sub.started} />
              {sub.current_tool && (
                <>
                  <Edge x1={X.sub + NW.sub} y1={y + NODE_H / 2} x2={X.tool} y2={y + NODE_H / 2} live />
                  <Node x={X.tool} y={y} w={NW.tool} title={sub.current_tool.name} sub={toolText(sub.current_tool)} since={sub.current_tool.since} />
                </>
              )}
            </g>
          );
        })}
        <Node x={X.session} y={sy} w={NW.session} title={s.project || 'session'} sub={`${s.host} - ${s.status}`} accent={s.status === 'working'} />
        {s.current_tool && (
          <>
            <Edge x1={X.session + NW.session / 2} y1={sy + NODE_H} x2={X.session + NW.session / 2} y2={12 + rows * ROW} live />
            <Node x={X.session} y={12 + rows * ROW} w={NW.session} title={s.current_tool.name} sub={toolText(s.current_tool)} since={s.current_tool.since} />
          </>
        )}
      </svg>
      {subs.length === 0 && !s.current_tool && <p className="pb-6 text-center text-sm text-faint">No subagents or running tools right now.</p>}
    </div>
  );
}
