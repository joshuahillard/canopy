import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { FileText, Pencil, Search, Terminal, Users, Wrench } from 'lucide-react';
import type { Session } from './shared';
import { statusColor, type Status } from './StatusBadge';
import { layoutSession, type LayoutNode, type Measure } from './flowLayout';

const EASE = [0.22, 1, 0.36, 1] as const;
const PAD = 16;
const ICONS: Record<string, typeof Wrench> = { Bash: Terminal, Read: FileText, Edit: Pencil, Write: Pencil, Grep: Search, Glob: Search, Agent: Users };
const FONTS = { node: '13px Inter', label: '12px Inter' } as const;

const ctx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
const widths = new Map<string, number>();
const measure: Measure = (text, font) => {
  const key = font + '|' + text;
  let w = widths.get(key);
  if (w === undefined) {
    if (ctx) ctx.font = FONTS[font];
    w = ctx ? ctx.measureText(text).width : text.length * 7;
    widths.set(key, w);
  }
  return w;
};

function NodeView({ n }: { n: LayoutNode }) {
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; }, []);
  const leaf = n.kind === 'tool';
  const Icon = leaf ? ICONS[n.tool ?? ''] ?? Wrench : null;
  const color = statusColor(n.status as Status);
  return (
    <motion.g initial={{ opacity: 0, x: n.x, y: n.y + 6 }} animate={{ opacity: n.dim ? 0.5 : 1, x: n.x, y: n.y }} transition={{ duration: 0.3, ease: EASE }}>
      <motion.g key={n.pulse ?? ''} initial={{ scale: n.pulse && mounted.current ? 1.06 : 1 }} animate={{ scale: 1 }} transition={{ duration: 0.4, ease: EASE }} style={{ transformBox: 'fill-box', transformOrigin: 'center' }}>
        <title>{n.full}</title>
        <rect width={n.w} height={n.h} rx={leaf ? 6 : 8} fill="var(--raised)" stroke={n.status === 'working' ? color : 'var(--border)'} strokeWidth={1} />
        {Icon ? <Icon x={7} y={n.h / 2 - 7} size={14} color="var(--text-3)" /> : <circle cx={14} cy={n.h / 2} r={4} fill={color} />}
        <text x={26} y={n.h / 2} dominantBaseline="central" fontSize={13} fill={leaf ? 'var(--text-2)' : 'var(--text)'} fontFamily="var(--font-sans)">{n.text}</text>
      </motion.g>
    </motion.g>
  );
}

export function Flow({ session, compact = false }: { session: Session; compact?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [fontTick, setFontTick] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(Math.floor(el.clientWidth) || 640);
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width) || 640));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let live = true;
    document.fonts?.ready.then(() => { if (live) { widths.clear(); setFontTick((t) => t + 1); } });
    return () => { live = false; };
  }, []);

  const layout = useMemo(() => layoutSession(session, measure, { maxWidth: width - 2 * PAD, compact }), [session, width, compact, fontTick]);
  const { nodes, edges, labels, bounds } = layout;
  const w = bounds.width + 2 * PAD, h = bounds.height + 2 * PAD;

  return (
    <div ref={ref} style={{ width: '100%', overflowX: 'auto', overflowY: 'visible' }}>
      <svg width={w} height={h} viewBox={`${-PAD} ${-PAD} ${w} ${h}`} role="img" aria-label={`Flow for ${session.project ?? 'session'}`} style={{ display: 'block' }}>
        {edges.map((e) => {
          const working = e.status === 'working';
          return (
            <g key={e.id} opacity={e.dim ? 0.5 : 1}>
              <motion.path d={e.d} fill="none" strokeWidth={1.25} stroke={working ? statusColor('working') : 'var(--border)'} strokeOpacity={working ? 0.7 : 1}
                initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.4, ease: EASE }} />
            </g>
          );
        })}
        {labels.map((l) => (
          <text key={l.id} x={l.x} y={l.y + l.h / 2} dominantBaseline="central" fontSize={12} fill="var(--text-2)" fontFamily="var(--font-sans)" opacity={l.dim ? 0.5 : 1}>
            {l.text}<title>{l.full}</title>
          </text>
        ))}
        {nodes.map((n) => <NodeView key={n.id} n={n} />)}
      </svg>
    </div>
  );
}
