import { useEffect, useMemo, useRef } from 'react';
import { ArrowLeft } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Button } from '../ui';
import { setInfraParams, useInfraParams } from './route';
import { filterCards, groupBySource, readFilters, srcLabel, srcOf } from './model';
import { useSystemsKeys } from './useSystemsKeys';
import { FilterBar } from './FilterBar';
import { CardDetail } from './CardDetail';
import { DaySessions } from './DaySessions';
import { Chips, cueClass, Dot, lastRunText, OverdueBar, QuickAction, Strip, useLeaf, useStatusFlash, WorkMemory } from './parts';
import { boardOrder, exact, statusOf, STATUS_LABEL, workMemoryNote, type Card, type Infra } from './types';

function Row({ c, on, now }: { c: Card; on: boolean; now: number }) {
  const s = statusOf(c.status);
  const flash = useStatusFlash(s);
  const leaf = useLeaf();
  return (
    <motion.div {...leaf} role="option" aria-selected={on} data-card={c.id} aria-label={`${c.name}, ${STATUS_LABEL[s]}`}
      className={`st-row ifr-a-row${on ? ' is-on' : ''}${c.red ? ' ifr-red' : ''}${cueClass(c)}${flash ? ' is-flash' : ''}`}
      onClick={() => setInfraParams({ card: c.id }, { push: true })}>
      <Dot status={s} />
      <span className="ifr-name">{c.name}</span>
      <span className="ifr-a-tail">
        <Chips card={c} />
        <span className="ifr-meta ifr-ellip ifr-a-when" title={c.lastRunAt ? exact(c.lastRunAt) : 'Never run'}>{lastRunText(c, now)}</span>
      </span>
      <Strip card={c} />
      <QuickAction card={c} />
      <OverdueBar card={c} now={now} />
    </motion.div>
  );
}

/** A scrolling list of systems grouped by source on the left, the selected system in a large pane on the right. */
export function SystemsA({ data, now }: { data: Infra; now: number }) {
  const params = useInfraParams();
  const filters = useMemo(() => readFilters(params), [params]);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => groupBySource(boardOrder(filterCards(data.cards, filters))), [data.cards, filters]);
  const ids = useMemo(() => groups.flatMap((g) => g.cards.map((c) => c.id)), [groups]);
  const cardParam = params.get('card');
  const day = params.get('day');
  const selected = cardParam && ids.includes(cardParam) ? cardParam : ids[0] ?? null;
  const card = data.cards.find((c) => c.id === selected) ?? null;
  const wm = workMemoryNote(data.sources);
  const bad = data.sources.filter((s) => !s.ok && s !== wm);

  useEffect(() => {
    if (selected) listRef.current?.querySelector(`[data-card="${CSS.escape(selected)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  useSystemsKeys({
    ids, selected, searchRef,
    onMove: (id) => setInfraParams({ card: id }, { push: false }),
    onOpen: (id) => setInfraParams({ card: id }, { push: true }),
    onEscape: () => { if (day) setInfraParams({ day: null }, { push: false }); else if (filters.q) setInfraParams({ q: null }, { push: false }); },
  });

  const clearDay = () => setInfraParams({ day: null }, { push: false });
  return (
    <div className="ifr-a">
      <FilterBar cards={data.cards} filters={filters} searchRef={searchRef} />
      <WorkMemory days={data.workMemory} sources={data.sources} day={day} onDay={(d) => setInfraParams({ day: d }, { push: true })} />
      {bad.map((s) => <p key={s.source} className="ifr-quiet">{s.source}: {s.note ?? 'could not be read'}</p>)}
      <div className="ifr-a-split">
        <div className="nk-panel glass ifr-a-list" ref={listRef} role="listbox" aria-label="Systems" tabIndex={0}>
          {groups.map((g) => (
            <div key={g.key} role="group" aria-label={g.title}>
              <div className="ifr-a-head glass" aria-hidden>{g.title}<span className="ifr-meta">{g.cards.length}</span></div>
              <AnimatePresence initial={false}>{g.cards.map((c) => <Row key={c.id} c={c} on={c.id === selected} now={now} />)}</AnimatePresence>
            </div>
          ))}
          {!ids.length && (
            <div className="ifr-a-empty">
              <p className="ifr-quiet">{data.cards.length ? 'No systems match' : 'Nothing read yet. Canopy reads launchd, your dashboards, the lake and your cloud agents.'}</p>
              {data.cards.length > 0 && <Button onClick={() => setInfraParams({ status: null, src: null, q: null }, { push: true })}>Clear filters</Button>}
            </div>
          )}
        </div>
        {card && (
          <aside className="nk-panel glass ifr-pane" aria-label={`${card.name} details`}>
            <header className="ifr-a-pane-head">
              <h2 className="ifr-title">{card.name}</h2>
              <span className="ifr-chip">{srcLabel(srcOf(card), [card])}</span>
              {card.cadence && <span className="ifr-meta">{card.cadence}</span>}
              {day && <Button icon={ArrowLeft} onClick={clearDay}>Back to {card.name}</Button>}
            </header>
            <div className="ifr-a-body">{day ? <DaySessions day={day} /> : <CardDetail card={card} now={now} />}</div>
          </aside>
        )}
        {!card && day && (
          <aside className="nk-panel glass ifr-pane" aria-label="Work Memory day">
            <header className="ifr-a-pane-head"><Button icon={ArrowLeft} onClick={clearDay}>Back to systems</Button></header>
            <div className="ifr-a-body"><DaySessions day={day} /></div>
          </aside>
        )}
      </div>
    </div>
  );
}
