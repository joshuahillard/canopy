import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
// @ts-expect-error the .mjs contract has no web declaration; its types live in shared/theme.d.ts
import { slugOf as slugImpl } from '../../../shared/theme.mjs';
import type { Theme, ThemeMode } from '../../../shared/theme';
import { Button } from '../ui';
import { Field, Hint, Row, call } from '../settings/ui';
import { activeTheme, useActiveThemeId, keepBoth, previewVars, setActiveTheme } from './applyTheme';
import { applyAppearance, readSettings } from '../Settings';

const slugOf = slugImpl as (name: string) => string;
type Saved = { id: string; theme: Theme; source?: string; bundled?: boolean; preview?: boolean; pack?: boolean };
type Gen = { theme?: Theme; error?: string; errors?: string[] };

const currentMode = (): ThemeMode => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

export function ThemeSection() {
  const [saved, setSaved] = useState<Saved[]>([]);
  const [loaded, setLoaded] = useState(false);
  useActiveThemeId();
  const active = activeTheme();
  const [prompt, setPrompt] = useState('');
  const [tweak, setTweak] = useState('');
  const [url, setUrl] = useState('');
  const [draft, setDraft] = useState<Theme | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [clash, setClash] = useState(false);
  const [saveClash, setSaveClash] = useState(false);
  const [fileText, setFileText] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const r = await call<{ themes: Saved[] }>('/api/themes');
    if (r.ok && r.data) { setSaved(r.data.themes); setLoaded(true); }
    else setErr(r.error ?? 'Could not load themes');
  }, []);
  useEffect(() => { void load(); }, [load]);

  const apply = (t: { id: string; theme: Theme; pack?: boolean } | null) => {
    setActiveTheme(t);
    applyAppearance(readSettings());
    setMsg(t ? `Applied ${t.theme.name}` : 'Back to the default theme');
  };
  // A reinstalled or replaced theme that is the active one reloads at once: setting it again bumps the pack's rev.
  const refreshActive = (t: { id: string; theme: Theme; pack?: boolean }) => {
    if (active?.id !== t.id) return;
    setActiveTheme(t);
    applyAppearance(readSettings());
  };
  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what); setErr(''); setMsg('');
    try { await fn(); } finally { setBusy(''); }
  };
  const generate = (text: string, base?: Theme) => run(base ? 'tweak' : 'make', async () => {
    const r = await call<Gen>('/api/themes/generate', 'POST', base ? { prompt: text, base } : { prompt: text });
    if (r.ok && r.data?.theme) { setDraft(r.data.theme); setTweak(''); setMsg(`Draft ready: ${r.data.theme.name}`); }
    else setErr([r.error ?? r.data?.error ?? 'Could not make the theme', ...(r.data?.errors ?? [])].join(' '));
  });
  const save = (choice?: 'replace' | 'keep') => draft && run('save', async () => {
    setSaveClash(false);
    const id = slugOf(draft.name);
    const taken = saved.map((s) => s.id);
    if (!choice && taken.includes(id)) { setSaveClash(true); setErr('A theme with that name is already saved.'); return; }
    const t = choice === 'keep' ? keepBoth(draft, id, taken) : { id, theme: draft };
    const r = await call('/api/themes/' + encodeURIComponent(t.id), 'PUT', { theme: t.theme, ...(choice === 'replace' && { replace: true }) });
    if (!r.ok) { setErr(r.error ?? 'Could not save'); return; }
    refreshActive({ id: t.id, theme: t.theme });
    setMsg(`Saved ${t.theme.name}`); await load();
  });
  const remove = (s: Saved) => run('del', async () => {
    const r = await call('/api/themes/' + encodeURIComponent(s.id), 'DELETE');
    if (!r.ok) { setErr(r.error ?? 'Could not delete'); return; }
    if (active?.id === s.id) apply(null);
    setMsg(`Deleted ${s.theme.name}`); await load();
  });
  const install = (choice?: 'replace' | 'keep') => run('install', async () => {
    setClash(false); setFileText('');
    const r = await call<{ id: string; theme: Theme; pack?: boolean }>('/api/themes/install', 'POST', { url: url.trim(), ...(choice && { [choice]: true }) });
    if (r.status === 409) { setClash(true); setErr('A theme with that name is already installed.'); return; }
    if (!r.ok || !r.data) { setErr(r.error ?? 'Could not install'); return; }
    refreshActive(r.data);
    setUrl(''); setMsg(`Installed ${r.data.theme.name}`); await load();
  });

  const addFile = (text: string, choice?: 'replace' | 'keep') => run('file', async () => {
    setClash(false);
    const r = await call<{ id: string; theme: Theme; pack?: boolean; missing?: string[] }>('/api/themes/file', 'POST', { text, ...(choice && { [choice]: true }) });
    if (r.status === 409) { setFileText(text); setClash(true); setErr('A theme with that name is already installed.'); return; }
    if (!r.ok || !r.data) { setFileText(''); setErr(r.error ?? 'Could not add the theme file'); return; }
    setFileText('');
    refreshActive(r.data);
    const missing = r.data.missing ?? [];
    setMsg(`Added ${r.data.theme.name}${missing.length ? `. Could not download: ${missing.join(', ')}` : ''}`); await load();
  });
  const pickFile = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = '';
    if (file) await addFile(await file.text());
  };

  const mode = currentMode();
  const working = busy === 'make' || busy === 'tweak';
  const makeWhy = busy ? 'Wait for the current step to finish.' : !prompt.trim() ? 'Describe the look first.' : '';
  const installWhy = busy ? 'Wait for the current step to finish.' : !url.trim() ? 'Enter a theme URL first.' : '';
  return (
    <>
      <Field label="Custom theme">
        <div className="th-grid">
          <button type="button" className="cg-glass-sm th-card" aria-pressed={!active} onClick={() => apply(null)}>
            <span className="th-thumb th-swatches" aria-hidden>{['--bg', '--surface', '--accent-fill', '--text'].map((v) => <i key={v} style={{ background: `var(${v})` }} />)}</span><span>Default</span>
          </button>
          {loaded && active && !saved.some((s) => s.id === active.id) && (
            <button type="button" className="cg-glass-sm th-card" aria-pressed><span className="th-thumb th-swatches" aria-hidden>{['--bg', '--surface', '--accent-fill', '--text'].map((v) => <i key={v} style={{ background: `var(${v})` }} />)}</span><span>{active.name} (not saved)</span></button>
          )}
          {saved.map((s) => (
            <button key={s.id} type="button" className="cg-glass-sm th-card" aria-pressed={active?.id === s.id} onClick={() => apply(s)}>
              {s.preview
                ? <img className="th-thumb" src={`/api/themes/${encodeURIComponent(s.id)}/preview.png`} alt="" />
                : <span className="th-thumb th-swatches">{['bg', 'surface', 'accent-fill', 'text'].map((k) => <i key={k} style={{ background: s.theme.dark[k as keyof typeof s.theme.dark] }} />)}</span>}
              <span>{s.theme.name}</span>
            </button>
          ))}
        </div>
        {saved.filter((s) => !s.bundled).map((s) => (
          <Row key={s.id} label={s.theme.name} hint={s.source ? `From ${s.source}` : s.theme.description}>
            <Button variant="ghost" disabled={!!busy} aria-label={`Delete theme ${s.theme.name}`} onClick={() => void remove(s)}>Delete</Button>
          </Row>
        ))}
        <p role="status" aria-live="polite" className="text-[length:var(--fs-meta)] text-text-2">{working ? 'Working. This can take up to a minute.' : msg}</p>
        {err && <p role="alert" className="text-[12px]" style={{ color: 'var(--color-waiting)' }}>{err}</p>}
      </Field>
      <Field label="Make a theme">
        <label className="flex flex-col gap-1 text-[length:var(--fs-meta)] text-text">Describe the look
          <textarea className="st-input" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Warm paper with a forest green accent" />
        </label>
        <div className="th-action"><Button variant="primary" disabled={!!makeWhy} title={makeWhy || undefined} onClick={() => void generate(prompt.trim())}>{busy === 'make' ? 'Making...' : 'Make'}</Button>{makeWhy && <Hint>{makeWhy}</Hint>}</div>
        {draft && (
          <>
            <div className="th-preview" style={previewVars(draft, mode) as CSSProperties} role="img" aria-label={`Preview of ${draft.name} in ${mode} mode`}>
              <div className="th-surface">
                <strong>{draft.name}</strong>
                <span className="th-t2">Second level text</span>
                <span className="th-t3">Third level text</span>
                <span className="th-btn">Accent button</span>
                <span className="th-dots"><i style={{ background: 'var(--working)' }} /><i style={{ background: 'var(--waiting)' }} /><i style={{ background: 'var(--done)' }} /></span>
              </div>
            </div>
            <Hint>Preview shows the {mode} palette.</Hint>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" disabled={!!busy} onClick={() => apply({ id: slugOf(draft.name), theme: draft })}>Apply</Button>
              <Button disabled={!!busy} onClick={() => void save()}>Save</Button>
            </div>
            {saveClash && <div className="flex gap-2"><Button disabled={!!busy} onClick={() => void save('replace')}>Replace</Button><Button disabled={!!busy} onClick={() => void save('keep')}>Keep both</Button></div>}
            <label className="flex flex-col gap-1 text-[12px] text-text-2">Tweak
              <textarea className="st-input" rows={2} value={tweak} onChange={(e) => setTweak(e.target.value)} placeholder="Make the background darker" />
            </label>
            <div><Button disabled={!!busy || !tweak.trim()} onClick={() => void generate(tweak.trim(), draft)}>{busy === 'tweak' ? 'Working...' : 'Tweak'}</Button></div>
          </>
        )}
      </Field>
      <Field label="Install from GitHub">
        <label className="flex flex-col gap-1 text-[12px] text-text">Theme URL
          <input className="st-input" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/owner/repo" />
          <span className="text-text-3">Or a link to a .canopy-theme.json file.</span>
        </label>
        <div className="th-action"><Button disabled={!!installWhy} title={installWhy || undefined} onClick={() => void install()}>{busy === 'install' ? 'Installing...' : 'Install'}</Button>{installWhy && <Hint>{installWhy}</Hint>}</div>
        <div>
          <input ref={fileInput} type="file" accept=".json,application/json" hidden aria-label="Theme file" onChange={(e) => void pickFile(e.target.files?.[0])} />
          <Button disabled={!!busy} onClick={() => fileInput.current?.click()}>{busy === 'file' ? 'Adding...' : 'Add theme file'}</Button>
        </div>
        {clash && <div className="flex gap-2"><Button disabled={!!busy} onClick={() => void (fileText ? addFile(fileText, 'replace') : install('replace'))}>Replace</Button><Button disabled={!!busy} onClick={() => void (fileText ? addFile(fileText, 'keep') : install('keep'))}>Keep both</Button></div>}
      </Field>
    </>
  );
}
