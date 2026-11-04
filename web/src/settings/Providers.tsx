// Providers settings, laid out like MonoCode's: one card per group, one row per agent CLI or account.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown, RotateCw } from 'lucide-react';
import { PERMISSION_MODES, engineOf } from '../models';
import type { AppSettings } from '../Settings';
import { useEngines } from '../ModelPicker';
import type { FoundEngine } from '../ModelPicker';
import { BrandLogo, logoFor } from '../logos';
import { useLimits } from '../statusbar/UsageMeter';
import type { Limits } from '../statusbar/UsageMeter';
import { Switch } from './ui';
import { CliConnector, Row } from '../connectors/ConnectorsPanel';
import { useConnectors } from '../connectors/api';
import { WorkItemsPage } from '../connectors/WorkItems';
import { MachinesSection } from './Connections';
import { FolderPickButton } from '../FolderBrowser';
import { Menu } from '../ui';
import type { MenuEntry } from '../ui';
import type { PermissionMode } from '../api';

const modeEntries: MenuEntry[] = PERMISSION_MODES.map((m) => ({ value: m.id, label: m.label, secondary: m.blurb }));

type P = { settings: AppSettings; onChange: (p: Partial<AppSettings>) => void };
type EngineId = FoundEngine['id'];

const ALL: { id: EngineId; label: string }[] = [
  { id: 'claude', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'grok', label: 'Grok Build' },
];

function Group({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0"><h4 className="text-[var(--fs-body)] font-semibold text-text">{title}</h4>{hint && <p className="text-[var(--fs-meta)] text-text-2">{hint}</p>}</div>
        {action}
      </div>
      <div className="pv-card">{children}</div>
    </section>
  );
}

