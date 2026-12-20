import { useRef, type FocusEvent, type KeyboardEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import { SETTINGS_GROUPS, SETTINGS_ORDER, type SettingsSectionId } from './settingsSections';

type Props = {
  section: SettingsSectionId;
  entries: Record<SettingsSectionId, { label: string; icon: LucideIcon }>;
  onSelect: (id: SettingsSectionId) => void;
};

export function SettingsRail({ section, entries, onSelect }: Props) {
  const last = SETTINGS_ORDER.length - 1;
  const fresh = useRef(true);
  // The dialog moves focus onto the selected tab when it opens. That first focus gets no ring; any key press brings it back.
  const onFocus = (e: FocusEvent) => {
    if (!fresh.current) return;
    fresh.current = false;
    (e.target as HTMLElement).setAttribute('data-quiet', '');
  };
  const onKeyDown = (e: KeyboardEvent) => {
    (e.target as HTMLElement).removeAttribute('data-quiet');
    const at = SETTINGS_ORDER.indexOf(section);
    const next = at === last ? 0 : at + 1;
    const prev = at === 0 ? last : at - 1;
    const to: Record<string, number> = { ArrowDown: next, ArrowRight: next, ArrowUp: prev, ArrowLeft: prev, Home: 0, End: last };
    if (!(e.key in to)) return;
    e.preventDefault();
    const id = SETTINGS_ORDER[to[e.key]];
    onSelect(id);
    document.getElementById(`st-tab-${id}`)?.focus();
  };
  return (
    <div role="tablist" aria-orientation="vertical" aria-label="Settings sections" className="flex flex-col" style={{ gap: 'var(--space-3)' }} onKeyDown={onKeyDown} onFocus={onFocus}>
      {SETTINGS_GROUPS.map((g) => (
        <div key={g.id} role="presentation" className="st-group">
          <div role="presentation" className="st-group-label">{g.label}</div>
          {g.sections.map((id) => {
            const { label, icon: Icon } = entries[id];
            const on = id === section;
            return (
              <button key={id} type="button" role="tab" id={`st-tab-${id}`} aria-selected={on} aria-controls="st-panel" tabIndex={on ? 0 : -1} className="st-tab" onClick={() => onSelect(id)}>
                <Icon size={16} aria-hidden />{label}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
