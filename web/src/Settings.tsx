import { useCallback, useEffect, useState } from 'react';
import { Button, PageHeader, Panel, Segmented } from './ui';
import { BROWSER_TAB_NOTE, DEFAULT_BINDINGS, eventToKeys, formatKeys, resolveBindings, type ActionId, type Binding, type Overrides } from './shortcuts';
import { isAppWindow } from './useShortcuts';

export type TextSize = 'small' | 'default' | 'large';
export interface AppSettings { textSize: TextSize; zoom: number; bindings: Overrides; sessions: { model: string; permissionMode: string; cwd: string } }

export const SETTINGS_KEY = 'agentwatch.settings';
export const DEFAULT_SETTINGS: AppSettings = { textSize: 'default', zoom: 1, bindings: {}, sessions: { model: 'default', permissionMode: 'default', cwd: '' } };

export function readSettings(): AppSettings {
  try {
    const p = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
    return { ...DEFAULT_SETTINGS, ...p, sessions: { ...DEFAULT_SETTINGS.sessions, ...p.sessions }, bindings: { ...p.bindings } };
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

const SCALE: Record<TextSize, number> = { small: 0.9, default: 1, large: 1.125 };

export function applyAppearance(s: AppSettings): void {
  const zoom = Math.min(2, Math.max(0.5, s.zoom));
  document.documentElement.style.zoom = String(SCALE[s.textSize] * zoom);
}

const GROUPS: Binding['group'][] = ['App', 'Session', 'Tab', 'Pane', 'View'];
const MODELS = ['default', 'opus', 'sonnet', 'haiku'];
const MODES = ['default', 'acceptEdits', 'plan', 'bypassPermissions'];

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <span className="text-[13px] text-text">{label}</span>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}

const fieldClass = 'rounded-[var(--radius-s)] border border-border bg-surface px-2 py-1 text-[13px] text-text';

export function Settings({ settings, onChange }: { settings: AppSettings; onChange: (patch: Partial<AppSettings>) => void }) {
  const [capturing, setCapturing] = useState<ActionId | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const app = isAppWindow();
  const keys = resolveBindings(settings.bindings);
  const setSessions = (patch: Partial<AppSettings['sessions']>) => onChange({ sessions: { ...settings.sessions, ...patch } });

  useEffect(() => {
    if (!capturing) return;
    document.body.dataset.awCapturing = '1';
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') { setCapturing(null); return; }
      const next = e.key === 'Backspace' || e.key === 'Delete' ? '' : eventToKeys(e);
      if (next === null) return;
      const other = next ? DEFAULT_BINDINGS.find((b) => b.id !== capturing && keys[b.id] === next) : undefined;
      setConflict(other ? `${formatKeys(next)} is also used by ${other.label}.` : null);
      onChange({ bindings: { ...settings.bindings, [capturing]: next } });
      setCapturing(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      delete document.body.dataset.awCapturing;
    };
  }, [capturing, keys, settings.bindings, onChange]);

  const resetOne = (id: ActionId) => {
    const { [id]: _, ...rest } = settings.bindings;
    onChange({ bindings: rest });
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[700px] flex-col gap-6" style={{ padding: 24 }}>
        <PageHeader title="Settings" />

        <Panel title="Appearance">
          <Row label="Theme"><span className="text-[13px] text-text-2">Library Nook dark</span></Row>
          <Row label="Text size">
            <Segmented<TextSize> value={settings.textSize} onChange={(textSize) => onChange({ textSize })} options={[{ value: 'small', label: 'Small' }, { value: 'default', label: 'Default' }, { value: 'large', label: 'Large' }]} />
          </Row>
          <Row label="Zoom">
            <span className="text-[13px] text-text-2">{Math.round(settings.zoom * 100)}%</span>
            <Button disabled={settings.zoom === 1} onClick={() => onChange({ zoom: 1 })}>Reset</Button>
          </Row>
        </Panel>

        <Panel title="Shortcuts" actions={<Button onClick={() => { setConflict(null); onChange({ bindings: {} }); }}>Reset all shortcuts</Button>}>
          <p className="mb-2 text-[13px] text-text-2">{app ? 'Shortcuts all reach the app in this window.' : BROWSER_TAB_NOTE}</p>
          {conflict && <p className="mb-2 text-[13px] text-accent-text">{conflict}</p>}
          {GROUPS.map((g) => (
            <div key={g} className="mb-3">
              <h3 className="mb-1 text-[12px] font-semibold uppercase text-text-3">{g}</h3>
              {DEFAULT_BINDINGS.filter((b) => b.group === g).map((b) => (
                <Row key={b.id} label={b.label}>
                  {capturing === b.id ? (
                    <span className="text-[13px] text-text-2">Press keys, Esc to cancel</span>
                  ) : (
                    <>
                      {b.browserEats && !app && <span className="text-[11px] text-text-3">Browser</span>}
                      <kbd className="nk-kbd">{formatKeys(keys[b.id])}</kbd>
                    </>
                  )}
                  <Button onClick={() => { setConflict(null); setCapturing(b.id); }}>Rebind</Button>
                  {b.id in settings.bindings && <Button variant="ghost" onClick={() => resetOne(b.id)}>Reset</Button>}
                </Row>
              ))}
            </div>
          ))}
        </Panel>

        <Panel title="Sessions">
          <Row label="Default model">
            <select className={fieldClass} value={settings.sessions.model} onChange={(e) => setSessions({ model: e.target.value })}>
              {MODELS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Row>
          <Row label="Default permission mode">
            <select className={fieldClass} value={settings.sessions.permissionMode} onChange={(e) => setSessions({ permissionMode: e.target.value })}>
              {MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Row>
          <Row label="Default working folder">
            <input className={`${fieldClass} w-[320px]`} value={settings.sessions.cwd} placeholder="C:/Users/you/project" onChange={(e) => setSessions({ cwd: e.target.value })} />
          </Row>
          <p className="mt-1 text-[13px] text-text-3">New sessions start with these values.</p>
        </Panel>
      </div>
    </div>
  );
}
