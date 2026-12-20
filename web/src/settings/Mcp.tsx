import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '../ui';
import { Field, Hint, call } from './ui';

const SAMPLE = '{\n  "command": "npx",\n  "args": ["-y", "package-name"]\n}';

interface Server { name: string; type?: string; command?: string; url?: string; args?: string[] }

export function McpSection() {
  const [list, setList] = useState<Server[] | null>(null);
  const [err, setErr] = useState('');
  const [missing, setMissing] = useState(false);
  const [name, setName] = useState('');
  const [json, setJson] = useState('');
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState('');

  const load = useCallback(async () => {
    const r = await call<Server[]>('api/config/mcp');
    if (r.status === 404) { setMissing(true); setList([]); return; }
    if (!r.ok) { setErr(r.error ?? 'Could not load'); setList([]); return; }
    setMissing(false); setErr(''); setList(Array.isArray(r.data) ? r.data : []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const add = async () => {
    setFormErr('');
    if (!name.trim()) { setFormErr('Enter a server name.'); return; }
    let config: unknown;
    try { config = JSON.parse(json); } catch (e) { setFormErr(`Config is not valid JSON: ${e instanceof Error ? e.message : ''}`); return; }
    if (!config || typeof config !== 'object' || Array.isArray(config)) { setFormErr('Config must be a JSON object.'); return; }
    setBusy(true);
    const r = await call('api/config/mcp', 'POST', { name: name.trim(), config });
    setBusy(false);
    if (!r.ok) { setFormErr(r.error ?? 'Could not add'); return; }
    setName(''); void load();
  };
  const remove = async (n: string) => {
    setBusy(true);
    const r = await call(`api/config/mcp/${encodeURIComponent(n)}`, 'DELETE');
    setBusy(false); setConfirm('');
    if (!r.ok) setErr(r.error ?? 'Could not remove'); else void load();
  };

  return (
    <>
      <Hint>MCP servers give chats extra tools. Changes apply to new chats.</Hint>
      <Field label="Servers">
        {list === null && <Hint>Loading...</Hint>}
        {missing && <Hint>Not available yet.</Hint>}
        {err && <p role="alert" className="text-[12px] text-stale">{err}</p>}
        {list && !missing && !err && list.length === 0 && <Hint>No servers configured.</Hint>}
        {list?.map((s) => (
          <div key={s.name} className="st-row">
            <div className="min-w-0">
              <div className="text-[13px] text-text">{s.name} <span className="text-text-3">{s.type}</span></div>
              <div className="truncate text-[12px] text-text-2">{s.url ?? [s.command, ...(s.args ?? [])].filter(Boolean).join(' ')}</div>
            </div>
            {confirm === s.name ? (
              <span className="flex gap-2"><Button variant="ghost" className="st-danger" disabled={busy} onClick={() => remove(s.name)}>Confirm remove</Button><Button variant="ghost" onClick={() => setConfirm('')}>Cancel</Button></span>
            ) : (
              <Button variant="ghost" className="st-danger" icon={Trash2} aria-label={`Remove ${s.name}`} onClick={() => setConfirm(s.name)}>Remove</Button>
            )}
          </div>
        ))}
      </Field>
      <Field label="Add server">
        <input className="st-input" aria-label="Server name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <textarea className="st-input" aria-label="Server config JSON" rows={6} placeholder={SAMPLE} spellCheck={false} style={{ fontFamily: 'ui-monospace, Consolas, monospace' }} value={json} onChange={(e) => setJson(e.target.value)} />
        {formErr && <p role="alert" className="text-[12px] text-stale">{formErr}</p>}
        <div><Button variant="primary" icon={Plus} disabled={busy} onClick={add}>{busy ? 'Adding...' : 'Add server'}</Button></div>
      </Field>
    </>
  );
}
