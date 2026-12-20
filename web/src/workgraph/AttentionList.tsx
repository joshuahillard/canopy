import { X } from 'lucide-react';
import { IconButton } from '../ui';
import { ageLabel, attnOf, type NoteActions } from './actions';
import { varFor, type GraphModel } from './model';
import { ActionButtons } from './NotePanel';

export interface AttentionListProps {
  model: GraphModel;
  /** Notes the current filters keep; null keeps all. */
  selected: number | null;
  actions: NoteActions;
  onSelect(i: number): void;
  onClose(): void;
}

/** The Needs attention lens: flagged notes, oldest first, each with the note actions. */
export function AttentionList({ model, selected, actions, onSelect, onClose }: AttentionListProps) {
  const rows = model.attnList;
  return (
    <aside className="al cg-glass" aria-label="Needs attention">
      <div className="al-head">
        <span>Needs attention <em>{rows.length}</em></span>
        <IconButton icon={X} label="Close needs attention" onClick={onClose} />
      </div>
      <div className="al-body">
        {rows.length === 0 && <p className="al-empty">Nothing needs attention</p>}
        {rows.map((i) => {
          const n = model.nodes[i];
          const a = attnOf(model, i);
          return (
            <div key={i} className={`al-row ${i === selected ? 'is-on' : ''}`}>
              <button type="button" className="st-row al-main" aria-current={i === selected ? 'true' : undefined} onClick={() => onSelect(i)}>
                <i className="np-dot" style={{ background: `var(${varFor(n.kind)})` }} aria-hidden />
                <span className="al-text">
                  <span className="np-row-t">{n.title}</span>
                  <span className="al-why">{a?.why}</span>
                </span>
                <span className="al-meta"><span>{n.kind}</span>{a?.since && <span>{ageLabel(a.since)}</span>}</span>
              </button>
              <ActionButtons path={n.path} actions={actions} compact />
            </div>
          );
        })}
      </div>
    </aside>
  );
}
