import { X } from 'lucide-react';
import { IconButton } from '../ui';
import { fmtDay } from './Heatmap';
import { SEGMENT_LABEL, rowsFor, type FlowSegment } from './FlowSankey';
import type { GraphModel } from './model';

export function FlowList({ model, segment, onClose, onDay }: { model: GraphModel; segment: FlowSegment; onClose(): void; onDay(d: string): void }) {
  const rows = rowsFor(model.flowRows, segment);
  return (
    <div className="fl cg-glass-sm" role="dialog" aria-label={`Sessions: ${SEGMENT_LABEL[segment]}`} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="fl-head">
        <span>Sessions: {SEGMENT_LABEL[segment]} <em>{rows.length}</em></span>
        <IconButton icon={X} label="Close sessions" onClick={onClose} />
      </div>
      <div className="fl-body">
        {rows.length === 0 && <p className="fl-empty">No sessions</p>}
        {rows.map(([session, day, repo, bits]) => (
          <button key={session} type="button" className="st-row fl-row" onClick={() => onDay(day)}>
            <span className="fl-day">{fmtDay(day)}</span>
            <span className="fl-repo">{repo || session}</span>
            <span className="fl-flags">{[bits & 2 ? 'Ticket' : '', bits & 4 ? 'Shipped' : ''].filter(Boolean).join(' · ')}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
