import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

export const smallButton = 'inline-flex h-7 shrink-0 items-center justify-center rounded-[6px] text-text-2 hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]';

const FAMILIES: { label: string; color: string }[] = [
  { label: 'Opus', color: 'var(--model-opus)' },
  { label: 'Fable', color: 'var(--model-fable)' },
  { label: 'Sonnet', color: 'var(--model-sonnet)' },
  { label: 'Haiku', color: 'var(--model-haiku)' },
  { label: 'Codex GPT', color: 'var(--model-codex)' },
  { label: 'Grok', color: 'var(--model-grok)' },
  { label: 'Composer', color: 'color-mix(in srgb, var(--text) 70%, var(--text-2))' },
];

function Item({ swatch, children }: { swatch: ReactNode; children: ReactNode }) {
  return <li className="flex items-center gap-1.5 whitespace-nowrap">
    <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true" className="shrink-0">{swatch}</svg>
    <span>{children}</span>
  </li>;
}

const Bar = ({ fill, cap, gap }: { fill: string; cap?: string; gap?: boolean }) => <>
  <rect x="1" y="3" width="14" height="6" rx="2" fill={fill} fillOpacity={cap ? 0.5 : 1} />
  {cap && <rect x={gap ? 11 : 12} y="3" width={gap ? 2 : 3} height="6" fill={cap} />}
</>;

/**
 * The key to the lanes, as a quiet strip under the timeline. Open by default; the shell remembers the choice.
 * Reads in one pass: what the marks are, then what the colours mean, then the problem words.
 */
export function Legend({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return <div className="flex shrink-0 items-start gap-x-3 border-t border-border px-2 py-1 text-[12px] leading-4 text-text-3">
    <button type="button" aria-expanded={open} aria-controls="canopy-key" className={`${smallButton} h-6 shrink-0 gap-0.5 pl-1 pr-1.5 text-[12px] font-medium`} onClick={onToggle}>
      <ChevronRight size={14} aria-hidden="true" className={`transition-transform duration-[var(--dur-fast)] motion-reduce:transition-none ${open ? 'rotate-90' : ''}`} />Key
    </button>
    <ul id="canopy-key" className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 py-1">
      {open ? <>
        <Item swatch={<rect x="1" y="3" width="14" height="6" rx="2" fill="var(--text-2)" fillOpacity="0.6" />}>Bar: dispatch to return</Item>
        <Item swatch={<><rect x="1" y="3" width="14" height="6" rx="2" fill="var(--text-2)" fillOpacity="0.6" /><rect x="5" y="3" width="1" height="6" fill="var(--bg)" /><rect x="9" y="3" width="1" height="6" fill="var(--bg)" /></>}>Tick: a tool call</Item>
        <Item swatch={<path d="M8 1V11" stroke="var(--working)" strokeWidth="1.5" strokeLinecap="round" />}>Line: now</Item>
        <li className="whitespace-nowrap">Colour: model</li>
        {FAMILIES.map(f => <Item key={f.label} swatch={<Bar fill={f.color} />}>{f.label}</Item>)}
        <Item swatch={<Bar fill="var(--text-2)" cap="var(--stale)" />}>Failed</Item>
        <Item swatch={<Bar fill="var(--text-2)" cap="var(--waiting)" gap />}>Quiet</Item>
        <Item swatch={<Bar fill="var(--text-2)" cap="var(--waiting)" />}>Waiting on you</Item>
      </> : null}
    </ul>
  </div>;
}
