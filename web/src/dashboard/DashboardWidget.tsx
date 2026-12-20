import { type ReactNode, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { GripVertical, Pencil, X } from 'lucide-react';
import { leafSpring } from '../ui/motion';
import { Button, IconButton, Menu, Segmented } from '../ui';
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
          <IconButton
            icon={GripVertical}
            label={`Reorder ${label}, position ${index + 1} of ${total}`}
            className="hm-dash-handle"
            draggable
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
          />
          <div className="hm-dash-toolbar-mid">
            <Segmented label={`${label} size`} value={String(item.size) as '1' | '2' | '3'} onChange={(v) => onSize(Number(v) as WidgetSize)}
              options={([1, 2, 3] as const).map((n) => ({ value: String(n) as '1' | '2' | '3', label: SIZE_LABEL[n][0] }))} />
            {onTall && TALL_WIDGETS.has(item.id) && (
              <Button variant={item.tall ? 'primary' : 'default'} aria-pressed={Boolean(item.tall)} aria-label={`Tall ${label}`} title="Show twice as many rows" onClick={() => onTall(!item.tall)}>Tall</Button>
            )}
            {onCost && COST_WIDGETS.has(item.id) && (
              <Button variant={costOn ? 'primary' : 'default'} aria-pressed={costOn} aria-label={`Cost ${label}`} title="Show estimated cost" onClick={() => onCost(!costOn)}>Cost</Button>
            )}
          </div>
          {chart && onEditChart && <IconButton icon={Pencil} label={`Edit chart ${label}`} onClick={onEditChart} />}
          <IconButton icon={X} label={chart ? `Delete chart ${label}` : `Remove ${label} from dashboard`} onClick={(e) => {
            const handles = Array.from(document.querySelectorAll<HTMLElement>('.hm-dash-handle'));
            const mine = e.currentTarget.closest('.hm-dash-toolbar')?.querySelector<HTMLElement>('.hm-dash-handle');
            const i = mine ? handles.indexOf(mine) : -1;
            const next = handles[i + 1] ?? handles[i - 1] ?? document.querySelector<HTMLElement>('.hm-dash-primary');
            if (chart && onRemoveChart) onRemoveChart(); else onHide();
            requestAnimationFrame(() => next?.focus());
          }} />
        </div>
      )}
      {editing && onSource && !chart && DATA_SET_WIDGETS.has(item.id) && (
        <div className="ds-source">
          <span>Data</span>
          <Menu label={`${label} data`} className="ds-menu" width={240} value={dataSets.some((d) => d.id === item.dataSet) ? item.dataSet : ''}
            trigger={dataSets.find((d) => d.id === item.dataSet)?.name ?? 'Dashboard range'}
            entries={[{ value: '', label: 'Dashboard range' }, ...dataSets.map((d) => ({ value: d.id, label: d.name }))]}
            onSelect={(v) => onSource(v || null)} />
        </div>
      )}
      <RangeSlot.Provider value={canRange && editing ? (
        <Menu label={`${label} time range`} width={160} value={item.range ?? 'today'}
          trigger={RANGE_LABEL[item.range ?? 'today']}
          entries={(rangesOf(item.id) ?? []).map((r) => ({ value: r, label: RANGE_LABEL[r] }))}
          onSelect={(v) => onRange(v as TileTimeRange)} />
      ) : null}>
        {children}
      </RangeSlot.Provider>
    </motion.div>
  );
}
