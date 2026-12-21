import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Activity, Archive, Bell, BookOpen, Bot, Database, Inbox, KanbanSquare, Keyboard, Palette, Plug, Puzzle, Smartphone, Sprout, X, type LucideIcon } from 'lucide-react';
import { Button, GlassOverlay, IconButton, Segmented } from './ui';
import { leafFade } from './ui/motion';
import type { Overrides } from './shortcuts';
import type { State } from './shared';
import { PERMISSION_MODES, choosableModel } from './models';
import { Field, Hint, Row, Slider, Switch } from './settings/ui';
import { attachmentDisplayOf } from './attachmentDisplay';
import { ProvidersSection } from './settings/Providers';
import { McpSection } from './settings/Mcp';
import { PluginsSection } from './settings/Plugins';
import { ShortcutsSection } from './settings/Shortcuts';
import { ArchivePage } from './settings/ArchivePage';
import { InboxSettings } from './settings/InboxSettings';
import { SettingsRail } from './settings/SettingsRail';
import type { SettingsSectionId } from './settings/settingsSections';
import { VaultSection } from './vault/VaultSettings'; // board lane
import { BoardSection } from './board/BoardSettings';
import { openBoard } from './board/route';
import { PhoneSection } from './settings/Phone';
import { DataSection } from './settings/Data';
import { HealthPage } from './setup/Setup';
import { NotifySettings } from './qol/NotifySettings';
import { ThemeSection } from './themes/ThemeSection';
import { activeTheme, useActiveThemeId, applyCustomTheme, clearCustomTheme, setActiveTheme } from './themes/applyTheme';

// With no Motion choice saved, the OS reduced-motion setting decides.
const motionOf = (m?: 'full' | 'reduced') => m ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full');

export type TextSize = 'small' | 'default' | 'large';
/** 'system' follows prefers-color-scheme. index.html reads the same key before first paint and sets html[data-theme]. */
export type Theme = 'system' | 'light' | 'dark';
export interface AppSettings {
  textSize: TextSize; sound: boolean; bindings: Overrides;
  /** account: the account new chats start on, per CLI id. Missing means the CLI's default account. Automations never read it. */
  sessions: { model: string; permissionMode: string; cwd: string; account?: Record<string, string> };
  accent?: string; density?: 'comfortable' | 'compact'; motion?: 'full' | 'reduced'; titleLines?: 1 | 2; theme?: Theme;
  /** What Enter does with a message typed while a chat is working. */
  busySend?: 'queue' | 'steer';
  /** How solid surfaces are: 0 is full glass (the default), 100 is solid with no blur or tint. */
  solid?: number;
  /** While workers run, the agent tree takes the screen and the chat shrinks. */
  followWorkers?: boolean;
  /** The duck that plays along the top of the composer while a turn runs. Off only when false. */
  mascot?: boolean;
  providers?: {
    hidden?: string[]; model?: Record<string, string>; maskEmails?: boolean;
    /** Fill usage meters with what is left (default) instead of what is used. */
    showRemaining?: boolean;
    /** Agent CLIs scope: per-project overrides keyed by project folder; Global uses hidden and model above. */
    projects?: Record<string, { hidden?: string[]; model?: Record<string, string> }>;
  };
  /** Settings > Archive: list archived chats alongside active ones in the sidebar. */
  showArchivedInSidebar?: boolean;
  /** Composer attachment chips (compact) or cards (preview tiles). */
  attachmentDisplay?: 'chips' | 'cards';
}

export const SETTINGS_KEY = 'canopy.settings';
// Falls back to the agentwatch.settings key that old installs wrote.
export const readSettingsRaw = (): string | null => localStorage.getItem(SETTINGS_KEY) ?? localStorage.getItem('agentwatch.settings');
export const DEFAULT_SETTINGS: AppSettings = { textSize: 'default', sound: true, bindings: {}, sessions: { model: 'claude-opus-5-5', permissionMode: 'acceptEdits', cwd: '' }, theme: 'system' };

