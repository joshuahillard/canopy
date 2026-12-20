import { useRef } from 'react';
import type { Branch, BranchStatus, CanopyTree } from './treeModel.ts';
import { shortAge, tokensLabel } from './live.ts';
import { Shimmer } from '../ui/Shimmer.tsx';
import { laneLine, laneSections, splitPinned } from './lanes.ts';
import { Vine, VineLeaf, seedOf, useVineLayout } from './Vine.tsx';
import { DuckArt } from '../mascot/Duck.tsx';

export const WORD: Record<BranchStatus, string> = { running: 'Running', waiting: 'Waiting on you', quiet: 'Quiet', failed: 'Failed', done: 'Done' };
export const COLOR: Record<BranchStatus, string> = { running: 'var(--working)', waiting: 'var(--waiting)', quiet: 'var(--waiting)', failed: 'var(--stale)', done: 'var(--text-3)' };

export type Carl = { color: string; swatch: string | null } | null;

/** A tendril under a running agent with Carl pacing along it. */
function CarlWalk({ carl }: { carl: NonNullable<Carl> }) {
  return <span aria-hidden className="carl-walk">
    <svg className="carl-tendril" viewBox="0 0 100 6" preserveAspectRatio="none" focusable="false">
      <path d="M0 3C12 1 22 5 34 3S56 1 68 3S88 5 100 3" vectorEffect="non-scaling-stroke" />
    </svg>
    <span className="carl-pace"><span className="carl-face"><DuckArt className="carl" color={carl.color} swatch={carl.swatch} waddle /></span></span>
  </span>;
}

function Row({ b, now, indent, index, carl, onOpen }: { b: Branch; now: number; indent: number; index: number; carl: Carl; onOpen: (id: string) => void }) {
  const ms = (b.end ?? now) - b.start;
  const took = ms >= 1000 ? shortAge(ms) : null;
  const meta = [b.modelLabel === 'Model unknown' ? null : b.modelLabel, took, b.tokens > 0 ? tokensLabel(b.tokens) : null].filter(Boolean).join(' · ');
  const running = b.status === 'running';
  return <li className="relative">
    <span data-agent-anchor aria-hidden className="absolute left-0 top-[20px] h-0 w-0"><VineLeaf index={index} running={running} failed={b.status === 'failed'} /></span>
    <button type="button" onClick={() => onOpen(b.id)} title={b.task ?? b.name}
      className="block w-full rounded-[6px] px-3 py-2.5 text-left hover:bg-hover" style={{ paddingLeft: 12 + Math.min(indent, 2) * 14 }}>
      <span className="flex items-baseline gap-3">
        <span data-agent-name className="min-w-0 flex-1 text-[14px] font-medium leading-5 text-text">{running ? <Shimmer>{b.name}</Shimmer> : b.name}</span>
        <span className="shrink-0 text-[13px]" style={{ color: COLOR[b.status] }}>{WORD[b.status]}</span>
      </span>
      <span className="mt-0.5 block text-[13px] text-text-3">{meta}</span>
      <span className="mt-1 line-clamp-2 block text-[13px] leading-[1.45] text-text-2">{laneLine(b, now)}</span>
      {running && carl && <CarlWalk carl={carl} />}
    </button>
  </li>;
}

type Lane = { branch: Branch; indent: number };

function Section({ title, lanes, now, start, carl, onOpen }: { title: string; lanes: Lane[]; now: number; start: number; carl: Carl; onOpen: (id: string) => void }) {
  if (!lanes.length) return null;
  return <section className="mt-4 first:mt-1">
    <h3 className="px-3 pb-1 text-[length:var(--fs-row-title)] font-medium text-text">{title}{start > 0 && <span className="text-text-3"> {lanes.length}</span>}</h3>
    <ul>{lanes.map((l, i) => <Row key={l.branch.id} b={l.branch} now={now} indent={l.indent} index={start + i} carl={carl} onOpen={onOpen} />)}</ul>
  </section>;
}

/** Every agent in the chat on one vine: the chat first, then running, anything that needs a look, and the finished ones. */
export function AgentList({ tree, now, carl, onOpen }: { tree: CanopyTree; now: number; carl: Carl; onOpen: (id: string) => void }) {
  const { main, now: pinned, rest } = laneSections(tree);
  const running = splitPinned(tree, pinned, false);
  const waiting = splitPinned(tree, pinned, true);
  const problems = rest.filter(l => l.branch.status === 'failed' || l.branch.status === 'quiet');
  const done = rest.filter(l => l.branch.status === 'done').reverse().map(l => ({ ...l, indent: 0 }));
  const groups: [string, Lane[]][] = [['This chat', [main]], ['Needs you', waiting], ['Running now', running], ['Needs a look', problems], ['Done', done]];
  const container = useRef<HTMLDivElement>(null);
  const layout = useVineLayout(container, '[data-agent-anchor]', [groups.map(([, lanes]) => lanes.map(l => l.branch.id).join()).join('|')]);
  const busy = main.branch.status === 'running' || pinned.length > 0;
  let start = 0;
  return <div aria-label="Agents" className="h-full overflow-y-auto pb-4 pl-6 pr-1">
    <div ref={container} className="relative">
      {layout && <Vine layout={layout} seed={seedOf(tree.sessionKey)} busy={busy} />}
      {groups.map(([title, lanes]) => { const at = start; start += lanes.length; return <Section key={title} title={title} lanes={lanes} now={now} start={at} carl={carl} onOpen={onOpen} />; })}
      {!tree.branches.length && <p className="px-3 pt-3 text-[13px] text-text-2">No workers yet. Each worker this chat starts grows on this vine.</p>}
    </div>
  </div>;
}
