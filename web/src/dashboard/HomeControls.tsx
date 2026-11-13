import { SlidersHorizontal } from 'lucide-react';
import { Menu, Segmented, type MenuEntry } from '../ui';
import { RANGE_LABEL, type UsageRange } from './usageMath';

const HEADER_RANGES: UsageRange[] = ['today', 'days7', 'days30', 'all'];

/** Today, 7 days, 30 days, All time. Nothing is selected while widgets hold mixed ranges. */
export function RangeSegment({ value, onChange }: { value: UsageRange | null; onChange: (r: UsageRange) => void }) {
  return (
    <Segmented
      className="hm-range-seg"
      label="Range for all widgets"
      value={value}
      options={HEADER_RANGES.map((r) => ({ value: r, label: RANGE_LABEL[r] }))}
      onChange={onChange}
    />
  );
}

type MenuProps = { names: string[]; active: string; onPick: (name: string) => void; onEdit?: () => void; label: string };

/** Layout picker; portaled kit Menu so the frosted blur samples the page, not a dashboard tile behind it. */
export function LayoutMenu({ names, active, onPick, onEdit, label }: MenuProps) {
  const entries: MenuEntry[] = [
    ...names.map((n) => ({ value: n, label: n })),
    ...(onEdit ? [{ value: '__edit__', label: 'Edit dashboard' }] : []),
  ];
  const icon = Boolean(onEdit);
  return (
    <Menu
      label={label}
      menuLabel="Layouts"
      title={label}
      iconOnly={icon}
      trigger={icon ? <SlidersHorizontal size={16} aria-hidden /> : <>{label}: {active}</>}
      entries={entries}
      value={active}
      onSelect={(v) => (v === '__edit__' ? onEdit?.() : onPick(v))}
      width={200}
    />
  );
}