/* fill carries white text at 4.5:1 or more; text is the accent as text on the black, textLight on the paper (4.5:1 on every surface, hover included). */
const ACCENTS = [
  { name: 'Sage', fill: '#3d7a5a', text: '#8cc4a4', textLight: '#2f6b4d' },
  { name: 'Blue', fill: '#2563eb', text: '#6d91e6', textLight: '#1f55c2' },
  { name: 'Violet', fill: '#6b46c8', text: '#a58ae6', textLight: '#5f3fb8' },
  { name: 'Teal', fill: '#167676', text: '#5fc4c4', textLight: '#126a6a' },
  { name: 'Green', fill: '#24764a', text: '#74c795', textLight: '#1f6b42' },
  { name: 'Amber', fill: '#9a6410', text: '#e0b266', textLight: '#7d5006' },
  { name: 'Rose', fill: '#b83a53', text: '#e98aa0', textLight: '#ad2f49' },
];
/* Settings saved before the fills were darkened for white text keep their swatch. */
/* The old blue default moves to Sage, the Canopy theme (Josh 2026-11-02); Blue stays pickable. */
const ACCENT_ALIASES: Record<string, string> = { '#215ed7': '#3d7a5a', '#1d8a8a': '#167676', '#2c8a55': '#24764a', '#b57a1a': '#9a6410', '#c0405a': '#b83a53' };
const THEME_HINTS: Record<Theme, string> = { system: 'System follows your OS.', light: 'Light stays light, whatever your OS uses.', dark: 'Dark stays dark, whatever your OS uses.' };
const THEMES: { value: Theme; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];
const SIZES: { value: TextSize; label: string }[] = [
  { value: 'small', label: 'Small' },
  { value: 'default', label: 'Default' },
  { value: 'large', label: 'Large' },
];
const SCALE: Record<TextSize, number> = { small: 0.9, default: 1, large: 1.125 };

const known = (ids: string[], v: unknown, fallback: string) => (ids.includes(v as string) ? (v as string) : fallback);

export const solidPercent = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : 0);

