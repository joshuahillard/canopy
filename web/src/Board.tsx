import { AnimatePresence, motion } from 'motion/react';
import { Bot, ChevronRight, Wrench } from 'lucide-react';
import type { CurrentTool, Session, State, Subagent } from './shared';
import { Ago, Elapsed, StatusChip } from './ui';

const enter = { initial: { opacity: 0, y: 10, scale: 0.98 }, animate: { opacity: 1, y: 0, scale: 1 }, exit: { opacity: 0, scale: 0.97 } };
const ease = { duration: 0.32, ease: [0.22, 1, 0.36, 1] as const };

function ToolLine({ tool }: { tool: CurrentTool }) {
  return (
    <div className="glass-inner flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs">
      <Wrench size={13} className="shrink-0 text-accent-text" />
      <span className="shrink-0 font-mono font-medium text-accent-text">{tool.name}</span>
      <span className="min-w-0 flex-1 truncate font-mono text-muted" title={tool.summary}>{tool.summary}</span>
      <span className="shrink-0 text-faint"><Elapsed since={tool.since} /></span>
    </div>
  );
}

function SubCard({ sub }: { sub: Subagent }) {
  const done = sub.status === 'done';
  return (
    <motion.div layout="position" {...enter} transition={ease}
      className={`rounded-xl border border-white/[0.06] bg-white/[0.025] p-3 ${done ? 'opacity-60' : ''}`}>
      <div className="flex items-center gap-2">
        <Bot size={14} className="text-accent-text" />
        <span className="font-mono text-[13px] font-medium">{sub.agent_type}</span>
        <span className="ml-auto flex items-center gap-2 text-xs text-faint">
          <Elapsed since={sub.started} until={sub.ended} />
          <StatusChip status={sub.status} />
        </span>
      </div>
      {sub.description && <p className="mt-1.5 text-[13px] text-ink">{sub.description}</p>}
      {sub.reason && <p className="mt-1 text-xs text-muted"><span className="font-medium text-accent-text">Why:</span> {sub.reason}</p>}
      {sub.current_tool && <div className="mt-2"><ToolLine tool={sub.current_tool} /></div>}
      <p className="mt-1.5 text-[11px] text-faint">{sub.tool_count} tool calls</p>
    </motion.div>
  );
}

function SessionCard({ s }: { s: Session }) {
  const subs = Object.values(s.subagents).sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || Date.parse(b.started) - Date.parse(a.started));
  return (
    <motion.article layout="position" {...enter} transition={ease} className="glass rounded-2xl p-4">
      <header className="flex items-center gap-2">
        <h3 className="truncate text-[15px] font-semibold tracking-tight">{s.project || s.session_id.slice(0, 8)}</h3>
        {s.model && <span className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[11px] text-muted">{s.model}</span>}
        <span className="ml-auto"><StatusChip status={s.status} /></span>
      </header>
      {s.ask && (
        <p className="mt-2.5 line-clamp-2 text-[13px] leading-snug text-ink">
          {s.ask}
        </p>
      )}
      {s.current_tool
        ? <div className="mt-3"><ToolLine tool={s.current_tool} /></div>
        : s.last_message && <p className="mt-3 line-clamp-2 text-xs leading-snug text-muted">{s.last_message}</p>}
      {subs.length > 0 && (
        <div className="mt-3 space-y-2 border-l border-white/10 pl-3">
          <AnimatePresence initial={false}>{subs.map((sub) => <SubCard key={sub.agent_id} sub={sub} />)}</AnimatePresence>
        </div>
      )}
      <footer className="mt-3 flex items-center gap-3 text-[11px] text-faint">
        <span>{s.tool_count} tool calls</span>
        <span>started <Ago ts={s.started} /></span>
      </footer>
    </motion.article>
  );
}

function Column({ host, sessions }: { host: string; sessions: Session[] }) {
  const live = sessions.filter((s) => s.status !== 'ended').sort((a, b) => Date.parse(b.last_seen) - Date.parse(a.last_seen));
  const ended = sessions.filter((s) => s.status === 'ended').sort((a, b) => Date.parse(b.last_seen) - Date.parse(a.last_seen));
  return (
    <section className="min-w-0">
      <div className="mb-3 flex items-baseline gap-3 px-1">
        <h2 className="font-mono text-sm font-semibold tracking-wide">{host}</h2>
        <span className="text-xs text-faint">{live.length} live</span>
      </div>
      <div className="space-y-3">
        <AnimatePresence initial={false}>{live.map((s) => <SessionCard key={s.key} s={s} />)}</AnimatePresence>
        {live.length === 0 && (
          <div className="rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center text-sm text-faint">
            No live sessions on {host}.
          </div>
        )}
      </div>
      {ended.length > 0 && (
        <details className="group mt-4 px-1 text-xs text-faint">
          <summary className="flex cursor-pointer list-none items-center gap-1 rounded py-1 hover:text-muted">
            <ChevronRight size={13} className="transition-transform group-open:rotate-90" />
            {ended.length} ended
          </summary>
          <ul className="mt-1 space-y-1 pl-4">
            {ended.map((s) => (
              <li key={s.key} className="flex items-center gap-2">
                <span className="truncate text-muted">{s.project || s.session_id.slice(0, 8)}</span>
                <span className="ml-auto shrink-0">{s.tool_count} tools, <Ago ts={s.last_seen} /></span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

export function Board({ state }: { state: State }) {
  const all = Object.values(state.sessions);
  const hosts = ['MAIN-PC', 'STREAM-PC', ...new Set(all.map((s) => s.host).filter((h) => h !== 'MAIN-PC' && h !== 'STREAM-PC'))];
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {hosts.map((h) => <Column key={h} host={h} sessions={all.filter((s) => s.host === h)} />)}
    </div>
  );
}
