import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { FileText, Pencil, Search, Terminal, Users, Wrench } from 'lucide-react';
import type { Session, Subagent } from './shared';
import { statusColor } from './StatusBadge';

type Tool = { name: string; text: string; id: string | null };
const EASE = [0.22, 1, 0.36, 1] as const;
const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, Math.max(n - 1, 1)) + '…' : s);
const ICONS: Record<string, typeof Wrench> = { Bash: Terminal, Read: FileText, Edit: Pencil, Write: Pencil, Grep: Search, Glob: Search, Agent: Users };

function toolOf(x: { current_tool: { name: string; summary: string; tool_use_id: string | null } | null; trail?: Subagent['trail'] }): Tool | null {
  if (x.current_tool) return { name: x.current_tool.name, text: x.current_tool.summary === x.current_tool.name ? '' : x.current_tool.summary, id: x.current_tool.tool_use_id };
  const t = [...(x.trail ?? [])].reverse().find((e) => e.kind === 'tool' && e.tool_name);
  return t ? { name: t.tool_name!, text: t.text, id: t.tool_use_id ?? null } : null;
}

type NodeProps = { x: number; y: number; w: number; h: number; text: string; color?: string; dim?: boolean; pulse?: string; tool?: string; strong?: boolean };

function Node({ x, y, w, h, text, color, dim, pulse, tool, strong }: NodeProps) {
  const Icon = tool ? ICONS[tool] ?? Wrench : null;
  const tx = Icon ? 28 : color ? 24 : 12;
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; }, []);
  return (
    <motion.g initial={{ opacity: 0, x, y: y + 8 }} animate={{ opacity: dim ? 0.5 : 1, x, y }} transition={{ duration: 0.3, ease: EASE }}>
      <motion.g key={pulse} initial={{ scale: pulse && mounted.current ? 1.07 : 1 }} animate={{ scale: 1 }} transition={{ duration: 0.5, ease: EASE }} style={{ transformBox: 'fill-box', transformOrigin: 'center' }}>
        <rect width={w} height={h} rx={Math.min(10, h / 2)} fill="var(--raised)" stroke={strong && color ? color : 'var(--border)'} strokeWidth={1} />
        {Icon ? <Icon x={9} y={h / 2 - 7} size={14} color="var(--text-3)" /> : color && <circle cx={12} cy={h / 2} r={4} fill={color} />}
        <text x={tx} y={h / 2} dominantBaseline="central" fill={tool ? 'var(--text-2)' : 'var(--text)'} fontSize={h < 30 ? 12 : 13} fontFamily="var(--font-sans)">{trunc(text, Math.floor((w - tx - 8) / 6.6))}</text>
      </motion.g>
    </motion.g>
  );
}

