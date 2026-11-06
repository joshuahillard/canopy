import { type ReactNode, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { GripVertical, Pencil, X } from 'lucide-react';
import { leafSpring } from '../ui/motion';
import { RANGE_LABEL } from './usageMath';
import { RangeSlot } from './rangeSlot';
import type { DataSet } from './facts';
import { COST_WIDGETS, DATA_SET_WIDGETS, TALL_WIDGETS, WIDGET_IDS, isChartItem, rangesOf, type DashboardItem, type IndicatorTileId, type ItemId, type TileTimeRange, type WidgetId, type WidgetSize } from './types';

const SIZE_LABEL: Record<WidgetSize, string> = { 1: 'Small', 2: 'Medium', 3: 'Large' };
const MIN_HEIGHT: Record<WidgetId, number> = {
  costByProject: 160,
  productivity: 160, timeByProject: 120,
  agentsWorking: 120, waitingOnYou: 120, costToday: 120, tokensToday: 120,
  stats: 20, activity: 160, recent: 160, today: 160,
  liveStrip: 20, usageGraph: 200, costByDay: 200, models: 160, agentOutcomes: 160, folders: 160, agentTime: 120, repoGraphs: 120, month: 160, topChats: 160, hours: 160, tools: 160, cache: 160, cloudAgents: 160,
};

const isItemId = (id: string): id is ItemId => isChartItem(id) || (WIDGET_IDS as readonly string[]).includes(id);

type Props = {
  item: DashboardItem;
  /** Name shown to people and read by screen readers. */
  label: string;
  dataSets?: DataSet[];
  onSource?: (dataSetId: string | null) => void;
  onEditChart?: () => void;
  onRemoveChart?: () => void;
  index: number;
  total: number;
  editing: boolean;
  canRange: boolean;
  onSize: (size: WidgetSize) => void;
  onHide: () => void;
  onTall?: (tall: boolean) => void;
  /** Whether Models or Folders shows cost now, and the toggle that keeps the choice on this widget. */
  costOn?: boolean;
  onCost?: (on: boolean) => void;
  onRange: (range: TileTimeRange) => void;
  onDrop: (dragId: ItemId, targetId: ItemId) => void;
  onMoveKey: (id: IndicatorTileId | DashboardItem['id'], delta: number) => void;
  children: ReactNode;
  className?: string;
};

export function DashboardWidget({
  item, label, dataSets = [], onSource, onEditChart, onRemoveChart, index, total, editing, canRange, onSize, onHide, onTall, costOn = false, onCost, onRange, onDrop, onMoveKey, children, className = '',
}: Props) {
  const reduce = useReducedMotion();
  const chart = isChartItem(item.id);
  const dragId = useRef<string | null>(null);

  return (
    <motion.div
      layout={editing && !reduce}
      transition={reduce ? { duration: 0 } : leafSpring}
      className={`hm-dash-widget ${editing ? 'hm-dash-widget-editing' : ''} ${className}`.trim()}
      data-widget={item.id}
      data-size={item.size}
      style={{ minHeight: chart ? 240 : MIN_HEIGHT[item.id as WidgetId] }}
      onDragOver={(e) => { if (editing) e.preventDefault(); }}
      onDrop={(e) => {
        if (!editing) return;
        e.preventDefault();
        const id = e.dataTransfer.getData('text/canopy-widget') || dragId.current;
        if (id && id !== item.id && isItemId(id)) onDrop(id, item.id);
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
            {onCost && COST_WIDGETS.has(item.id) && (
              <button type="button" className={costOn ? 'hm-dash-pill is-on' : 'hm-dash-pill'} aria-pressed={costOn}
                aria-label={`Cost ${label}`} title="Show estimated cost" onClick={() => onCost(!costOn)}>Cost</button>
            )}
          </div>
          {chart && onEditChart && (
            <button type="button" className="hm-dash-remove" aria-label={`Edit chart ${label}`} title="Edit chart" onClick={onEditChart}>
              <Pencil size={14} aria-hidden />
            </button>
          )}
          <button type="button" className="hm-dash-remove" aria-label={chart ? `Delete chart ${label}` : `Remove ${label} from dashboard`} onClick={(e) => {
            const handles = Array.from(document.querySelectorAll<HTMLElement>('.hm-dash-handle'));
            const mine = e.currentTarget.closest('.hm-dash-toolbar')?.querySelector<HTMLElement>('.hm-dash-handle');
            const i = mine ? handles.indexOf(mine) : -1;
            const next = handles[i + 1] ?? handles[i - 1] ?? document.querySelector<HTMLElement>('.hm-dash-primary');
            if (chart && onRemoveChart) onRemoveChart(); else onHide();
            requestAnimationFrame(() => next?.focus());
          }}>
            <X size={14} aria-hidden />
          </button>
        </div>
      )}
      {editing && onSource && !chart && DATA_SET_WIDGETS.has(item.id) && (
        <label className="ds-source">
          <span>Data</span>
          <select aria-label={`${label} data`} value={dataSets.some((d) => d.id === item.dataSet) ? item.dataSet : ''} onChange={(e) => onSource(e.target.value || null)}>
            <option value="">Dashboard range</option>
            {dataSets.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
      )}
      <RangeSlot.Provider value={canRange && editing ? (
        <select
          className="hm-dash-range dg-range"
          aria-label={`${label} time range`}
          value={item.range ?? 'today'}
          onChange={(e) => onRange(e.target.value as TileTimeRange)}
        >
          {(rangesOf(item.id) ?? []).map((r) => <option key={r} value={r}>{RANGE_LABEL[r]}</option>)}
        </select>
      ) : null}>
        {children}
      </RangeSlot.Provider>
    </motion.div>
  );
}
