import { useRef, type KeyboardEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import { SETTINGS_GROUPS, SETTINGS_ORDER, type SettingsSectionId } from './settingsSections';

interface Props {
  section: SettingsSectionId;
  entries: Record<SettingsSectionId, { label: string; icon: LucideIcon }>;
  onSelect: (id: SettingsSectionId) => void;
}

/** The tab list in the Settings rail: group labels with a tab per section. Arrow keys, Home and End move through all groups in order. */
export function SettingsRail({ section, entries, onSelect }: Props) {
  const tabs = useRef<Partial<Record<SettingsSectionId, HTMLButtonElement | null>>>({});
  const idx = SETTINGS_ORDER.indexOf(section);
  const onKey = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
    const jump = e.key === 'Home' ? 0 : e.key === 'End' ? SETTINGS_ORDER.length - 1 : -1;
    if (!d && jump < 0) return;
    e.preventDefault();
    const next = SETTINGS_ORDER[jump >= 0 ? jump : (idx + d + SETTINGS_ORDER.length) % SETTINGS_ORDER.length];
    onSelect(next);
    tabs.current[next]?.focus();
  };
  return (
    <div className="flex flex-col gap-3" role="tablist" aria-orientation="vertical" aria-label="Settings sections" onKeyDown={onKey}>
      {SETTINGS_GROUPS.map((g) => (
        <div key={g.id} className="st-group" role="presentation">
          <div className="st-group-label" role="presentation">{g.label}</div>
          {g.sections.map((id) => {
            const { label, icon: Icon } = entries[id];
            return (
              <button key={id} ref={(el) => { tabs.current[id] = el; }} type="button" role="tab" id={`st-tab-${id}`} aria-selected={section === id} aria-controls="st-panel"
                tabIndex={section === id ? 0 : -1} className="st-tab" onClick={() => onSelect(id)}>
                <Icon size={16} />{label}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
