import type { RefObject } from 'react';
import { Segmented } from '../ui';
import { setInfraParams } from './route';
import { SRC_KEYS, srcCounts, srcLabel, statusCounts } from './model';
import type { Card, Filters, StatusFilter } from './types';

const STATUS_OPTS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'attention', label: 'Needs attention' }, { value: 'running', label: 'Running' }, { value: 'ok', label: 'OK' }, { value: 'other', label: 'Other' },
];

export function FilterBar({ cards, filters, searchRef }: { cards: Card[]; filters: Filters; searchRef: RefObject<HTMLInputElement | null> }) {
  const sc = statusCounts(cards, filters);
  const rc = srcCounts(cards, filters);
  const opts = STATUS_OPTS.filter((o) => o.value !== 'other' || sc.other > 0 || filters.status === 'other');
  return (
    <div className="ifr-toolbar">
      <Segmented<StatusFilter> label="Status" value={filters.status} onChange={(v) => setInfraParams({ status: v === 'all' ? null : v }, { push: true })}
        options={opts.map((o) => ({ ...o, label: `${o.label} ${sc[o.value]}` }))} />
      <div className="ifr-chips" role="group" aria-label="Source">
        {SRC_KEYS.map((k) => (
          <button key={k} type="button" className="ifr-fchip" aria-pressed={filters.src === k} onClick={() => setInfraParams({ src: filters.src === k ? null : k }, { push: true })}>
            {srcLabel(k, cards)} {rc[k]}
          </button>
        ))}
      </div>
      <label className="ifr-search">
        <input ref={searchRef} className="st-input" type="search" aria-label="Search systems" placeholder="Search systems" value={filters.q} onChange={(e) => setInfraParams({ q: e.target.value }, { push: false })} />
        <kbd className="ifr-kbd" aria-hidden>/</kbd>
      </label>
    </div>
  );
}
