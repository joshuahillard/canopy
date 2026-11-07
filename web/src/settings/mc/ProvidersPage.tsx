// Settings > Providers, laid out like MonoCode's page: Accounts, Usage and privacy, Agent CLIs.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Pencil, Plus, RotateCw, Terminal, Trash2 } from 'lucide-react';
import { PERMISSION_MODES, engineOf } from '../../models';
import type { AppSettings } from '../../Settings';
import type { PermissionMode } from '../../api';
import { useEngines } from '../../ModelPicker';
import { BrandLogo } from '../../logos';
import { useLimits } from '../../statusbar/UsageMeter';
import type { Limits } from '../../statusbar/UsageMeter';
import { Button, IconButton, Menu } from '../../ui';
import type { MenuEntry } from '../../ui';
import { Switch } from '../ui';
import { MachinesSection } from '../Connections';
import { FolderPickButton } from '../../FolderBrowser';
import { useProjects } from '../../projects/projects';
import { removeAccount, renameAccount, signOutConnector, statusText, useConnectors } from '../../connectors/api';
import type { Connector, ConnectorAccount } from '../../connectors/api';
import { ConnectorIcon } from '../../connectors/ConnectorIcon';
import { SignControls, useAddAccount } from '../../connectors/ConnectorsPanel';
import { maskEmail, visibleAccounts } from '../../connectors/accounts';
import { SignInPanel, useSignIn } from '../../connectors/useSignIn';
import { ProviderAccountSubtitle } from './ProviderAccountSubtitle';
import { ProviderAccountUsage } from './ProviderAccountUsage';
import { limitsStatus, planLabel } from './accountUsage';
import { isInstalled } from './providerAvailability';
import { CLIS, inPicker, scopePrefs, unavailableHint, withScopePrefs } from './providerModels';
import type { CliInfo } from './providerModels';

type P = { settings: AppSettings; onChange: (p: Partial<AppSettings>) => void };

const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
const modeEntries: MenuEntry[] = PERMISSION_MODES.map((m) => ({ value: m.id, label: m.label, secondary: m.blurb }));
const GLOBAL = '';
// One row recipe for the whole page: Settings st-row rhythm from tokens, account rows indented to the provider name (tile + gap).
const ROW = 'pv-row !px-[var(--space-r-4)] !py-[var(--space-r-3)] !min-h-[var(--control-h-lg)]';
const ACCT_INDENT = '!pl-[calc(var(--space-r-4)+var(--space-r-6)+var(--space-r-3))]';
const shown = (mask: boolean, t: string) => (mask ? maskEmail(t) : t);

function Group({ id, title, description, action, children }: { id: string; title: string; description?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={`pp-${id}`} className="flex flex-col gap-[var(--space-r-2)]">
      <div className="flex items-start justify-between gap-[var(--space-r-4)]">
        <div className="min-w-0">
          <h4 id={`pp-${id}`} className="text-[length:var(--fs-title)] font-semibold text-text">{title}</h4>
          {description && <p className="pv-sub">{description}</p>}
        </div>
        {action}
      </div>
      <div className="cg-glass overflow-hidden rounded-[var(--radius-m)]">{children}</div>
    </section>
  );
}

const Alert = ({ children, mask }: { children: string; mask: boolean }) => <p role="alert" className="pv-sub !text-[color:var(--stale)]">{shown(mask, children)}</p>;

/** One named sign-in under a provider: status, usage when the server has it, rename and remove. */
function AccountRow({ c, a, mask, showRemaining, limits, onChange }: {
  c: Connector; a: ConnectorAccount; mask: boolean; showRemaining: boolean; limits?: Limits | null; onChange: () => Promise<void>;
}) {
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const si = useSignIn(c.id, () => void onChange(), a.default ? undefined : a.id);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr('');
    try { await fn(); await onChange(); } catch (e) { setErr(msg(e)); } finally { setBusy(false); }
  };
  const saveName = () => {
    const v = name?.trim();
    setName(null);
    if (v && v !== a.name) void act(() => renameAccount(c.id, a.id, v));
  };
  const label = a.default && a.name === 'Default' ? 'Default account' : a.name;
  return (
    <div className={`${ROW} ${ACCT_INDENT} pv-wrap cn-acct`} data-testid={`account-${a.id}`}>
      <div className="min-w-0">
        <div className="flex items-center gap-[var(--space-r-2)] text-[length:var(--fs-body)] text-text">
          {name === null ? <span className="truncate">{shown(mask, label)}</span> : (
            <input className="st-input cn-acct-input" aria-label={`Name for ${c.name} account`} autoFocus value={name} maxLength={60}
              onChange={(e) => setName(e.target.value)} onBlur={saveName}
              onKeyDown={(e) => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape') setName(null); }} />
          )}
          {limits?.plan && <span className="pv-tag">{planLabel(limits.plan)}</span>}
        </div>
        <ProviderAccountSubtitle mask={mask} email={limits?.account}
          ok={limits ? limits.status === 'ok' : a.status.signedIn && !a.status.pending}
          status={limits ? limitsStatus(limits) : statusText(a.status)} />
        {(err || a.status.error) && <Alert mask={mask}>{err || a.status.error || ''}</Alert>}
        <div className="mt-[var(--space-r-2)]">{limits !== null && <ProviderAccountUsage limits={limits} showRemaining={showRemaining} />}</div>
      </div>
      <div className="pv-controls">
        <SignControls c={c} a={a} si={si} busy={busy} onSignOut={() => void act(() => signOutConnector(c.id, a.id))} />
        {a.default && <span className="pv-badge pv-badge-quiet">Default</span>}
        <IconButton icon={Pencil} label={`Rename ${label}`} disabled={busy} onClick={() => setName(a.name)} />
        {!a.default && <IconButton icon={Trash2} label={`Remove ${label}`} disabled={busy} onClick={() => void act(() => removeAccount(c.id, a.id))} />}
      </div>
    </div>
  );
}

