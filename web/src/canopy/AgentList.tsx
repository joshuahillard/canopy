import type { Branch, BranchStatus, CanopyTree } from './treeModel.ts';
import { shortAge, tokensLabel } from './live.ts';
import { Shimmer } from '../ui/Shimmer.tsx';
import { laneLine, laneSections } from './lanes.ts';

const WORD: Record<BranchStatus, string> = { running: 'Running', waiting: 'Waiting on you', quiet: 'Quiet', failed: 'Failed', done: 'Done' };
const COLOR: Record<BranchStatus, string> = { running: 'var(--working)', waiting: 'var(--waiting)', quiet: 'var(--waiting)', failed: 'var(--stale)', done: 'var(--text-3)' };

function Row({ b, now, indent, onOpen }: { b: Branch; now: number; indent: number; onOpen: (id: string) => void }) {
  const took = shortAge(Math.max(0, (b.end ?? now) - b.start));
  const meta = [b.modelLabel === 'Model unknown' ? null : b.modelLabel, took, b.tokens > 0 ? tokensLabel(b.tokens) : null].filter(Boolean).join(' · ');
  return <li>
    <button type="button" onClick={() => onOpen(b.id)} title={b.task ?? b.name}
      className="block w-full rounded-[6px] px-3 py-2.5 text-left hover:bg-hover" style={{ paddingLeft: 12 + Math.min(indent, 2) * 14 }}>
      <span className="flex items-baseline gap-3">
        <span data-agent-name className="min-w-0 flex-1 text-[14px] font-medium leading-5 text-text">{b.status === 'running' ? <Shimmer>{b.name}</Shimmer> : b.name}</span>
        <span className="shrink-0 text-[13px]" style={{ color: COLOR[b.status] }}>{WORD[b.status]}</span>
      </span>
      <span className="mt-0.5 block text-[13px] text-text-3">{meta}</span>
      <span className="aw-lane-line mt-1 line-clamp-2 block text-[13px] leading-[1.45] text-text-2">{laneLine(b, now)}</span>
    </button>
  </li>;
}

function Section({ title, lanes, now, onOpen }: { title: string; lanes: { branch: Branch; indent: number }[]; now: number; onOpen: (id: string) => void }) {
  if (!lanes.length) return null;
  return <section className="mt-4 first:mt-1">
    <h3 className="px-3 pb-1 text-[13px] font-medium text-text-2">{title} <span className="text-text-3">{lanes.length}</span></h3>
    <ul>{lanes.map(l => <Row key={l.branch.id} b={l.branch} now={now} indent={l.indent} onOpen={onOpen} />)}</ul>
  </section>;
}

/** Every agent in the chat as plain rows: running first, then anything that needs a look, then the finished ones. */
export function AgentList({ tree, now, onOpen }: { tree: CanopyTree; now: number; onOpen: (id: string) => void }) {
  const { now: running, rest } = laneSections(tree);
  const problems = rest.filter(l => l.branch.status === 'failed' || l.branch.status === 'quiet');
  const done = rest.filter(l => l.branch.status === 'done').reverse();
  return <div aria-label="Agents" className="aw-agents h-full overflow-y-auto px-1 pb-4">
    <Section title="Running now" lanes={running} now={now} onOpen={onOpen} />
    <Section title="Needs a look" lanes={problems} now={now} onOpen={onOpen} />
    <Section title="Done" lanes={done.map(l => ({ ...l, indent: 0 }))} now={now} onOpen={onOpen} />
    {!tree.branches.length && <p className="px-3 pt-3 text-[14px] text-text-2">No agents in this chat yet.</p>}
  </div>;
}
