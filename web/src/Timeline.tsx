import { motion } from 'motion/react';
import { Bot, CheckCircle2, CircleDot, MessageSquare, Play, Send, User, Wrench } from 'lucide-react';
import type { Session, Trail } from './shared';
import { clock, fmtDur } from './ui';

const ICON = { ask: User, tool: Wrench, tool_done: Wrench, dispatch: Send, message: MessageSquare, start: Play, end: CheckCircle2 };

function durationOf(trail: Trail[], i: number): { ms: number | null; result: string } {
  const e = trail[i];
  if (!e.tool_use_id || (e.kind !== 'tool' && e.kind !== 'dispatch')) return { ms: null, result: '' };
  const done = trail.slice(i + 1).find((t) => t.kind === 'tool_done' && t.tool_use_id === e.tool_use_id);
  return done ? { ms: Date.parse(done.ts) - Date.parse(e.ts), result: done.text } : { ms: null, result: '' };
}

function Entries({ trail, s, depth }: { trail: Trail[]; s: Session; depth: number }) {
  return (
    <ol className={depth ? 'ml-5 mt-1 border-l border-white/10 pl-4' : ''}>
      {trail.map((e, i) => {
        if (e.kind === 'tool_done' || (depth > 0 && e.kind === 'start')) return null;
        const Icon = e.kind === 'start' && e.agent_id ? Bot : ICON[e.kind];
        const { ms, result } = durationOf(trail, i);
        const sub = e.kind === 'start' && e.agent_id && depth === 0 ? s.subagents[e.agent_id] : undefined;
        const running = (e.kind === 'tool' || e.kind === 'dispatch') && ms === null;
        return (
          <motion.li key={`${e.ts}-${i}`} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.25 }} className="py-1.5">
            <div className="flex gap-3">
              <span className="w-16 shrink-0 pt-0.5 font-mono text-[11px] tabular-nums text-faint">{clock(e.ts)}</span>
              <Icon size={14} className={`mt-0.5 shrink-0 ${e.kind === 'ask' ? 'text-ink' : 'text-accent-text'}`} />
              <div className="min-w-0 flex-1">
                <p className={`${e.kind === 'tool' ? 'font-mono text-xs text-muted' : 'text-[13px] text-ink'} ${e.kind === 'dispatch' ? 'line-clamp-3' : 'break-words'}`}>
                  {e.kind === 'tool' && <span className="mr-2 text-accent-text">{e.tool_name}</span>}
                  {e.kind === 'start' && e.agent_id ? `Subagent ${e.text} started` : e.text}
                </p>
                {sub?.reason && <p className="mt-0.5 text-xs text-muted"><span className="font-medium text-accent-text">Why:</span> {sub.reason}</p>}
                {result && <p className="mt-0.5 truncate font-mono text-[11px] text-faint">{result}</p>}
              </div>
              <span className="w-14 shrink-0 text-right font-mono text-[11px] tabular-nums text-faint">
                {ms !== null ? fmtDur(ms) : running ? <CircleDot size={12} className="ml-auto pulse-dot text-accent" /> : ''}
              </span>
            </div>
            {sub && <Entries trail={sub.trail} s={s} depth={depth + 1} />}
          </motion.li>
        );
      })}
    </ol>
  );
}

export function Timeline({ session }: { session: Session | undefined }) {
  if (!session) return <p className="py-16 text-center text-sm text-faint">Pick a session to see its trail.</p>;
  return (
    <div className="glass rounded-2xl p-4 sm:p-5">
      <h2 className="mb-2 text-sm font-semibold">{session.project} <span className="font-normal text-faint">on {session.host}</span></h2>
      <Entries trail={session.trail} s={session} depth={0} />
    </div>
  );
}