/** Claude and Codex rows read their own plan, auth and meters from the limits the server polls. */
function UsageRow(p: { c: Connector; a: ConnectorAccount; mask: boolean; showRemaining: boolean; rev: number; onChange: () => Promise<void> }) {
  const { limits, load } = useLimits(p.a.id);
  useEffect(() => { if (p.rev) void load(true); }, [p.rev, load]);
  return <AccountRow c={p.c} a={p.a} mask={p.mask} showRemaining={p.showRemaining} limits={limits} onChange={p.onChange} />;
}

function AccountCard({ c, mask, showRemaining, rev, onChange }: { c: Connector; mask: boolean; showRemaining: boolean; rev: number; onChange: () => Promise<void> }) {
  const [err, setErr] = useState('');
  const { addId, addSi, add } = useAddAccount(c, onChange, setErr);
  const rows = c.status.installed ? visibleAccounts(c.accounts).filter((a) => a.id !== addId) : [];
  return (
    <div className="pv-prov" data-testid={`accounts-${c.id}`}>
      <div className={`${ROW} pv-wrap`}>
        <div className="flex min-w-0 items-center gap-[var(--space-r-3)]">
          <span className="pv-tile"><ConnectorIcon id={c.id} icon={c.icon} /></span>
          <div className="min-w-0">
            <div className="text-[length:var(--fs-body)] font-semibold text-text">{c.name}</div>
            <p className="pv-sub !mt-0">{c.status.installed ? `${rows.length} ${rows.length === 1 ? 'account' : 'accounts'}` : `${c.name} CLI not found`}</p>
          </div>
        </div>
        {c.multiAccount && <div className="pv-controls">
          {addId && addSi.phase === 'waiting'
            ? <SignInPanel label="Add account" phase="waiting" error="" prompt={addSi.prompt} onClick={() => undefined} />
            : <Button icon={Plus} disabled={!c.status.installed || !!addId} onClick={() => void add()}>Add account</Button>}
        </div>}
      </div>
      {err && <div className={ROW}><Alert mask={mask}>{err}</Alert></div>}
      {rows.map((a) => c.id === 'claude' || c.id === 'codex'
        ? <UsageRow key={a.id} c={c} a={a} mask={mask} showRemaining={showRemaining} rev={rev} onChange={onChange} />
        : <AccountRow key={a.id} c={c} a={a} mask={mask} showRemaining={showRemaining} onChange={onChange} />)}
    </div>
  );
}

function AccountsGroup({ mask, showRemaining }: { mask: boolean; showRemaining: boolean }) {
  const { list, reload } = useConnectors();
  const [spin, setSpin] = useState(false);
  const [rev, setRev] = useState(0);
  const refresh = () => { setSpin(true); setRev((r) => r + 1); void reload(true).finally(() => setSpin(false)); };
  const providers = list?.filter((c) => CLIS.some((x) => x.id === c.id)) ?? [];
  return (
    <Group id="accounts" title="Accounts" description="Each agent CLI's sign-in, with plan and usage where the provider reports it. Providers with account profiles can add isolated sign-ins."
      action={<IconButton icon={RotateCw} label="Refresh accounts and usage" disabled={spin} onClick={refresh} />}>
      {providers.length === 0 && <p className={`${ROW} pv-sub`}>{list ? 'No agent CLI connectors found.' : 'Loading'}</p>}
      {providers.map((c) => <AccountCard key={c.id} c={c} mask={mask} showRemaining={showRemaining} rev={rev} onChange={reload} />)}
    </Group>
  );
}