export function readSettings(): AppSettings {
  try {
    const p = JSON.parse(readSettingsRaw() ?? '{}');
    const d = DEFAULT_SETTINGS;
    return {
      ...d,
      ...p,
      textSize: known(SIZES.map((s) => s.value), p.textSize, d.textSize) as TextSize,
      sound: typeof p.sound === 'boolean' ? p.sound : d.sound,
      theme: known(THEMES.map((t) => t.value), p.theme, 'system') as Theme,
      solid: solidPercent(p.solid),
      bindings: { ...p.bindings },
      sessions: {
        ...d.sessions,
        ...p.sessions,
        model: choosableModel(p.sessions?.model) ? p.sessions.model : d.sessions.model,
        permissionMode: known(PERMISSION_MODES.map((m) => m.id), p.sessions?.permissionMode, d.sessions.permissionMode),
      },
      attachmentDisplay: attachmentDisplayOf(p.attachmentDisplay),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** The last new chat's folder, model and permissions, used until Settings changes that default. */
export const REMEMBERED = { cwd: 'aw.newSession.cwd', model: 'aw.newSession.model', permissionMode: 'aw.newSession.mode' } as const;

/** Changing a new chat default forgets the last chat's choice for it, so the next new chat uses the new default. */
export function forgetChangedDefaults(prev: AppSettings['sessions'], next: AppSettings['sessions'], remove = (key: string) => localStorage.removeItem(key)) {
  for (const k of Object.keys(REMEMBERED) as (keyof typeof REMEMBERED)[]) if (prev[k] !== next[k]) remove(REMEMBERED[k]);
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What `change` changed from `seen`, applied onto `stored` at every depth, including keys `change` removed. */
function mergeChange(stored: unknown, seen: unknown, change: unknown): unknown {
  if (!isRecord(stored) || !isRecord(seen) || !isRecord(change)) return change;
  const out = { ...stored };
  for (const k of Object.keys(seen)) if (!(k in change)) delete out[k];
  for (const [k, v] of Object.entries(change)) if (JSON.stringify(v) !== JSON.stringify(seen[k])) out[k] = mergeChange(stored[k], seen[k], v);
  return out;
}

/** A save from a view that saw `seen` changes only what it changed, so it never undoes another tab's or hook's save. */
export function mergeSettings(stored: AppSettings, seen: AppSettings, patch: Partial<AppSettings>): AppSettings {
  const changed = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, mergeChange(stored[k as keyof AppSettings], seen[k as keyof AppSettings], v)]));
  return { ...stored, ...changed };
}

/** Saves merge into what is stored now, and another Canopy tab's saves arrive here, so two tabs never undo each other. */
export function useSettings(): [AppSettings, (patch: Partial<AppSettings>) => void] {
  const [s, setS] = useState<AppSettings>(readSettings);
  useEffect(() => {
    const sync = (e: StorageEvent) => { if (e.key === SETTINGS_KEY) setS(readSettings()); };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  const update = useCallback((patch: Partial<AppSettings>) => {
    setS((seen) => {
      const stored = readSettings();
      const next = mergeSettings(stored, seen, patch);
      forgetChangedDefaults(stored.sessions, next.sessions);
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  return [s, update];
}

const lightMedia = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;
let systemThemeListener: (() => void) | null = null;

export function resolveTheme(theme: Theme | undefined): 'light' | 'dark' {
  if (theme === 'light' || theme === 'dark') return theme;
  return lightMedia?.matches ? 'light' : 'dark';
}

export function applyAppearance(s: AppSettings): void {
  const root = document.documentElement;
  clearCustomTheme(root);
  root.style.zoom = String(SCALE[s.textSize]);
  // One listener while the theme is 'system'; replaced on every apply so it always carries the latest settings.
  if (systemThemeListener) { lightMedia?.removeEventListener('change', systemThemeListener); systemThemeListener = null; }
  if ((s.theme ?? 'system') === 'system' && lightMedia) {
    systemThemeListener = () => applyAppearance(s);
    lightMedia.addEventListener('change', systemThemeListener);
  }
  const theme = resolveTheme(s.theme);
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  const fill = ACCENT_ALIASES[s.accent ?? ''] ?? s.accent;
  const a = ACCENTS.find((x) => x.fill === fill) ?? ACCENTS[0];
  const text = theme === 'light' ? a.textLight : a.text;
  root.style.setProperty('--accent-fill', a.fill);
  root.style.setProperty('--color-accent', a.fill);
  root.style.setProperty('--accent-text', text);
  root.style.setProperty('--color-accent-text', text);
  root.style.setProperty('--focus-ring', text);
  root.classList.toggle('nk-compact', s.density === 'compact');
  root.classList.toggle('nk-reduce-motion', motionOf(s.motion) === 'reduced');
  const solid = solidPercent(s.solid);
  root.style.setProperty('--cg-strength', String((100 - solid) / 100));
  root.classList.toggle('cg-solid', solid === 100);
  root.classList.toggle('nk-title-1', s.titleLines === 1);
  applyCustomTheme(theme);
}

type Section = SettingsSectionId;
const SECTIONS: Record<Section, { label: string; icon: LucideIcon }> = {
  appearance: { label: 'Appearance', icon: Palette },
  notifications: { label: 'Notifications', icon: Bell },
  shortcuts: { label: 'Shortcuts', icon: Keyboard },
  phone: { label: 'Phone access', icon: Smartphone },
  data: { label: 'Data', icon: Database },
  health: { label: 'Health', icon: Activity },
  onboarding: { label: 'Onboarding', icon: Sprout },
  providers: { label: 'Providers', icon: Bot },
  mcp: { label: 'MCP servers', icon: Plug },
  plugins: { label: 'Plugins', icon: Puzzle },
  inbox: { label: 'Inbox', icon: Inbox },
  archive: { label: 'Archive', icon: Archive },
  vault: { label: 'Obsidian vault', icon: BookOpen }, // board lane
  board: { label: 'Board', icon: KanbanSquare },
};
/** Section names older links and events still use. GitHub and Linear sign-in live in the Inbox now. */
const ALIASES: Record<string, Section> = { models: 'providers', connections: 'providers', github: 'inbox' };

function Appearance({ settings, onChange }: { settings: AppSettings; onChange: (p: Partial<AppSettings>) => void }) {
  const accent = ACCENT_ALIASES[settings.accent ?? ''] ?? settings.accent ?? ACCENTS[0].fill;
  const set = (p: Partial<AppSettings>) => { onChange(p); applyAppearance({ ...settings, ...p }); };
  useActiveThemeId();
  const themed = activeTheme();
  const pickAccent = (fill: string) => {
    if (themed) setActiveTheme(null);
    set({ accent: fill });
  };
  return (
    <>
      <Row label="Theme" hint={THEME_HINTS[settings.theme ?? 'system']}><Segmented label="Theme" value={settings.theme ?? 'system'} options={THEMES} onChange={(theme) => set({ theme })} /></Row>
      <Field label="Accent color">
        {themed && <Hint>{themed.name} is active. Picking an accent returns to the default theme.</Hint>}
        <div role="radiogroup" aria-label="Accent color" className="flex gap-2">
          {ACCENTS.map((a) => (
            <button key={a.fill} type="button" role="radio" aria-checked={accent === a.fill} aria-label={a.name} title={a.name} className="st-swatch" style={{ background: a.fill }} onClick={() => pickAccent(a.fill)} />
          ))}
        </div>
      </Field>
      <Row label="Glass or solid" hint="Solid turns off blur and tint."><Slider label="Glass to solid" low="Glass" high="Solid" value={solidPercent(settings.solid)} onChange={(solid) => set({ solid })} /></Row>
      <Row label="Attachments" hint="How files look above the message box before you send."><Segmented label="Attachments" value={settings.attachmentDisplay ?? 'chips'} options={[{ value: 'chips', label: 'Chips' }, { value: 'cards', label: 'Cards' }]} onChange={(attachmentDisplay) => set({ attachmentDisplay })} /></Row>
      <Row label="Text size"><Segmented label="Text size" value={settings.textSize} options={SIZES} onChange={(textSize) => set({ textSize })} /></Row>
      <Row label="Density"><Segmented label="Density" value={settings.density ?? 'comfortable'} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} onChange={(density) => set({ density })} /></Row>
      <Row label="Motion"><Segmented label="Motion" value={motionOf(settings.motion)} options={[{ value: 'full', label: 'Full' }, { value: 'reduced', label: 'Reduced' }]} onChange={(motion) => set({ motion })} /></Row>
      <Row label="Follow workers" hint="The agent tree takes the screen while workers run."><Switch on={!!settings.followWorkers} label="Follow workers" onChange={(followWorkers) => set({ followWorkers })} /></Row>
      <Row label="Composer duck" hint="A duck rides the message box while Canopy works."><Switch on={settings.mascot !== false} label="Composer duck" onChange={(mascot) => set({ mascot })} /></Row>
      <Row label="When a chat is working, a new message" hint="Steer goes into the running turn now; Queue waits for it to finish."><Segmented label="When a chat is working, a new message" value={settings.busySend ?? 'queue'} options={[{ value: 'queue', label: 'Queue' }, { value: 'steer', label: 'Steer' }]} onChange={(busySend) => set({ busySend })} /></Row>
      <ThemeSection />
      <Row label="Chat tile titles"><Segmented label="Chat tile titles" value={String(settings.titleLines ?? 2) as '1' | '2'} options={[{ value: '1', label: '1 line' }, { value: '2', label: '2 lines' }]} onChange={(v) => set({ titleLines: v === '1' ? 1 : 2 })} /></Row>
    </>
  );
}

function FocusOnMount({ run }: { run: () => void }) {
  useEffect(() => { run(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export function Settings({ open, onClose, settings, onChange, state, section: requested, onSection }: { open: boolean; onClose: () => void; settings: AppSettings; onChange: (patch: Partial<AppSettings>) => void; state: State; section: string | null; onSection: (id: Section) => void }) {
  const still = useReducedMotion();
  const key = ALIASES[requested ?? ''] ?? requested;
  const section: Section = key && key in SECTIONS ? (key as Section) : 'appearance';
  const unknownSection = !!requested && !(key && key in SECTIONS);
  // The dialog opens on the selected tab, so only that tab looks selected and focused.
  const focusSelected = useRef<() => void>(() => {});
  focusSelected.current = () => document.getElementById(`st-tab-${section}`)?.focus();
  return (
    <GlassOverlay open={open} onClose={onClose} labelledBy="settings-title" className="st-shell">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={still ? { duration: 0.01 } : leafFade} className="flex w-full">
        <FocusOnMount run={() => focusSelected.current()} />
        <div className="st-rail">
          <h2 id="settings-title" className="px-2 pb-3 text-[length:var(--fs-title)] font-semibold text-text">Settings</h2>
          <SettingsRail section={section} entries={SECTIONS} onSelect={onSection} />
        </div>
        <div className="st-body" role="tabpanel" id="st-panel" aria-labelledby={`st-tab-${section}`}>
          <div className="flex items-center justify-between">
            <h3 className="text-[length:var(--fs-title)] font-semibold text-text">{SECTIONS[section].label}</h3>
            <IconButton icon={X} label="Close settings" onClick={onClose} />
          </div>
          {unknownSection && <p role="status" className="text-[length:var(--fs-body)] text-text-2">There is no Settings section named "{requested}". Showing Appearance.</p>}
          {section === 'appearance' && <Appearance settings={settings} onChange={onChange} />}
          {section === 'providers' && <ProvidersSection settings={settings} onChange={onChange} />}
          {section === 'inbox' && <InboxSettings />}
          {section === 'archive' && <ArchivePage state={state} settings={settings} onChange={onChange} />}
          {section === 'mcp' && <McpSection />}
          {section === 'plugins' && <PluginsSection />}
          {section === 'vault' && <VaultSection />}
          {section === 'board' && <BoardSection onOpenBoard={(p) => { onClose(); openBoard(p); }} />}
          {section === 'phone' && <PhoneSection />}
          {section === 'data' && <DataSection />}
          {section === 'health' && <HealthPage embedded />}
          {section === 'onboarding' && (
            <div className="flex flex-col items-start gap-3">
              <p className="text-[length:var(--fs-body)] text-text-2">Run the tour and starter board again.</p>
              <Button onClick={() => { location.search = '?setup=1'; }}>Run onboarding again</Button>
            </div>
          )}
          {section === 'notifications' && <NotifySettings sound={settings.sound} onSound={(sound) => onChange({ sound })} />}
          {section === 'shortcuts' && <ShortcutsSection settings={settings} onChange={onChange} />}
        </div>
      </motion.div>
    </GlassOverlay>
  );
}
