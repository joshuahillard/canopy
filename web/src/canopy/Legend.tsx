import type { ReactNode } from 'react';
import { LEAF_LABEL, type LeafKind, type TreeEngine } from './treeModel.ts';

export const ENGINE_COLOR: Record<TreeEngine, string> = {
  claude: 'var(--model-opus)',
  codex: 'var(--model-codex)',
  cursor: '#c8c8d0',
  grok: '#8fd3e8',
};

const ENGINE_NAME: Record<TreeEngine, string> = { claude: 'Claude', codex: 'Codex', cursor: 'Cursor', grok: 'Grok' };

function Swatch({ children }: { children: ReactNode }) {
  return <svg width="20" height="14" viewBox="0 0 20 14" aria-hidden="true" className="shrink-0">{children}</svg>;
}

function Row({ swatch, children }: { swatch: ReactNode; children: ReactNode }) {
  return <li className="flex items-center gap-2 py-1"><Swatch>{swatch}</Swatch><span>{children}</span></li>;
}

const leaf = 'M4 7C8 3 13 3 16 7C13 11 8 11 4 7Z';

export function Legend() {
  const kinds = Object.keys(LEAF_LABEL) as LeafKind[];
  return <ul className="text-[12px] leading-4 text-text-2">
    <Row swatch={<rect x="8" y="0" width="4" height="14" rx="1.5" fill="var(--text-3)" />}>Trunk is the chat.</Row>
    <Row swatch={<path d="M2 12C7 10 12 6 18 2" stroke="var(--text-2)" strokeWidth="2.5" fill="none" strokeLinecap="round" />}>
      Branch is a worker. Length is time, thickness is tokens.
    </Row>
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1 pl-7">
      {(Object.keys(ENGINE_COLOR) as TreeEngine[]).map(engine => <span key={engine} className="flex items-center gap-1">
        <svg width="12" height="6" aria-hidden="true"><rect width="12" height="6" rx="3" fill={ENGINE_COLOR[engine]} /></svg>
        {ENGINE_NAME[engine]}
      </span>)}
    </li>
    <Row swatch={<path d={leaf} fill="#7cc096" fillOpacity="0.7" />}>
      Leaves are tool calls, grouped by kind: {kinds.map(k => LEAF_LABEL[k].toLowerCase()).join(', ')}.
    </Row>
    <Row swatch={<circle cx="10" cy="7" r="3.5" fill="var(--working)" />}>Pulsing bud is running now.</Row>
    <Row swatch={<g fill="var(--done)">{[0, 72, 144, 216, 288].map(r => <circle key={r} cx="10" cy="4" r="2.2" transform={`rotate(${r} 10 7)`} />)}</g>}>
      Flower means the worker returned a result.
    </Row>
    <Row swatch={<circle cx="10" cy="7" r="4" fill="var(--stale)" />}>Coral fruit means it failed.</Row>
    <Row swatch={<circle cx="10" cy="7" r="4" fill="var(--waiting)" />}>Amber means waiting for you or gone quiet.</Row>
  </ul>;
}
