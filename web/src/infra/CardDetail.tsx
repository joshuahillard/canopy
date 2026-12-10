import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Segmented } from '../ui';
import { CardActions } from './CardActions';
import { Dot } from './parts';
import { relatedNotes } from './model';
import { setInfraParams, setInfraTab } from './route';
import { exact, hasLines, logOf, rel, ruleOf, runCells, statusOf, STATUS_LABEL, type Card, type CardExtra, type LogTail } from './types';

type RawNodes = [path: string, kindIdx: number, title: string][];
// Kept a minute so a vault set or changed in Settings shows up; a reply without nodes (no vault yet) is not kept.
let graphNodes: { at: number; nodes: Promise<RawNodes> } | null = null;
const loadNodes = () => {
  if (graphNodes && Date.now() - graphNodes.at < 60_000) return graphNodes.nodes;
  const drop = () => { graphNodes = null; return [] as RawNodes; };
  graphNodes = { at: Date.now(), nodes: fetch('api/workgraph/graph').then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((g: { nodes?: RawNodes }) => g.nodes ?? drop()).catch(drop) };
  return graphNodes.nodes;
};

function Logs({ out, err }: { out: LogTail | null; err: LogTail | null }) {
  const [which, setWhich] = useState<'out' | 'err'>('out');
  const both = hasLines(out) && hasLines(err);
  const tail = (both ? (which === 'out' ? out : err) : hasLines(out) ? out : err) as LogTail;
  const pre = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => { if (pre.current) pre.current.scrollTop = pre.current.scrollHeight; }, [tail]); // newest lines in view
  return (
    <>
      <div className="ifr-log-head">
        <h3 className="ifr-sub">Log</h3>
        {both && <Segmented label="Log stream" value={which} onChange={setWhich} options={[{ value: 'out', label: 'Output' }, { value: 'err', label: 'Errors' }]} />}
      </div>
      {tail.lines.length ? <pre ref={pre} className="ifr-log" tabIndex={0}>{tail.lines.join('\n')}</pre> : <p className="ifr-quiet">The log is empty.</p>}
    </>
  );
}

const Fact = ({ k, v }: { k: string; v: string }) => <div className="ifr-fact"><dt className="ifr-meta">{k}</dt><dd className="ifr-body">{v}</dd></div>;

/** One card in full: status and rule, facts, fix command, log tail, runs, related vault notes, link. */
export function CardDetail({ card, now }: { card: Card; now: number }) {
  const [extra, setExtra] = useState<CardExtra | null>(null);
  const [notes, setNotes] = useState<{ path: string; title: string }[] | null>(null);
  useEffect(() => { setExtra(null); setNotes(null); }, [card.id]);
  // A new run brings a new log tail and next run time, so the extra is read again when lastRunAt moves.
  useEffect(() => {
    let live = true;
    void fetch(`api/infra/card?id=${encodeURIComponent(card.id)}`).then((r) => (r.ok ? r.json() : null)).then((x: CardExtra | null) => { if (live) setExtra(x); }, () => { if (live) setExtra(null); });
    void loadNodes().then((nodes) => { if (live) setNotes(relatedNotes(card, nodes)); });
    return () => { live = false; };
  }, [card.id, card.lastRunAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = statusOf(card.status);
  const runs = runCells(card).reverse();
  return (
    <div className="ifr-detail">
      <div className="ifr-status"><Dot status={s} /><span className="ifr-status-word">{STATUS_LABEL[s]}</span><span className="ifr-meta">{rel(card.lastRunAt, now)}</span></div>
      <CardActions card={card} extra={extra} />
      <p className="ifr-body">{ruleOf(card)}</p>
      {card.detail && <p className="ifr-body ifr-detail-text">{card.detail}</p>}
      <dl className="ifr-facts">
        <Fact k="Last run" v={card.lastRunAt ? exact(card.lastRunAt) : 'Never'} />
        {extra?.nextRunAt != null && <Fact k="Next run" v={exact(extra.nextRunAt)} />}
        {extra?.schedule && <Fact k="Schedule" v={extra.schedule} />}
        <Fact k="Source" v={card.source} />
      </dl>
      {card.fix && <div className="ifr-fix"><code className="ifr-code">{card.fix}</code></div>}
      {extra && logOf(extra) && <Logs key={card.id} out={extra.stdout} err={extra.stderr} />}
      <h3 className="ifr-sub">{runs.length === 0 ? 'Runs' : runs.length === 1 ? 'Last run' : `Last ${runs.length} runs`}</h3>
      {runs.length ? (
        <ul className="ifr-runs">
          {runs.map((r, i) => (
            <li key={`${r.at}:${r.status}:${i}`} className="ifr-run">
              <Dot status={r.status} />
              <span className="ifr-run-time">{exact(r.at)}</span>
              <span className="ifr-meta ifr-run-note">{r.note ?? STATUS_LABEL[statusOf(r.status)]}</span>
            </li>
          ))}
        </ul>
      ) : <p className="ifr-quiet">No runs recorded yet. {card.source} adds one each time it runs.</p>}
      <h3 className="ifr-sub">Related notes</h3>
      {notes?.length ? (
        <ul className="ifr-notes">
          {notes.map((n) => (
            <li key={n.path}>
              <button type="button" className="st-row ifr-note" onClick={() => { setInfraTab('graph'); setInfraParams({ gnote: n.path }, { push: false }); }}>
                <span className="ifr-body ifr-ellip">{n.title}</span><span className="ifr-meta ifr-ellip">{n.path}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : notes && <p className="ifr-quiet">No vault notes mention this yet.</p>}
    </div>
  );
}
