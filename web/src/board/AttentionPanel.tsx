import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import type { BoardJson } from './api';
import type { BoardCfg } from './boardCfg';
import { checkBoard, ISSUE_LABELS, summarize, type IssueGroup } from './health';

const ORDER: IssueGroup[] = ['owner', 'gaps', 'slips', 'stale', 'paused', 'done', 'wip', 'dupes'];

export function AttentionPanel(p: { board: BoardJson; cfg: BoardCfg; today: string; onOpenCard: (id: string) => void; onClose: () => void }) {
  const issues = useMemo(() => checkBoard(p.board, p.cfg, p.today), [p.board, p.cfg, p.today]);
  const [closed, setClosed] = useState<Set<IssueGroup>>(new Set());
  const toggle = (g: IssueGroup) => setClosed((c) => { const n = new Set(c); if (!n.delete(g)) n.add(g); return n; });
  const groups = ORDER.map((g) => ({ g, rows: issues.filter((i) => i.group === g) })).filter((x) => x.rows.length);
  return (
    <aside className="at-panel glass" aria-label="Attention">
      <header className="at-head">
        <h2 className="at-title">Attention <span className="at-total">{issues.length}</span></h2>
        <button type="button" className="nk-icon-btn" aria-label="Close attention panel" onClick={p.onClose}><X size={16} /></button>
      </header>
      <div className="at-body">
        {groups.length === 0 && <p className="at-empty">Nothing needs attention.</p>}
        {groups.map(({ g, rows }) => (
          <section key={g} className={`at-group at-${g}`} aria-label={ISSUE_LABELS[g]}>
            <h3 className="at-group-h">
              <button type="button" className="at-group-btn" aria-expanded={!closed.has(g)} onClick={() => toggle(g)}>
                {closed.has(g) ? <ChevronRight size={13} aria-hidden /> : <ChevronDown size={13} aria-hidden />}
                <span className="at-group-name">{ISSUE_LABELS[g]}</span><span className="at-count">{rows.length}</span>
              </button>
            </h3>
            {!closed.has(g) && <ul className="at-list">
              {rows.map((i, n) => (
                <li key={`${i.cardId}-${n}`}>
                  <button type="button" className="at-row" onClick={() => p.onOpenCard(i.cardId)}>
                    <span className="at-row-title">{i.title}</span>
                    <span className="at-row-reason">{i.reason}</span>
                  </button>
                </li>
              ))}
            </ul>}
          </section>
        ))}
      </div>
    </aside>
  );
}

export function HealthBar(p: { board: BoardJson; cfg: BoardCfg; today: string }) {
  const s = useMemo(() => summarize(p.board, p.cfg, p.today), [p.board, p.cfg, p.today]);
  return (
    <span className="at-bar" role="group" aria-label="Board health">
      <span><b>{s.open}</b> open</span>
      <span><b>{s.points}</b> pts in progress</span>
      <span className={s.overdue ? 'at-bad' : ''}><b>{s.overdue}</b> overdue</span>
      <span title="Active cards with start, due, size and acceptance criteria"><b>{s.accuracy === null ? '-' : `${s.accuracy}%`}</b> ready</span>
    </span>
  );
}