export function ProvidersSection({ settings, onChange, expandGithub }: P & { expandGithub?: boolean }) {
  const { engines, data, refresh } = useEngines();
  const { list, error, reload } = useConnectors();
  const [busy, setBusy] = useState(false);
  const [githubOpen, setGithubOpen] = useState(!!expandGithub);
  useEffect(() => { if (expandGithub) setGithubOpen(true); }, [expandGithub]);
  const hidden = settings.providers?.hidden ?? [];
  const chosen = settings.providers?.model ?? {};
  const defaultEngine = engineOf(settings.sessions.model);
  const setProviders = (p: Partial<NonNullable<AppSettings['providers']>>) => onChange({ providers: { ...settings.providers, ...p } });
  const setSessions = (p: Partial<AppSettings['sessions']>) => onChange({ sessions: { ...settings.sessions, ...p } });
  const onConnectors = () => reload();
  const tools = list?.filter((c) => !ALL.some((x) => x.id === c.id)) ?? [];

  return (
    <>
      <Group
        title="Providers"
        hint="Agent CLIs installed on any of your PCs."
        action={
          <button type="button" className="pv-ghost" disabled={busy} aria-label="Check PCs for agent CLIs" title={data?.updated ? `Checked ${new Date(data.updated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Not checked yet'}
            onClick={() => { setBusy(true); void Promise.all([refresh(), reload(true)]).finally(() => setBusy(false)); }}>
            <RotateCw size={13} className={busy ? 'animate-spin' : ''} aria-hidden />{busy ? 'Checking' : 'Check now'}
          </button>
        }>
        {ALL.map(({ id, label }) => {
          const e = engines.find((x) => x.id === id && Object.keys(x.versions).length);
          const isDefault = defaultEngine === id;
          const model = isDefault ? settings.sessions.model : chosen[id] ?? e?.models.find((m) => m.recommended)?.id ?? e?.models[0]?.id ?? '';
          const pick = (m: string) => (isDefault ? setSessions({ model: m }) : setProviders({ model: { ...chosen, [id]: m } }));
          const runnable = e?.runnable ?? false;
          const badge = isDefault ? <span className="pv-badge">Default</span> : null;
          const lead = (
            <>
              {e && (
                <label className="pv-select">
                  <span className="sr-only">{label} model for new chats</span>
                  <select value={model} onChange={(ev) => pick(ev.target.value)}>
                    {e.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select>
                  <ChevronDown size={13} aria-hidden />
                </label>
              )}
              {!isDefault && (
                <button type="button" className="pv-ghost" disabled={!e || !runnable || !model} title={!e ? 'Not installed' : !runnable ? 'Sign in to use it' : undefined} onClick={() => setSessions({ model })}>Use by default</button>
              )}
              {e && (
                <span className="flex items-center gap-2 text-[length:var(--fs-meta)] text-text-2">
                  Show in picker
                  <Switch on={!hidden.includes(id)} label={`Show ${label} in model picker`} onChange={(on) => setProviders({ hidden: on ? hidden.filter((h) => h !== id) : [...hidden, id] })} />
                </span>
              )}
            </>
          );
          const c = list?.find((x) => x.id === id);
          return c
            ? <CliConnector key={id} c={c} onChange={onConnectors} lead={lead} badge={badge} testId={`provider-${id}`} />
            : (
              <div key={id} className="pv-prov" data-testid={`provider-${id}`}>
                <div className="pv-row pv-wrap">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="pv-tile"><BrandLogo kind={logoFor(null, id)} size={14} /></span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[length:var(--fs-body)] font-semibold text-text">{label}{badge}</div>
                      <p className="pv-sub" style={{ marginTop: 0 }}>{error || list ? 'Not installed' : 'Loading'}</p>
                    </div>
                  </div>
                  <div className="pv-controls">{lead}</div>
                </div>
              </div>
            );
        })}
      </Group>
      {tools.length > 0 && (
        <Group title="Tools" hint="Accounts the app uses for work items and updates.">
          {tools.map((c) => {
            const github = c.id === 'github';
            const lead = github ? (
              <button type="button" className="pv-ghost" aria-expanded={githubOpen} aria-controls="pv-github" onClick={() => setGithubOpen((o) => !o)}>
                <ChevronDown size={13} className={githubOpen ? '' : '-rotate-90'} aria-hidden />Pull requests and issues
              </button>
            ) : undefined;
            return (
              <div key={c.id} className="pv-prov">
                {c.auth === 'cli-login' ? <CliConnector c={c} onChange={onConnectors} lead={lead} /> : <Row c={c} onChange={onConnectors} lead={lead} />}
                {github && githubOpen && <div id="pv-github" className="pv-expand" data-testid="github-section"><WorkItemsPage id="github" embedded /></div>}
              </div>
            );
          })}
        </Group>
      )}
      <Accounts mask={settings.providers?.maskEmails ?? false} />
      <Group title="New chats" hint="Every new chat starts with these.">
        <div className="pv-row pv-row-stack">
          <div className="text-[13px] font-semibold text-text">Default permissions</div>
          <Menu label="Default permissions" value={settings.sessions.permissionMode} entries={modeEntries} onSelect={(v) => setSessions({ permissionMode: v as PermissionMode })}
            trigger={<span>{PERMISSION_MODES.find((m) => m.id === settings.sessions.permissionMode)?.label ?? 'Default permissions'}</span>} />
        </div>
        <div className="pv-row pv-row-stack">
          <div className="text-[13px] font-semibold text-text">Default working folder</div>
          <div className="flex gap-2">
            <input className="st-input" aria-label="Default working folder" placeholder="Ask each time" value={settings.sessions.cwd} onChange={(ev) => setSessions({ cwd: ev.target.value })} />
            <FolderPickButton start={settings.sessions.cwd} onChoose={(cwd) => setSessions({ cwd })} className={'grid size-[var(--control-h-lg)] shrink-0 place-items-center rounded-[var(--radius-s)] border border-[var(--border-strong)] bg-[var(--raised)] text-text-2 hover:text-text'} />
          </div>
                  </div>
      </Group>
      <Group title="Privacy">
        <div className="pv-row">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-text">Mask account emails</div>
            <p className="pv-sub">Blur emails until clicked.</p>
          </div>
          <Switch on={settings.providers?.maskEmails ?? false} label="Mask account emails" onChange={(maskEmails) => setProviders({ maskEmails })} />
        </div>
      </Group>
      <MachinesSection />
    </>
  );
}

const until = (at: string | number) => {
  const m = Math.max(0, Math.round((new Date(at).getTime() - Date.now()) / 60_000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  return d ? `${d}d ${h}h` : `${h}h ${m % 60}m`;
};

function Meter({ name, w }: { name: string; w: NonNullable<Limits['weekly']> }) {
  const left = Math.max(0, 100 - w.usedPercent);
  return (
    <div className="pv-meter" role="meter" aria-label={`${name} limit`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={left} aria-valuetext={`${left}% left, resets in ${until(w.resetsAt)}`}>
      <div className="flex justify-between gap-4"><span>{name} · {until(w.resetsAt)}</span><span>{left}% left</span></div>
      <div className="pv-bar"><span style={{ width: `${left}%` }} /></div>
    </div>
  );
}

const STATUS: Record<Limits['status'], string> = { ok: 'Ready', expired: 'Claude sign-in expired', 'signed-out': 'Signed out', 'rate-limited': 'Usage check rate limited', unavailable: 'Usage unavailable', failed: 'Usage check failed' };

function Accounts({ mask }: { mask: boolean }) {
  const { limits, busy, load } = useLimits();
  const [revealed, setRevealed] = useState(false);
  const email = limits?.account;
  return (
    <Group title="Claude usage" hint="Limits for your Claude Code account."
      action={<button type="button" className="pv-ghost" disabled={busy} aria-label="Refresh account usage" onClick={() => void load(true)}><RotateCw size={13} className={busy ? 'animate-spin' : ''} aria-hidden /></button>}>
      <div className="pv-row">
        <div className="flex items-center gap-3">
          <span className="pv-tile"><BrandLogo kind="claude" size={14} /></span>
          <div><div className="text-[13px] font-semibold text-text">Claude Code</div><p className="pv-sub">{email ? '1 account' : 'No account read yet'}</p></div>
        </div>
      </div>
      {limits && (
        <div className="pv-row pv-account" data-testid="account-claude">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[13px] text-text">
              {email ? <button type="button" className={mask && !revealed ? 'pv-blur' : ''} aria-label={mask && !revealed ? 'Show account email' : undefined} onClick={() => setRevealed((r) => !r)}>{email}</button> : 'Default account'}
              {limits.plan && <span className="pv-tag">{limits.plan[0].toUpperCase() + limits.plan.slice(1)}</span>}
            </div>
            <p className="pv-sub flex items-center gap-1.5"><span className={`pv-dot ${limits.status === 'ok' ? 'is-ok' : ''}`} aria-hidden />{STATUS[limits.status]}</p>
          </div>
          <div className="pv-controls">
            {limits.session && <Meter name="5h" w={limits.session} />}
            {limits.weekly && <Meter name="Weekly" w={limits.weekly} />}
            <span className="pv-badge pv-badge-quiet">Default</span>
          </div>
        </div>
      )}
    </Group>
  );
}