function UsageGroup({ settings, setProviders }: { settings: AppSettings; setProviders: (p: NonNullable<AppSettings['providers']>) => void }) {
  const p = settings.providers ?? {};
  const rows: [string, string, boolean, (on: boolean) => void][] = [
    ['Show remaining usage', 'Fill usage meters with what is left in each limit instead of what has been used.', p.showRemaining ?? true, (showRemaining) => setProviders({ ...p, showRemaining })],
    ['Mask account emails', 'Replace account emails and sign-in details in Settings with a masked form until you click an email, so they stay out of screenshots.', p.maskEmails ?? false, (maskEmails) => setProviders({ ...p, maskEmails })],
  ];
  return (
    <Group id="usage" title="Usage and privacy">
      {rows.map(([label, hint, on, set]) => (
        <div key={label} className={ROW}>
          <div className="min-w-0"><div className="text-[length:var(--fs-body)] font-semibold text-text">{label}</div><p className="pv-sub">{hint}</p></div>
          <Switch on={on} label={label} onChange={set} />
        </div>
      ))}
    </Group>
  );
}

/** Sign in or out of a CLI's default account, on its row. */
function CliSignIn({ c, onChange, onError }: { c: Connector; onChange: () => Promise<void>; onError: (e: string) => void }) {
  const a = c.accounts.find((x) => x.default) ?? c.accounts[0];
  const [busy, setBusy] = useState(false);
  const si = useSignIn(c.id, () => void onChange());
  if (!a || !c.status.installed) return null;
  const out = () => {
    setBusy(true); onError('');
    void signOutConnector(c.id, a.id).then(onChange).catch((e) => onError(msg(e))).finally(() => setBusy(false));
  };
  return <SignControls c={c} a={a} si={si} busy={busy} onSignOut={out} />;
}

