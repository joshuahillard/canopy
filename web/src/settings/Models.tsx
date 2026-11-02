import { ENGINES, MODELS, PERMISSION_MODES, engineColor } from '../models';
import type { AppSettings } from '../Settings';
import { Field, Hint } from './ui';
import { useState } from 'react';
import { useEngines } from '../ModelPicker';
import { Button } from '../ui';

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
      <FoundOnPcs />
    </>
  );
}

function FoundOnPcs() {
  const { engines, data, refresh } = useEngines();
  const [busy, setBusy] = useState(false);
  const hosts = Object.keys(data?.hosts ?? {});
  return (
    <Field label="Found on your PCs">
      <div className="flex items-center justify-between pb-2 text-[12px] text-text-3">
        <span>{data?.updated ? `Checked ${new Date(data.updated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Canopy checks every 30 minutes.` : 'Not checked yet.'}</span>
        <Button disabled={busy} onClick={() => { setBusy(true); void refresh().finally(() => setBusy(false)); }}>
          {busy ? 'Checking...' : 'Check now'}
        </Button>
      </div>
      {hosts.filter((h) => !data!.hosts[h].ok).map((h) => <Hint key={h}>{h} could not be reached: {data!.hosts[h].error}</Hint>)}
      <table className="w-full text-left text-[13px]">
        <thead className="text-[11px] uppercase tracking-wide text-text-3">
          <tr><th className="py-1 font-medium">Engine</th>{hosts.map((h) => <th key={h} className="py-1 font-medium">{h}</th>)}<th className="py-1 font-medium">Models</th></tr>
        </thead>
        <tbody>
          {engines.map((e) => (
            <tr key={e.id} className="text-text-2">
              <td className="py-1.5 text-text"><span className="mr-2 inline-block size-2 rounded-full" style={{ background: e.color }} />{e.label}{!e.runnable && <span className="ml-2 text-[11px] text-text-3">list only</span>}</td>
              {hosts.map((h) => <td key={h} className="py-1.5">{e.versions[h] ? e.versions[h].replace(/\s*\(.*$/, '') : <span className="text-text-3">Not installed</span>}</td>)}
              <td className="py-1.5 tabular-nums">{e.models.length}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Field>
  );
}
