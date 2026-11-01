import { useState } from 'react';
import { motion } from 'motion/react';
import { ChevronDown } from 'lucide-react';
import type { Session } from './shared';

type Status = Session['status'] | 'done';

const COLOR: Record<Status, string> = {
  working: 'var(--working)',
  waiting: 'var(--waiting)',
  done: 'var(--done)',
  idle: 'var(--idle)',
  stale: 'var(--stale)',
  ended: 'var(--ended)',
};

const FONT = 'Inter, sans-serif';
const W = 480;
const ROW_H = 28;
const INDENT = 16;
const PAD = 4;

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function Row({ depth, y, label, meta, status, chevron, bold, title, delay }: {
  depth: number; y: number; label: string; meta?: string; status?: Status;
  chevron?: boolean; bold?: boolean; title?: string; delay: number;
}) {
  const [hover, setHover] = useState(false);
  const x0 = PAD + depth * INDENT;
  return (
    <motion.g
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18, ease: 'easeOut', delay }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {title !== undefined && <title>{title}</title>}
      <rect x={PAD} y={y} width={W - PAD * 2} height={ROW_H} rx={8} fill={hover ? 'var(--hover)' : 'transparent'} />
      {chevron && <ChevronDown x={x0 + 4} y={y + 7} size={14} color="var(--text-3)" />}
      {status && (
        <motion.circle
          cx={x0 + 28}
          cy={y + ROW_H / 2}
          r={3}
          fill={COLOR[status]}
          animate={status === 'working' ? { opacity: [1, 0.35, 1] } : { opacity: 1 }}
          transition={status === 'working' ? { duration: 1.4, ease: 'easeInOut', repeat: Infinity } : undefined}
        />
      )}
      <text
        x={x0 + (status ? 38 : 22)}
        y={y + 18}
        fontSize={13}
        fontWeight={bold ? 500 : 400}
        fill={status ? 'var(--text)' : 'var(--text-2)'}
        fontFamily={FONT}
      >
        {label}
      </text>
      {meta && (
        <text x={W - PAD - 8} y={y + 18} textAnchor="end" fontSize={12} fill="var(--text-3)" fontFamily={FONT}>
          {meta}
        </text>
      )}
    </motion.g>
  );
}

export function Tree({ session, width, height }: { session: Session | null; width?: number; height?: number }) {
  if (!session) {
    return (
      <div style={{ color: 'var(--text-3)', fontSize: 14, padding: 20, textAlign: 'center' }}>
        Select an agent to see its tree.
      </div>
    );
  }

  const subs = Object.values(session.subagents).sort((a, b) => a.started.localeCompare(b.started));

  let y = PAD;
  const rootY = y;
  y += ROW_H;
  const rows = subs.map((s, i) => {
    const subY = y;
    y += ROW_H;
    const toolY = s.current_tool ? y : null;
    if (s.current_tool) y += ROW_H;
    return { s, i, subY, toolY };
  });
  const vbH = y + PAD;
  const guideX = PAD + 4 + 7;

  return (
    <svg
      viewBox={`0 0 ${W} ${vbH}`}
      width={width ?? '100%'}
      height={height}
      role="img"
      aria-label={`Spawn tree for ${session.project ?? session.session_id}`}
      style={{ display: 'block', maxWidth: '100%' }}
    >
      {subs.length > 0 && (
        <line x1={guideX} y1={rootY + ROW_H - 6} x2={guideX} y2={vbH - PAD - 6} stroke="var(--border)" strokeWidth={1} />
      )}

      <Row
        depth={0}
        y={rootY}
        label={clip(session.project ?? 'Session', 40)}
        meta={subs.length ? `${subs.length} ${subs.length === 1 ? 'agent' : 'agents'}` : undefined}
        status={session.status}
        chevron
        bold
        delay={0}
      />

      {rows.map(({ s, i, subY, toolY }) => {
        const delay = 0.04 + i * 0.03;
        return (
          <g key={s.agent_id}>
            <Row
              depth={1}
              y={subY}
              label={clip(s.agent_type ?? 'agent', 22)}
              meta={s.reason ? clip(s.reason, 40) : 'No reason given'}
              title={s.reason ?? ''}
              status={s.status}
              delay={delay}
            />
            {s.current_tool && toolY !== null && (
              <Row
                depth={2}
                y={toolY}
                label={clip(`${s.current_tool.name} ${s.current_tool.summary}`, 44)}
                delay={delay + 0.03}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}
