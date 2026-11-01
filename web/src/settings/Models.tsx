import { ENGINES, MODELS, PERMISSION_MODES, engineColor } from '../models';
import type { AppSettings } from '../Settings';
import { Field, Hint } from './ui';

type P = { settings: AppSettings; onChange: (p: Partial<AppSettings>) => void };

export function ModelsSection({ settings, onChange }: P) {
  const set = (patch: Partial<AppSettings['sessions']>) => onChange({ sessions: { ...settings.sessions, ...patch } });
  return (
    <>
      <Field label="Default model">
        {ENGINES.map((e) => (
        <div key={e.id} className="mb-3">
        <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-text-3">{e.label}</div>
        <div role="radiogroup" aria-label={`Default model, ${e.label}`} className="st-grid">
          {MODELS.filter((m) => m.engine === e.id).map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={settings.sessions.model === m.id} className="st-card" onClick={() => set({ model: m.id })}>
              <span className="flex items-center gap-2 text-[13px] font-semibold text-text">
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: engineColor(m.engine) }} />{m.label}
              </span>
              <span className="text-[12px] text-text-2">{m.blurb}</span>
            </button>
          ))}
        </div>
        </div>
        ))}
      </Field>
      <Field label="Default permissions">
        <div role="radiogroup" aria-label="Default permissions" className="st-grid">
          {PERMISSION_MODES.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={settings.sessions.permissionMode === m.id} className="st-card" onClick={() => set({ permissionMode: m.id })}>
              <span className="text-[13px] font-semibold text-text">{m.label}</span>
              <span className="text-[12px] text-text-2">{m.blurb}</span>
            </button>
          ))}
        </div>
      </Field>
      <Field label="Default working folder">
        <input className="st-input" aria-label="Default working folder" placeholder="C:/Users/joshb/Documents/Personal" value={settings.sessions.cwd} onChange={(e) => set({ cwd: e.target.value })} />
        <Hint>New chats start with these. Leave the folder empty to choose each time.</Hint>
      </Field>
    </>
  );
}
