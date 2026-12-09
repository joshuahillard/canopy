import { Dot, lastRunText, Strip, WorkMemory } from './parts';
import { CardDetail } from './CardDetail';
import { boardOrder, exact, statusOf, STATUS_LABEL, type Card, type Infra, workMemoryNote } from './types';

function Tile({ card, now, on, onSelect }: { card: Card; now: number; on: boolean; onSelect: (id: string) => void }) {
  const s = statusOf(card.status);
  return (
    <button type="button" className={`nk-panel glass ifr-tile${card.red ? ' ifr-red' : ''}${on ? ' is-on' : ''}`} data-card={card.id} aria-pressed={on} aria-label={`${card.name}, ${STATUS_LABEL[s]}`} onClick={() => onSelect(card.id)}>
      <span className="ifr-tile-head"><Dot status={s} /><span className="ifr-name">{card.name}</span></span>
      <span className="ifr-tile-line"><span className="ifr-chip">{card.source}</span><span className="ifr-meta ifr-ellip" title={card.lastRunAt ? exact(card.lastRunAt) : 'Never run'}>{[lastRunText(card, now), card.cadence].filter(Boolean).join(' · ')}</span></span>
      <span className="ifr-meta ifr-clamp">{card.detail}</span>
      <Strip card={card} />
    </button>
  );
}

/** A status board of glass tiles, red first, with the selected tile's runs in a right rail. */
export function Systems({ data, now, selectedId, onSelect }: { data: Infra; now: number; selectedId: string | null; onSelect: (id: string) => void }) {
  const cards = boardOrder(data.cards);
  const picked = cards.find((c) => c.id === selectedId) ?? cards[0] ?? null;
  const wm = workMemoryNote(data.sources);
  const bad = data.sources.filter((s) => !s.ok && s !== wm);
  return (
    <div className="ifr-board">
      <WorkMemory days={data.workMemory} sources={data.sources} />
      {bad.map((s) => <p key={s.source} className="ifr-quiet">{s.source}: {s.note ?? 'could not be read'}</p>)}
      <div className="ifr-split">
        {cards.length ? (
          <div className="ifr-grid">{cards.map((c) => <Tile key={c.id} card={c} now={now} on={c.id === picked?.id} onSelect={onSelect} />)}</div>
        ) : <p className="ifr-quiet">Nothing read yet. Canopy reads launchd, your dashboards, the lake and your cloud agents.</p>}
        {picked && (
          <aside className="nk-panel glass ifr-rail" aria-label={`${picked.name} details`}>
            <h2 className="ifr-title">{picked.name}</h2>
            <CardDetail card={picked} now={now} />
          </aside>
        )}
      </div>
    </div>
  );
}
