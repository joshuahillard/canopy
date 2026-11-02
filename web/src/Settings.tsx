import { useCallback, useRef, useState, type KeyboardEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Bell, BookOpen, Bot, Keyboard, Palette, Plug, Puzzle, X } from 'lucide-react';
import { GlassOverlay, IconButton, Segmented } from './ui';
import { leafFade } from './ui/motion';
import type { Overrides } from './shortcuts';
import { MODELS, PERMISSION_MODES } from './models';
import { Field, Hint, Row } from './settings/ui';
import { ModelsSection } from './settings/Models';
import { McpSection } from './settings/Mcp';
import { PluginsSection } from './settings/Plugins';
import { ShortcutsSection } from './settings/Shortcuts';
import { VaultSection } from './vault/VaultSettings'; // board lane
import { NotifySettings } from './qol/NotifySettings';

export type TextSize = 'small' | 'default' | 'large';
export interface AppSettings {
  textSize: TextSize; sound: boolean; bindings: Overrides;
  sessions: { model: string; permissionMode: string; cwd: string };
  accent?: string; density?: 'comfortable' | 'compact'; motion?: 'full' | 'reduced'; titleLines?: 1 | 2;
}

export const SETTINGS_KEY = 'agentwatch.settings';
export const DEFAULT_SETTINGS: AppSettings = { textSize: 'default', sound: true, bindings: {}, sessions: { model: 'claude-opus-5-5', permissionMode: 'acceptEdits', cwd: '' } };

const ACCENTS = [
  { name: 'Blue', fill: '#215ed7', text: '#6d91e6' },
  { name: 'Violet', fill: '#6b46c8', text: '#a58ae6' },
  { name: 'Teal', fill: '#1d8a8a', text: '#5fc4c4' },
  { name: 'Green', fill: '#2c8a55', text: '#74c795' },
  { name: 'Amber', fill: '#b57a1a', text: '#e0b266' },
  { name: 'Rose', fill: '#c0405a', text: '#e98aa0' },
];
const SIZES: { value: TextSize; label: string }[] = [
  { value: 'small', label: 'Small' },
  { value: 'default', label: 'Default' },
  { value: 'large', label: 'Large' },
];
const SCALE: Record<TextSize, number> = { small: 0.9, default: 1, large: 1.125 };

const known = (ids: string[], v: unknown, fallback: string) => (ids.includes(v as string) ? (v as string) : fallback);

