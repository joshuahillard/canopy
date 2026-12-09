import { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { Button, IconButton } from '../ui';
import { safeHref } from '../safeHref';
import { Dot } from './parts';
import { exact, rel, ruleOf, runCells, statusOf, STATUS_LABEL, type Card } from './types';

function Fix({ cmd }: { cmd: string }) {
  const [done, setDone] = useState(false);
  const copy = () => { void navigator.clipboard?.writeText(cmd).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }, () => {}); };
  return (
    <div className="ifr-fix">
      <code className="ifr-code">{cmd}</code>
      <IconButton icon={done ? Check : Copy} label={done ? 'Copied' : 'Copy command'} onClick={copy} />
    </div>
  );
}

/** One card in full: status and rule, detail, fix command, the newest 14 runs, link. Shown in the rail. */
export function CardDetail({ card, now }: { card: Card; now: number }) {
  const s = statusOf(card.status);
  const runs = runCells(card).reverse();
  const href = card.link ? safeHref(card.link) : undefined;
  return (
    <div className="ifr-detail">
      <div className="ifr-status"><Dot status={s} /><span className="ifr-status-word">{STATUS_LABEL[s]}</span><span className="ifr-meta">{rel(card.lastRunAt, now)}</span></div>
      <p className="ifr-body">{ruleOf(card)}</p>
      {card.detail && <p className="ifr-body ifr-detail-text">{card.detail}</p>}
      {card.fix && <Fix cmd={card.fix} />}
      <h3 className="ifr-sub">{runs.length === 0 ? 'Runs' : runs.length === 1 ? 'Last run' : `Last ${runs.length} runs`}</h3>
      {runs.length ? (
        <ul className="ifr-runs">
          {runs.map((r) => (
            <li key={r.at} className="ifr-run">
              <Dot status={r.status} />
              <span className="ifr-run-time">{exact(r.at)}</span>
              <span className="ifr-meta ifr-run-note">{r.note ?? STATUS_LABEL[statusOf(r.status)]}</span>
            </li>
          ))}
        </ul>
      ) : <p className="ifr-quiet">No runs recorded yet. {card.source} adds one each time it runs.</p>}
      {href && <Button icon={ExternalLink} onClick={() => window.open(href, '_blank', 'noopener,noreferrer')}>Open details</Button>}
    </div>
  );
}