function Edge({ x1, y1, x2, y2, color, label, full, d, dim }: { x1: number; y1: number; x2: number; y2: number; color?: string; label?: string; full?: string; d?: string; dim?: boolean }) {
  const mx = (x1 + x2) / 2;
  return (
    <g opacity={dim ? 0.5 : 1}>
      <motion.path d={d ?? `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} fill="none" stroke={color ?? 'var(--border)'} strokeWidth={1.5} strokeOpacity={color ? 0.7 : 1}
        initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.4, ease: EASE }}>
        {full && <title>{full}</title>}
      </motion.path>
      {label && (
        <text x={mx} y={(y1 + y2) / 2 - 5} textAnchor="middle" fill="var(--text-2)" fontSize={11} fontFamily="var(--font-sans)" stroke="var(--bg)" strokeWidth={4} paintOrder="stroke">
          {label}<title>{full}</title>
        </text>
      )}
    </g>
  );
}

export function Flow({ session: s, compact = false }: { session: Session; compact?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(Math.floor(el.clientWidth) || 640);
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width) || 640));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const NH = compact ? 26 : 40, RG = compact ? 6 : 10, NW = compact ? 150 : 170, LW = compact ? 0 : 200, LG = compact ? 24 : 28, SW = 150, CG = 32;
  const all = Object.values(s.subagents).sort((a, b) => Date.parse(a.started) - Date.parse(b.started));
  const rootOf = (a: Subagent): string => (s.subagents[a.parent] ? rootOf(s.subagents[a.parent]) : a.agent_id);
  const top = all.filter((a) => !s.subagents[a.parent]);
  const crewOf = (id: string) => all.filter((a) => a.agent_id !== id && rootOf(a) === id);
  const sTool = !compact && top.length === 0 ? toolOf(s) : null;

  const withCrew = top.some((a) => crewOf(a.agent_id).length);
  const unitW = NW + (withCrew ? NW + LG : 0) + (LW ? LG + LW : 0);
  const cols = top.length > 6 ? Math.max(1, Math.min(top.length, Math.floor((W - SW - 56 + CG) / (unitW + CG)))) : 1;
  const gap = cols === 1 && !compact ? Math.min(300, Math.max(56, W - SW - unitW - 8)) : 56;
  const ax = SW + gap;
  const unitH = (a: Subagent) => Math.max(1, crewOf(a.agent_id).length) * (NH + RG) - RG;
  const rows: Subagent[][] = [];
  top.forEach((a, i) => (rows[Math.floor(i / cols)] ??= []).push(a));
  const rowH = rows.map((r) => Math.max(...r.map(unitH)));
  const bus = cols > 1 ? 18 : 4;
  const rowY = rowH.map((_, i) => bus + rowH.slice(0, i).reduce((t, h) => t + h + RG, 0));
  const H = Math.max(NH + 8, rowH.length ? rowY[rowY.length - 1] + rowH[rowH.length - 1] + 4 : 0);
  const sy = (H - NH) / 2;
  const sc = statusColor(s.status);

  const pulseKey = (st: string, t: Tool | null) => st === 'working' ? `${st}:${t?.id ?? ''}` : undefined;
  const leaf = (key: string, x: number, y: number, from: number, t: Tool | null, color?: string, dim?: boolean) =>
    t && LW > 0 && (
      <g key={key}>
        <Edge x1={from} y1={y + NH / 2} x2={x} y2={y + NH / 2} color={color} dim={dim} />
        <Node x={x} y={y} w={LW} h={NH} text={t.text ? `${t.name} ${t.text}` : t.name} tool={t.name} dim={dim} />
      </g>
    );

  const busPath = (ux: number, y2: number) => {
    const y1 = sy + NH / 2, x0 = SW + 20, gx = ux - CG / 2, r = 8;
    return `M${SW},${y1} H${x0 - r} Q${x0},${y1} ${x0},${y1 - r} V${6 + r} Q${x0},6 ${x0 + r},6 H${gx - r} Q${gx},6 ${gx},${6 + r} V${y2 - r} Q${gx},${y2} ${gx + r},${y2} H${ux}`;
  };

  const place = (a: Subagent, i: number) => {
    const col = cols === 1 ? 0 : i % cols, r = Math.floor(i / cols);
    return { ux: ax + col * (unitW + CG), ay: rowY[r] + (unitH(a) - NH) / 2, ac: statusColor(a.status), r };
  };

  return (
    <div ref={ref} style={{ width: '100%' }}>
      <svg width={W} height={H} role="img" aria-label={`Flow for ${s.project ?? 'session'}`} style={{ display: 'block' }}>
        {top.map((a, i) => {
          const { ux, ay, ac } = place(a, i), full = a.reason ?? a.description ?? '';
          return (
            <Edge key={a.agent_id} x1={SW} y1={sy + NH / 2} x2={ux} y2={ay + NH / 2} color={a.status === 'working' ? ac : undefined} dim={a.status === 'done'}
              d={cols > 1 ? busPath(ux, ay + NH / 2) : undefined}
              label={compact || cols > 1 || !full ? undefined : trunc(full, Math.min(48, Math.floor(gap / 6.2)))} full={full || undefined} />
          );
        })}
        {top.map((a, i) => {
          const { ux, ay, ac, r } = place(a, i);
          const crew = crewOf(a.agent_id);
          const cx = ux + NW + LG;
          return (
            <g key={a.agent_id}>
              <Node x={ux} y={ay} w={NW} h={NH} text={a.agent_type ?? 'subagent'} color={ac} dim={a.status === 'done'} strong={a.status === 'working'} pulse={pulseKey(a.status, toolOf(a))} />
              {crew.length === 0
                ? leaf(a.agent_id + ':t', cx, ay, ux + NW, toolOf(a), a.status === 'working' ? ac : undefined, a.status === 'done')
                : crew.map((c, j) => {
                    const cy = rowY[r] + j * (NH + RG), cc = statusColor(c.status);
                    return (
                      <g key={c.agent_id}>
                        <Edge x1={ux + NW} y1={ay + NH / 2} x2={cx} y2={cy + NH / 2} color={c.status === 'working' ? cc : undefined} dim={c.status === 'done'} />
                        <Node x={cx} y={cy} w={NW} h={NH} text={c.agent_type ?? 'subagent'} color={cc} dim={c.status === 'done'} strong={c.status === 'working'} pulse={pulseKey(c.status, toolOf(c))} />
                        {leaf(c.agent_id + ':t', cx + NW + LG, cy, cx + NW, toolOf(c), c.status === 'working' ? cc : undefined, c.status === 'done')}
                      </g>
                    );
                  })}
            </g>
          );
        })}
        {leaf('s:t', SW + 56, sy, SW, sTool, s.status === 'working' ? sc : undefined)}
        <Node x={0} y={sy} w={SW} h={NH} text={s.project ?? 'session'} color={sc} dim={s.status === 'ended'} strong={s.status === 'working'} pulse={pulseKey(s.status, toolOf(s))} />
      </svg>
    </div>
  );
}