function CliRow({ cli, settings, onChange, folder, installed, connector, models, reload, mask }: P & {
  mask: boolean; cli: CliInfo; folder: string | null; installed: boolean | null; connector?: Connector; models: { id: string; label: string }[]; reload: () => Promise<void>;
}) {
  const { engines } = useEngines();
  const runnable = engines.find((e) => e.id === cli.id)?.runnable ?? false;
  const isDefault = engineOf(settings.sessions.model) === cli.id;
  const prefs = scopePrefs(settings.providers, folder);
  const globalModel = isDefault ? settings.sessions.model : settings.providers?.model?.[cli.id];
  const model = (folder ? prefs.model?.[cli.id] : undefined) ?? globalModel ?? models[0]?.id ?? '';
  const setPrefs = (patch: Parameters<typeof withScopePrefs>[2]) => onChange({ providers: withScopePrefs(settings.providers, folder, patch) });
  const pick = (m: string) => (isDefault && !folder ? onChange({ sessions: { ...settings.sessions, model: m } }) : setPrefs({ model: { ...prefs.model, [cli.id]: m } }));
  const shown = inPicker(settings.providers, folder, cli.id);
  const lockedHidden = !!folder && (settings.providers?.hidden ?? []).includes(cli.id);
  const [signErr, setSignErr] = useState('');
  const shownErr = signErr || connector?.status.error;
  return (
    <div className="pv-prov" data-testid={`provider-${cli.id}`}>
      <div className={`${ROW} !items-start`}>
        <div className="flex min-w-0 flex-1 items-start gap-[var(--space-r-3)]">
          <span className="pv-tile !h-[var(--space-r-5)]">{cli.logo ? <BrandLogo kind={cli.logo} size={15} /> : <Terminal size={15} className="text-text-2" aria-hidden />}</span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-[var(--space-r-2)] text-[length:var(--fs-body)] font-semibold text-text">{cli.name}{isDefault && !folder && <span className="pv-badge">Default</span>}</div>
            <p className="pv-sub !mt-0">
              {installed === null ? 'Loading' : installed ? `${models.length} ${models.length === 1 ? 'model' : 'models'} available.` : unavailableHint(cli)}
            </p>
            {shownErr && <Alert mask={mask}>{shownErr}</Alert>}
          </div>
        </div>
        <div className="pv-controls">
          {models.length > 0 && (
            <Menu label={`${cli.name} model for new chats`} value={model} entries={models.map((m) => ({ value: m.id, label: m.label }))} onSelect={pick} width={240}
              trigger={<span>{models.find((m) => m.id === model)?.label ?? model}</span>} />
          )}
          {!folder && <Button disabled={isDefault || !installed || !runnable || !model} title={!installed ? 'Not installed' : !runnable ? 'Sign in to use it' : undefined}
            onClick={() => onChange({ sessions: { ...settings.sessions, model } })}>{isDefault ? 'Default' : 'Use by default'}</Button>}
          {installed && connector && <CliSignIn c={connector} onChange={reload} onError={setSignErr} />}
          {installed && (
            <span className="flex items-center gap-[var(--space-r-2)] text-[length:var(--fs-meta)] text-text-2">
              {lockedHidden ? 'Hidden globally' : 'Show in picker'}
              <Switch on={shown} label={`Show ${cli.name} in model picker`} busy={lockedHidden}
                onChange={(on) => setPrefs({ hidden: on ? (prefs.hidden ?? []).filter((h) => h !== cli.id) : [...(prefs.hidden ?? []), cli.id] })} />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function CliGroup({ settings, onChange, mask }: P & { mask: boolean }) {
  const { engines } = useEngines();
  const { list, reload } = useConnectors();
  const { projects } = useProjects();
  const [scope, setScope] = useState(GLOBAL);
  const folders = [...new Map(projects.filter((p) => p.folder && !p.archived).map((p) => [p.folder as string, p.name])).entries()];
  const project = folders.find(([f]) => f === scope)?.[1];
  const entries: MenuEntry[] = [{ value: GLOBAL, label: 'Global' }, ...(folders.length ? [{ heading: 'Projects' } as MenuEntry] : []), ...folders.map(([f, name]) => ({ value: f, label: name, secondary: f }))];
  return (
    <Group id="agent-clis" title="Agent CLIs"
      description={project
        ? `These defaults apply to ${project} only. A provider with Show in picker off is also kept out of new conversations started in this project. CLI paths remain global for Canopy.`
        : 'A provider is listed as installed once its CLI is found on your PATH. Uninstalled CLIs stay listed but are left out of the model picker, as are installed ones with Show in picker off. The model beside a provider is what its new conversations start with; Use by default picks the provider itself. CLI paths are global for Canopy and apply to every project.'}
      action={<Menu label="Provider defaults scope" value={scope} entries={entries} onSelect={setScope} width={280} trigger={<span>{project ?? 'Global'}</span>} />}>
      {CLIS.map((cli) => {
        const engine = engines.find((e) => e.id === cli.id && Object.keys(e.versions).length > 0);
        const models = engine ? engine.models.map((m) => ({ id: m.id, label: m.label })) : cli.models.map((m) => ({ id: m.id, label: m.name }));
        return <CliRow key={cli.id} mask={mask} cli={cli} settings={settings} onChange={onChange} folder={scope || null} installed={isInstalled(cli.id, list, engines)} connector={list?.find((c) => c.id === cli.id)} models={models} reload={reload} />;
      })}
    </Group>
  );
}

/** Defaults every new chat starts with. */
function NewChatsGroup({ settings, onChange }: P) {
  const setSessions = (p: Partial<AppSettings['sessions']>) => onChange({ sessions: { ...settings.sessions, ...p } });
  return (
    <Group id="new-chats" title="New chats" description="Every new chat starts with these.">
      <div className={`${ROW} pv-row-stack`}>
        <div className="text-[length:var(--fs-body)] font-semibold text-text">Default permissions</div>
        <Menu label="Default permissions" value={settings.sessions.permissionMode} entries={modeEntries} onSelect={(v) => setSessions({ permissionMode: v as PermissionMode })}
          trigger={<span>{PERMISSION_MODES.find((m) => m.id === settings.sessions.permissionMode)?.label ?? 'Default permissions'}</span>} />
      </div>
      <div className={`${ROW} pv-row-stack`}>
        <div className="text-[length:var(--fs-body)] font-semibold text-text">Default working folder</div>
        <div className="flex gap-[var(--space-r-2)]">
          <input className="st-input" aria-label="Default working folder" placeholder="Ask each time" value={settings.sessions.cwd} onChange={(ev) => setSessions({ cwd: ev.target.value })} />
          <FolderPickButton start={settings.sessions.cwd} onChoose={(cwd) => setSessions({ cwd })} className="nk-icon-btn shrink-0" />
        </div>
      </div>
    </Group>
  );
}

export function ProvidersPage({ settings, onChange }: P) {
  const setProviders = (providers: NonNullable<AppSettings['providers']>) => onChange({ providers });
  const mask = settings.providers?.maskEmails ?? false;
  return (
    <>
      <p className="pv-sub !mt-0">Provider accounts, agent CLIs Canopy can drive, and the model new sessions start with.</p>
      <AccountsGroup mask={mask} showRemaining={settings.providers?.showRemaining ?? true} />
      <UsageGroup settings={settings} setProviders={setProviders} />
      <CliGroup settings={settings} onChange={onChange} mask={mask} />
      <NewChatsGroup settings={settings} onChange={onChange} />
      <MachinesSection />
    </>
  );
}
