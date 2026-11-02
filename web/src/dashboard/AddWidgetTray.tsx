import type { DashboardItem } from './types';
import { WIDGET_LABELS } from './types';

export function AddWidgetTray({ hidden, onAdd }: { hidden: DashboardItem[]; onAdd: (id: DashboardItem['id']) => void }) {
  if (hidden.length === 0) return null;
  return (
    <section className="hm-dash-tray" aria-labelledby="hm-dash-tray-title">
      <h2 id="hm-dash-tray-title" className="hm-dash-tray-title">Add widget</h2>
      <div className="hm-dash-tray-list">
        {hidden.map((i) => (
          <button key={i.id} type="button" className="hm-dash-tray-btn" onClick={() => onAdd(i.id)}>
            Add {WIDGET_LABELS[i.id]}
          </button>
        ))}
      </div>
    </section>
  );
}
