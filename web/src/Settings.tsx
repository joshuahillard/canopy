import { useCallback, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { X } from 'lucide-react';
import { GlassOverlay, IconButton, Segmented } from './ui';
import { leafFade } from './ui/motion';
import type { Overrides } from './shortcuts';

export type TextSize = 'small' | 'default' | 'large';
export interface AppSettings { textSize: TextSize; sound: boolean; bindings: Overrides; sessions: { model: string; permissionMode: string; cwd: string } }

export const SETTINGS_KEY = 'agentwatch.settings';
export const DEFAULT_SETTINGS: AppSettings = { textSize: 'default', sound: true, bindings: {}, sessions: { model: 'claude-opus-5-5', permissionMode: 'bypassPermissions', cwd: '' } };

const MODELS = [
  { value: 'claude-opus-5-5', label: 'Opus 5.5' },
  { value: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
  { value: 'claude-haiku-5-5', label: 'Haiku 5.5' },
];
const MODES = [
  { value: 'bypassPermissions', label: 'Full access' },
  { value: 'default', label: 'Ask me' },
  { value: 'plan', label: 'Plan' },
];
const SIZES: { value: TextSize; label: string }[] = [
  { value: 'small', label: 'Small' },
  { value: 'default', label: 'Default' },
  { value: 'large', label: 'Large' },
];
const SOUND = [
  { value: 'off', label: 'Off' },
  { value: 'on', label: 'On' },
];
const SCALE: Record<TextSize, number> = { small: 0.9, default: 1, large: 1.125 };

const known = (list: { value: string }[], v: unknown, fallback: string) => (list.some((o) => o.value === v) ? (v as string) : fallback);

export function readSettings(): AppSettings {
  try {
    const p = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
    const d = DEFAULT_SETTINGS;
    return {
      ...d,
      ...p,
      textSize: known(SIZES, p.textSize, d.textSize) as TextSize,
      sound: typeof p.sound === 'boolean' ? p.sound : d.sound,
      bindings: { ...p.bindings },
      sessions: {
        ...d.sessions,
        ...p.sessions,
        model: known(MODELS, p.sessions?.model, d.sessions.model),
        permissionMode: known(MODES, p.sessions?.permissionMode, d.sessions.permissionMode),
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
  document.documentElement.style.zoom = String(SCALE[s.textSize]);
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-[13px] text-text">{label}</span>
      {children}
    </div>
  );
}

export function Settings({ open, onClose, settings, onChange }: { open: boolean; onClose: () => void; settings: AppSettings; onChange: (patch: Partial<AppSettings>) => void }) {
  const still = useReducedMotion();
  const setSessions = (patch: Partial<AppSettings['sessions']>) => onChange({ sessions: { ...settings.sessions, ...patch } });
  return (
    <GlassOverlay open={open} onClose={onClose} labelledBy="settings-title">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={still ? { duration: 0.01 } : leafFade}
        className="flex w-[440px] max-w-full flex-col gap-3 p-6"
      >
        <div className="flex items-center justify-between">
          <h2 id="settings-title" className="text-[15px] font-semibold text-text">Settings</h2>
          <IconButton icon={X} label="Close settings" onClick={onClose} />
        </div>
        <Row label="Default model">
          <Segmented value={settings.sessions.model} options={MODELS} onChange={(model) => setSessions({ model })} />
        </Row>
        <Row label="Default permissions">
          <Segmented value={settings.sessions.permissionMode} options={MODES} onChange={(permissionMode) => setSessions({ permissionMode })} />
        </Row>
        <Row label="Text size">
          <Segmented value={settings.textSize} options={SIZES} onChange={(textSize) => onChange({ textSize })} />
        </Row>
        <Row label="Sound">
          <Segmented value={settings.sound ? 'on' : 'off'} options={SOUND} onChange={(v) => onChange({ sound: v === 'on' })} />
        </Row>
        <p className="text-[12px] text-text-2">New chats start with these.</p>
      </motion.div>
    </GlassOverlay>
  );
}
