import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import type { TreeEngine } from './treeModel.ts';
import { smallButton } from './Scrubber';

export const ENGINE_COLOR: Record<TreeEngine, string> = {
  claude: 'var(--model-opus)',
  codex: 'var(--model-codex)',
  cursor: 'color-mix(in srgb, var(--text) 80%, var(--text-2))',
  grok: 'color-mix(in srgb, var(--stream) 75%, var(--text))',
};

const ENGINE_NAME: Record<TreeEngine, string> = { claude: 'Claude', codex: 'Codex', cursor: 'Cursor', grok: 'Grok' };

function Item({ swatch, children }: { swatch: ReactNode; children: ReactNode }) {
  return <li className="flex items-center gap-1.5 whitespace-nowrap">
    <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true" className="shrink-0">{swatch}</svg>
    <span>{children}</span>
  </li>;
}

const petals = [0, 72, 144, 216, 288];

/**
 * The key to the drawing, as a quiet strip under the tree so it never covers a branch. Open by default; the
 * shell remembers the choice. Reads in one pass: what the shapes are, then what the colours mean.
 */
export function Legend({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return <div className="flex shrink-0 items-start gap-x-3 border-t border-border px-2 py-1 text-[12px] leading-4 text-text-3">
    <button type="button" aria-expanded={open} aria-controls="canopy-key" className={`${smallButton} h-6 shrink-0 gap-0.5 pl-1 pr-1.5 text-[12px] font-medium`} onClick={onToggle}>
      <ChevronRight size={14} aria-hidden="true" className={`transition-transform duration-[var(--dur-fast)] motion-reduce:transition-none ${open ? 'rotate-90' : ''}`} />Key
    </button>
    <ul id="canopy-key" className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 py-1">
      {open ? <>
        <Item swatch={<path d="M2 10C6 8 10 5 14 2" stroke="var(--text-2)" strokeWidth="2.5" fill="none" strokeLinecap="round" />}>Branch: a worker</Item>
        <Item swatch={<><path d="M1 9H7" stroke="var(--text-3)" strokeWidth="2" strokeLinecap="round" /><path d="M1 4H15" stroke="var(--text-2)" strokeWidth="2" strokeLinecap="round" /></>}>Length: time</Item>
        <Item swatch={<><path d="M1 3.5H15" stroke="var(--text-3)" strokeWidth="1" strokeLinecap="round" /><path d="M1 9H15" stroke="var(--text-2)" strokeWidth="4" strokeLinecap="round" /></>}>Thickness: tokens</Item>
        <Item swatch={<path d="M3 6C6 2.5 10 2.5 13 6C10 9.5 6 9.5 3 6Z" fill="var(--done)" fillOpacity="0.8" />}>Leaf: a tool call</Item>
        <Item swatch={<><circle cx="8" cy="6" r="5.5" fill="var(--working)" fillOpacity="0.25" /><circle cx="8" cy="6" r="3" fill="var(--working)" /></>}>Bud: running</Item>
        <Item swatch={<g fill="var(--done)">{petals.map(r => <circle key={r} cx="8" cy="3.2" r="1.9" transform={`rotate(${r} 8 6)`} />)}</g>}>Flower: returned</Item>
        <Item swatch={<circle cx="8" cy="6" r="3.4" fill="var(--stale)" />}>Fruit: failed</Item>
        <Item swatch={<circle cx="8" cy="6" r="3" fill="var(--waiting)" />}>Amber: waiting or quiet</Item>
        <li className="whitespace-nowrap">Colour: engine</li>
        {(Object.keys(ENGINE_COLOR) as TreeEngine[]).map(engine => <Item key={engine} swatch={<rect x="2" y="3" width="12" height="6" rx="3" fill={ENGINE_COLOR[engine]} />}>{ENGINE_NAME[engine]}</Item>)}
      </> : null}
    </ul>
  </div>;
}
