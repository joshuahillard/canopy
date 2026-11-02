import { type ReactNode, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { GripVertical, X } from 'lucide-react';
import { leafSpring } from '../ui/motion';
import { RANGE_LABEL } from './usageMath';
import { RangeSlot } from './rangeSlot';
import { TALL_WIDGETS, WIDGET_IDS, WIDGET_LABELS, WIDGET_RANGES, type DashboardItem, type IndicatorTileId, type TileTimeRange, type WidgetId, type WidgetSize } from './types';

const SIZE_LABEL: Record<WidgetSize, string> = { 1: 'Small', 2: 'Medium', 3: 'Large' };
const MIN_HEIGHT: Record<WidgetId, number> = {
  productivity: 190, timeByProject: 120,
  agentsWorking: 168, waitingOnYou: 168, costToday: 120, tokensToday: 120,
  stats: 20, activity: 205, recent: 490, today: 300,
  liveStrip: 20, usageGraph: 200, costByDay: 280, models: 280, agentOutcomes: 240, folders: 240, agentTime: 160, repoGraphs: 120, month: 240, topChats: 240, hours: 240, tools: 240, cache: 200,
};

const isWidgetId = (id: string): id is WidgetId => (WIDGET_IDS as readonly string[]).includes(id);

type Props = {
  item: DashboardItem;
  index: number;
  total: number;
  editing: boolean;
  canRange: boolean;
  onSize: (size: WidgetSize) => void;
  onHide: () => void;
  onTall?: (tall: boolean) => void;
  onRange: (range: TileTimeRange) => void;
  onDrop: (dragId: WidgetId, targetId: WidgetId) => void;
  onMoveKey: (id: IndicatorTileId | DashboardItem['id'], delta: number) => void;
  children: ReactNode;
  className?: string;
};

export function DashboardWidget({
  item, index, total, editing, canRange, onSize, onHide, onTall, onRange, onDrop, onMoveKey, children, className = '',
}: Props) {
  const reduce = useReducedMotion();
  const label = WIDGET_LABELS[item.id];
  const dragId = useRef<string | null>(null);

  return (
    <motion.div
      layout={editing && !reduce}
      transition={reduce ? { duration: 0 } : leafSpring}
      className={`hm-dash-widget ${editing ? 'hm-dash-widget-editing' : ''} ${className}`.trim()}
      data-widget={item.id}
      data-size={item.size}
      style={{ minHeight: MIN_HEIGHT[item.id] }}
      onDragOver={(e) => { if (editing) e.preventDefault(); }}
      onDrop={(e) => {
        if (!editing) return;
        e.preventDefault();
        const id = e.dataTransfer.getData('text/canopy-widget') || dragId.current;
        if (id && id !== item.id && isWidgetId(id)) onDrop(id, item.id);
        dragId.current = null;
      }}
    >
      {editing && (
        <div className="hm-dash-toolbar">
          <button
            type="button"
            className="hm-dash-handle"
            draggable
            aria-label={`Reorder ${label}`}
            aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
            onDragStart={(e) => {
              e.dataTransfer.setData('text/canopy-widget', item.id);
              e.dataTransfer.effectAllowed = 'move';
              dragId.current = item.id;
            }}
            onDragEnd={() => { dragId.current = null; }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); onMoveKey(item.id, -1); }
              if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); onMoveKey(item.id, 1); }
            }}
          >
            <GripVertical size={14} aria-hidden />
            <span className="sr-only">{label}, position {index + 1} of {total}</span>
          </button>
          <div className="hm-dash-toolbar-mid">
            {([1, 2, 3] as const).map((s) => (
              <button
                key={s}
                type="button"
                className={item.size === s ? 'hm-dash-pill is-on' : 'hm-dash-pill'}
                aria-pressed={item.size === s}
                aria-label={`${label} size ${SIZE_LABEL[s]}`}
                onClick={() => onSize(s)}
              >
                {SIZE_LABEL[s][0]}
              </button>
            ))}
            {onTall && TALL_WIDGETS.has(item.id) && (
              <button type="button" className={item.tall ? 'hm-dash-pill is-on' : 'hm-dash-pill'} aria-pressed={Boolean(item.tall)}
                aria-label={`Tall ${label}`} title="Show twice as many rows" onClick={() => onTall(!item.tall)}>Tall</button>
            )}
          </div>
          <button type="button" className="hm-dash-remove" aria-label={`Remove ${label} from dashboard`} onClick={(e) => {
            const handles = Array.from(document.querySelectorAll<HTMLElement>('.hm-dash-handle'));
            const mine = e.currentTarget.closest('.hm-dash-toolbar')?.querySelector<HTMLElement>('.hm-dash-handle');
            const i = mine ? handles.indexOf(mine) : -1;
            const next = handles[i + 1] ?? handles[i - 1] ?? document.querySelector<HTMLElement>('.hm-dash-primary');
            onHide();
            requestAnimationFrame(() => next?.focus());
          }}>
            <X size={14} aria-hidden />
          </button>
        </div>
      )}
      <RangeSlot.Provider value={canRange && editing ? (
        <select
          className="hm-dash-range dg-range"
          aria-label={`${label} time range`}
          value={item.range ?? 'today'}
          onChange={(e) => onRange(e.target.value as TileTimeRange)}
        >
          {(WIDGET_RANGES[item.id] ?? []).map((r) => <option key={r} value={r}>{RANGE_LABEL[r]}</option>)}
        </select>
      ) : null}>
        {children}
      </RangeSlot.Provider>
    </motion.div>
  );
}
