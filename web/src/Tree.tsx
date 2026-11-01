import { motion } from 'motion/react';
import { AlertTriangle, Check, Circle, Hand, Loader, Pause, type LucideIcon } from 'lucide-react';
import type { Session } from './shared';

type Status = Session['status'] | 'done';

const STATUS: Record<Status, { color: string; Icon: LucideIcon; label: string }> = {
  working: { color: 'var(--working)', Icon: Loader, label: 'Working' },
  waiting: { color: 'var(--waiting)', Icon: Hand, label: 'Waiting' },
  done: { color: 'var(--done)', Icon: Check, label: 'Done' },
  idle: { color: 'var(--idle)', Icon: Pause, label: 'Idle' },
  stale: { color: 'var(--stale)', Icon: AlertTriangle, label: 'Stale' },
  ended: { color: 'var(--ended)', Icon: Circle, label: 'Ended' },
};

const FONT = 'Inter, sans-serif';
const SESSION_W = 240;
const SESSION_H = 64;
const SUB_W = 200;
const SUB_H = 56;
const LEAF_W = 200;
const LEAF_H = 32;
const GAP_X = 24;
const GAP_Y = 72;
const PAD = 16;

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function Pill({ x, y, status }: { x: number; y: number; status: Status }) {
  const { color, Icon, label } = STATUS[status];
  const w = 24 + label.length * 6.6 + 8;
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width={w} height={20} rx={10} fill={color} fillOpacity={0.12} />
      {status === 'working' ? (
        <motion.g
          style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
          animate={{ rotate: 360 }}
          transition={{ duration: 1.2, ease: 'linear', repeat: Infinity }}
        >
          <Icon x={6} y={4} size={12} color={color} />
        </motion.g>
      ) : (
        <Icon x={6} y={4} size={12} color={color} />
      )}
      <text x={22} y={14} fontSize={12} fontWeight={500} fill={color} fontFamily={FONT}>
        {label}
      </text>
    </g>
  );
}

function Box({ x, y, w, h, delay, children }: { x: number; y: number; w: number; h: number; delay: number; children: React.ReactNode }) {
  return (
    <motion.g
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: 'easeOut', delay }}
    >
      <rect x={x} y={y} width={w} height={h} rx={8} fill="var(--surface-2)" stroke="var(--border)" strokeWidth={1} />
      {children}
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
  const n = subs.length;
  const rowW = n * SUB_W + Math.max(0, n - 1) * GAP_X;
  const contentW = Math.max(SESSION_W, rowW);
  const vbW = contentW + PAD * 2;
  const subY = PAD + SESSION_H + GAP_Y;
  const vbH = n ? subY + SUB_H + 12 + LEAF_H + PAD : PAD + SESSION_H + PAD;
  const sx = PAD + (contentW - SESSION_W) / 2;
  const rowX0 = PAD + (contentW - rowW) / 2;
  const sessionCx = sx + SESSION_W / 2;
  const sessionBottom = PAD + SESSION_H;

  return (
    <svg
      viewBox={`0 0 ${vbW} ${vbH}`}
      width={width ?? '100%'}
      height={height}
      role="img"
      aria-label={`Spawn tree for ${session.project ?? session.session_id}`}
      style={{ display: 'block', maxWidth: '100%' }}
    >
      {subs.map((s, i) => {
        const cx = rowX0 + i * (SUB_W + GAP_X) + SUB_W / 2;
        const midY = (sessionBottom + subY) / 2;
        const d = `M${sessionCx} ${sessionBottom} C${sessionCx} ${midY}, ${cx} ${midY}, ${cx} ${subY}`;
        return (
          <motion.path
            key={'e' + s.agent_id}
            d={d}
            fill="none"
            stroke="var(--border)"
            strokeWidth={1.5}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.18, ease: 'easeOut', delay: 0.05 + i * 0.03 }}
          />
        );
      })}

      <Box x={sx} y={PAD} w={SESSION_W} h={SESSION_H} delay={0}>
        <text x={sx + 12} y={PAD + 24} fontSize={14} fontWeight={600} fill="var(--text)" fontFamily={FONT}>
          {clip(session.project ?? 'Session', 24)}
        </text>
        <Pill x={sx + 12} y={PAD + 34} status={session.status} />
      </Box>

      {subs.map((s, i) => {
        const x = rowX0 + i * (SUB_W + GAP_X);
        const cx = x + SUB_W / 2;
        const delay = 0.08 + i * 0.03;
        const label = s.reason ? clip(s.reason, 40) : 'No reason given';
        return (
          <g key={s.agent_id}>
            <motion.text
              x={cx}
              y={subY - 10}
              textAnchor="middle"
              fontSize={12}
              fill="var(--text-3)"
              fontFamily={FONT}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.18, ease: 'easeOut', delay }}
            >
              <title>{s.reason ?? ''}</title>
              {label}
            </motion.text>
            <Box x={x} y={subY} w={SUB_W} h={SUB_H} delay={delay}>
              <text x={x + 12} y={subY + 22} fontSize={14} fontWeight={600} fill="var(--text)" fontFamily={FONT}>
                {clip(s.agent_type ?? 'agent', 22)}
              </text>
              <Pill x={x + 12} y={subY + 30} status={s.status} />
            </Box>
            {s.current_tool && (
              <>
                <motion.path
                  d={`M${cx} ${subY + SUB_H} L${cx} ${subY + SUB_H + 12}`}
                  stroke="var(--border)"
                  strokeWidth={1.5}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.18, delay: delay + 0.05 }}
                />
                <Box x={x} y={subY + SUB_H + 12} w={LEAF_W} h={LEAF_H} delay={delay + 0.05}>
                  <text x={x + 12} y={subY + SUB_H + 12 + 20} fontSize={12} fill="var(--text-2)" fontFamily={FONT}>
                    {clip(`${s.current_tool.name} ${s.current_tool.summary}`, 28)}
                  </text>
                </Box>
              </>
            )}
          </g>
        );
      })}

    </svg>
  );
}