export function readSettings(): AppSettings {
  try {
    const p = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
    const d = DEFAULT_SETTINGS;
    return {
      ...d,
      ...p,
      textSize: known(SIZES.map((s) => s.value), p.textSize, d.textSize) as TextSize,
      sound: typeof p.sound === 'boolean' ? p.sound : d.sound,
      bindings: { ...p.bindings },
      sessions: {
        ...d.sessions,
        ...p.sessions,
        model: known(MODELS.map((m) => m.id), p.sessions?.model, d.sessions.model),
        permissionMode: known(PERMISSION_MODES.map((m) => m.id), p.sessions?.permissionMode, d.sessions.permissionMode),
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function useSettings(): [AppSettings, (patch: Partial<AppSettings>) => void] {
  const [s, setS] = useState<AppSettings>(readSettings);
  const update = useCallback((patch: Partial<AppSettings>) => {
    setS((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  return [s, update];
}

export function applyAppearance(s: AppSettings): void {
  const root = document.documentElement;
  root.style.zoom = String(SCALE[s.textSize]);
  const a = ACCENTS.find((x) => x.fill === s.accent) ?? ACCENTS[0];
  root.style.setProperty('--accent-fill', a.fill);
  root.style.setProperty('--color-accent', a.fill);
  root.style.setProperty('--accent-text', a.text);
  root.style.setProperty('--color-accent-text', a.text);
  root.style.setProperty('--focus-ring', a.text);
  root.classList.toggle('nk-compact', s.density === 'compact');
  root.classList.toggle('nk-reduce-motion', s.motion === 'reduced');
  root.classList.toggle('nk-title-1', s.titleLines === 1);
}

type Section = 'appearance' | 'notifications' | 'models' | 'mcp' | 'plugins' | 'shortcuts' | 'vault';
const SECTIONS: { id: Section; label: string; icon: typeof Palette }[] = [
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'models', label: 'Models', icon: Bot },
  { id: 'mcp', label: 'MCP servers', icon: Plug },
  { id: 'plugins', label: 'Plugins', icon: Puzzle },
  { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard },
  { id: 'vault', label: 'Obsidian vault', icon: BookOpen }, // board lane
];

function Appearance({ settings, onChange }: { settings: AppSettings; onChange: (p: Partial<AppSettings>) => void }) {
  const accent = settings.accent ?? ACCENTS[0].fill;
  const set = (p: Partial<AppSettings>) => { onChange(p); applyAppearance({ ...settings, ...p }); };
  return (
    <>
      <Field label="Accent color">
        <div role="radiogroup" aria-label="Accent color" className="flex gap-2">
          {ACCENTS.map((a) => (
            <button key={a.fill} type="button" role="radio" aria-checked={accent === a.fill} aria-label={a.name} title={a.name} className="st-swatch" style={{ background: a.fill }} onClick={() => set({ accent: a.fill })} />
          ))}
        </div>
      </Field>
      <Row label="Text size"><Segmented value={settings.textSize} options={SIZES} onChange={(textSize) => set({ textSize })} /></Row>
      <Row label="Density"><Segmented value={settings.density ?? 'comfortable'} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} onChange={(density) => set({ density })} /></Row>
      <Row label="Motion"><Segmented value={settings.motion ?? 'full'} options={[{ value: 'full', label: 'Full' }, { value: 'reduced', label: 'Reduced' }]} onChange={(motion) => set({ motion })} /></Row>
      <Row label="Chat tile titles"><Segmented value={String(settings.titleLines ?? 2) as '1' | '2'} options={[{ value: '1', label: '1 line' }, { value: '2', label: '2 lines' }]} onChange={(v) => set({ titleLines: v === '1' ? 1 : 2 })} /></Row>
      <Hint>Changes apply right away.</Hint>
    </>
  );
}

export function Settings({ open, onClose, settings, onChange, section: requested, onSection }: { open: boolean; onClose: () => void; settings: AppSettings; onChange: (patch: Partial<AppSettings>) => void; section: string | null; onSection: (id: Section) => void }) {
  const still = useReducedMotion();
  const section: Section = SECTIONS.find((s) => s.id === requested)?.id ?? 'appearance';
  const setSection = onSection;
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const idx = SECTIONS.findIndex((s) => s.id === section);
  const onKey = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (idx + d + SECTIONS.length) % SECTIONS.length;
    setSection(SECTIONS[n].id);
    tabs.current[n]?.focus();
  };
  return (
    <GlassOverlay open={open} onClose={onClose} labelledBy="settings-title" className="st-shell">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={still ? { duration: 0.01 } : leafFade} className="flex h-full w-full">
        <div className="st-rail">
          <h2 id="settings-title" className="px-2 pb-3 text-[15px] font-semibold text-text">Settings</h2>
          {/* A tablist may only hold tabs, so the heading sits outside it; display: contents keeps the rail layout. */}
          <div role="tablist" aria-orientation="vertical" aria-label="Settings sections" onKeyDown={onKey} className="contents">
          {SECTIONS.map(({ id, label, icon: Icon }, i) => (
            <button key={id} ref={(el) => { tabs.current[i] = el; }} type="button" role="tab" id={`st-tab-${id}`} aria-selected={section === id} aria-controls="st-panel" tabIndex={section === id ? 0 : -1} className="st-tab" onClick={() => setSection(id)}>
              <Icon size={16} />{label}
            </button>
          ))}
          </div>
        </div>
        <div className="st-body" role="tabpanel" id="st-panel" aria-labelledby={`st-tab-${section}`}>
          <div className="flex items-center justify-between">
            <h3 className="text-[15px] font-semibold text-text">{SECTIONS[idx].label}</h3>
            <IconButton icon={X} label="Close settings" onClick={onClose} />
          </div>
          {section === 'appearance' && <Appearance settings={settings} onChange={onChange} />}
          {section === 'models' && <ModelsSection settings={settings} onChange={onChange} />}
          {section === 'mcp' && <McpSection />}
          {section === 'plugins' && <PluginsSection />}
          {section === 'vault' && <VaultSection />}
          {section === 'notifications' && <NotifySettings sound={settings.sound} onSound={(sound) => onChange({ sound })} />}
          {section === 'shortcuts' && <ShortcutsSection settings={settings} onChange={onChange} />}
        </div>
      </motion.div>
    </GlassOverlay>
  );
}
