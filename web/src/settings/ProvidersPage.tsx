import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Pencil, Plus, RotateCw, Terminal, Trash2 } from 'lucide-react';
import type { AppSettings } from '../Settings';
import { Button, GlassOverlay, IconButton, Menu, type MenuEntry } from '../ui';
import { Switch } from './ui';
import { BrandLogo } from '../logos';
import { ConnectorIcon } from '../connectors/ConnectorIcon';
import { removeAccount, renameAccount, signOutConnector, statusText, useConnectors, type Connector, type ConnectorAccount } from '../connectors/api';
import { maskEmail, visibleAccounts } from '../connectors/accounts';
import { SignInPanel, useSignIn } from '../connectors/useSignIn';
import { SignControls, useAddAccount } from '../connectors/ConnectorsPanel';
import { useLimits, type Limits } from '../statusbar/UsageMeter';
import { useEngines } from '../ModelPicker';
import { useProjects } from '../projects/projects';
import { FolderPickButton } from '../FolderBrowser';
import { PERMISSION_MODES, engineOf } from '../models';
import { CLIS, inPicker, scopePrefs, unavailableHint, withScopePrefs, type CliInfo } from './providerModels';
import { MachinesSection } from './Connections';
import { isInstalled } from './providerAvailability';
import { limitsStatus, planLabel } from './accountUsage';
import { ProviderAccountSubtitle } from './ProviderAccountSubtitle';
import { ProviderAccountUsage } from './ProviderAccountUsage';
import { AutomationCallout } from './AutomationAccountState';
import { automationSignedOut } from './connectionsModel';
import { listRemoteAgents, type RemoteAgents } from '../automations/api';

type Props = { settings: AppSettings; onChange: (p: Partial<AppSettings>) => void };
type Providers = NonNullable<AppSettings['providers']>;

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function Group({ id, title, hint, action, children }: { id: string; title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={`pp-${id}`} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h4 id={`pp-${id}`} className="text-[length:var(--fs-body)] font-semibold text-text">{title}</h4>
          {hint && <p className="pv-sub">{hint}</p>}
        </div>
        {action}
      </div>
      <div className="pv-card">{children}</div>
    </section>
  );
}

const Alert = ({ text, mask }: { text: string; mask: boolean }) => (
  <p role="alert" className="pv-sub" style={{ color: 'var(--stale)' }}>{mask ? maskEmail(text) : text}</p>
);

const Name = ({ children }: { children: ReactNode }) => <span className="text-[length:var(--fs-body)] font-semibold text-text">{children}</span>;

type Remote = RemoteAgents['account'] | null;

function AccountRow({ c, a, mask, showRemaining, limits, remote, onChange }: {
  c: Connector; a: ConnectorAccount; mask: boolean; showRemaining: boolean; limits?: Limits | null; remote: Remote; onChange: () => Promise<void>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [removeConfirm, setRemoveConfirm] = useState(false);
  const si = useSignIn(c.id, () => void onChange(), a.default ? undefined : a.id);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr('');
    try { await fn(); await onChange(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const label = a.default && a.name === 'Default' ? 'Default account' : a.name;
  const commit = () => {
    const v = draft?.trim();
    setDraft(null);
    if (v && v !== a.name) void act(() => renameAccount(c.id, a.id, v));
  };
  const plan = limits ? planLabel(limits.plan) : null;
  const problem = err || a.status.error;
  const shown = mask ? maskEmail(label) : label;
  const row = (
    <div className="pv-row pv-wrap cn-acct" data-testid={`account-${a.id}`}>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          {draft === null ? (
            <span className="text-[length:var(--fs-body)] text-text">{shown}</span>
          ) : (
            <input className="st-input cn-acct-input" aria-label={`${c.name} account name`} autoFocus maxLength={60} value={draft}
              onChange={(e) => setDraft(e.target.value)} onBlur={commit}
              onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setDraft(null); }} />
          )}
          {plan && <span className="pv-tag">{plan}</span>}
        </div>
        <ProviderAccountSubtitle mask={mask} ok={limits ? limits.status === 'ok' : a.status.signedIn && !a.status.pending}
          status={limits ? limitsStatus(limits) : statusText(a.status)} email={limits?.account} />
        {problem && <Alert text={problem} mask={mask} />}
        {limits !== null && <div className="mt-2"><ProviderAccountUsage limits={limits} showRemaining={showRemaining} /></div>}
      </div>
      <div className="pv-controls">
        <SignControls c={c} a={a} si={si} busy={busy} onSignOut={() => void act(() => signOutConnector(c.id, a.id))} />
        {a.default && <span className="pv-badge pv-badge-quiet">Default</span>}
        <IconButton icon={Pencil} label={`Rename ${label}`} disabled={busy} onClick={() => setDraft(a.name)} />
        {!a.default && <IconButton icon={Trash2} label={`Remove ${a.name}`} disabled={busy} onClick={() => setRemoveConfirm(true)} />}
      </div>
      <GlassOverlay open={removeConfirm} onClose={() => setRemoveConfirm(false)} label="Remove account" className="cn-dialog">
        <div className="cn-form">
          <h2 className="cn-title">Remove {label}?</h2>
          <p className="cn-meta">Sign-in for this {c.name} account is removed from Canopy.</p>
          <div className="cn-actions">
            <Button onClick={() => setRemoveConfirm(false)}>Cancel</Button>
            <Button variant="primary" disabled={busy} onClick={async () => { await act(() => removeAccount(c.id, a.id)); setRemoveConfirm(false); }}>Remove</Button>
          </div>
        </div>
      </GlassOverlay>
    </div>
  );
  return automationSignedOut(remote, a) ? <>{row}<AutomationCallout label={shown} si={si} /></> : row;
}

function UsageRow(props: { c: Connector; a: ConnectorAccount; mask: boolean; showRemaining: boolean; rev: number; remote: Remote; onChange: () => Promise<void> }) {
  const { limits, load } = useLimits(props.a.id);
  const { rev } = props;
  useEffect(() => { if (rev) void load(true); }, [rev]); // eslint-disable-line react-hooks/exhaustive-deps
  return <AccountRow {...props} limits={limits} />;
}

function AccountCard({ c, mask, showRemaining, rev, remote, onChange }: { c: Connector; mask: boolean; showRemaining: boolean; rev: number; remote: Remote; onChange: () => Promise<void> }) {
  const [err, setErr] = useState('');
  const { addId, addSi, add } = useAddAccount(c, onChange, setErr);
  const rows = visibleAccounts(c.accounts, (a) => automationSignedOut(remote, a)).filter((a) => a.id !== addId);
  const Row = c.id === 'claude' || c.id === 'codex' ? UsageRow : AccountRow;
  return (
    <div className="pv-prov" data-testid={`accounts-${c.id}`}>
      <div className="pv-row pv-wrap">
        <div className="flex min-w-0 items-center gap-3">
          <span className="pv-tile"><ConnectorIcon id={c.id} icon={c.icon} /></span>
          <div className="min-w-0">
            <Name>{c.name}</Name>
            <p className="pv-sub" style={{ marginTop: 0 }}>{plural(rows.length, 'account')}</p>
          </div>
        </div>
        {c.multiAccount && (
          <div className="pv-controls">
            {addId && addSi.phase === 'waiting'
              ? <SignInPanel label="Add account" phase="waiting" error="" prompt={addSi.prompt} onClick={() => undefined} />
              : <Button icon={Plus} disabled={!!addId} onClick={() => void add()}>Add account</Button>}
          </div>
        )}
      </div>
      {err && <div className="pv-row"><Alert text={err} mask={mask} /></div>}
      {rows.map((a) => <Row key={a.id} c={c} a={a} mask={mask} showRemaining={showRemaining} rev={rev} remote={remote} onChange={onChange} />)}
    </div>
  );
}

function AccountsGroup({ mask, showRemaining }: { mask: boolean; showRemaining: boolean }) {
  const { list, reload } = useConnectors();
  const [spin, setSpin] = useState(false);
  const [rev, setRev] = useState(0);
  const [remote, setRemote] = useState<Remote>(null);
  const loadRemote = () => listRemoteAgents().then((r) => { if (r.data) setRemote(r.data.account); });
  useEffect(() => {
    void loadRemote();
    const t = setInterval(() => void loadRemote(), 15_000);
    return () => clearInterval(t);
  }, []);
  const cards = (list ?? []).filter((c) => CLIS.some((x) => x.id === c.id) && c.status.installed);
  const refresh = () => { setSpin(true); setRev((n) => n + 1); void loadRemote(); void reload(true).finally(() => setSpin(false)); };
  return (
    <Group id="accounts" title="Accounts" hint="Who each agent CLI is signed in as, with plan and usage when the provider shares them. Some providers can hold several separate sign-ins."
      action={<IconButton icon={RotateCw} label="Refresh accounts and usage" disabled={spin} onClick={refresh} />}>
      {cards.length === 0
        ? <div className="pv-row"><p className="pv-sub" style={{ marginTop: 0 }}>{list ? 'No installed agent CLIs were found.' : 'Loading accounts…'}</p></div>
        : cards.map((c) => <AccountCard key={c.id} c={c} mask={mask} showRemaining={showRemaining} rev={rev} remote={remote} onChange={() => reload(true)} />)}
    </Group>
  );
}

function UsageGroup({ settings, onChange }: Props) {
  const p = settings.providers ?? {};
  const rows: { label: string; hint: string; on: boolean; key: 'showRemaining' | 'maskEmails' }[] = [
    { label: 'Show remaining usage', hint: 'Meters fill with what is left, not what is used.', on: p.showRemaining ?? true, key: 'showRemaining' },
    { label: 'Mask account emails', hint: 'Emails and sign-in details stay hidden until you click them.', on: p.maskEmails ?? false, key: 'maskEmails' },
  ];
  return (
    <Group id="usage" title="Usage and privacy">
      {rows.map((r) => (
        <div key={r.key} className="pv-row">
          <div className="min-w-0"><Name>{r.label}</Name><p className="pv-sub" style={{ marginTop: 0 }}>{r.hint}</p></div>
          <Switch on={r.on} label={r.label} onChange={(v) => onChange({ providers: { ...p, [r.key]: v } })} />
        </div>
      ))}
    </Group>
  );
}

function CliSignIn({ c, onError }: { c: Connector; onError: (e: string) => void }) {
  const { reload } = useConnectors();
  const a = c.accounts.find((x) => x.default) ?? c.accounts[0];
  const si = useSignIn(c.id, () => void reload(true), a && !a.default ? a.id : undefined);
  if (!a || !c.status.installed) return null;
  return <SignControls c={c} a={a} si={si} busy={false} onSignOut={() => void signOutConnector(c.id, a.id).then(() => reload(true), (e) => onError(errText(e)))} />;
}

function CliRow({ cli, settings, onChange, scope }: Props & { cli: CliInfo; scope: string }) {
  const { engines } = useEngines();
  const { list } = useConnectors();
  const [err, setErr] = useState('');
  const folder = scope || null;
  const providers: Providers = settings.providers ?? {};
  const prefs = scopePrefs(providers, folder);
  const engine = engines.find((e) => e.id === cli.id);
  const models = engine && Object.keys(engine.versions).length > 0 ? engine.models.map((m) => ({ id: m.id, label: m.label })) : cli.models.map((m) => ({ id: m.id, label: m.name }));
  const installed = isInstalled(cli.id, list, engines);
  const runnable = engine?.runnable ?? false;
  const isDefault = engineOf(settings.sessions.model) === cli.id;
  const connector = list?.find((c) => c.id === cli.id);
  const selected = (folder && prefs.model?.[cli.id]) || (isDefault ? settings.sessions.model : providers.model?.[cli.id]) || models[0]?.id || '';
  const pickModel = (id: string) => {
    if (isDefault && !folder) onChange({ sessions: { ...settings.sessions, model: id } });
    else onChange({ providers: withScopePrefs(providers, folder, { model: { ...prefs.model, [cli.id]: id } }) });
  };
  const hiddenGlobally = !!folder && !inPicker(providers, null, cli.id);
  const shown = !(prefs.hidden ?? []).includes(cli.id) && !hiddenGlobally;
  const toggle = (on: boolean) => {
    const rest = (prefs.hidden ?? []).filter((x) => x !== cli.id);
    onChange({ providers: withScopePrefs(providers, folder, { hidden: on ? rest : [...rest, cli.id] }) });
  };
  const canDefault = installed === true && runnable && !!selected && !isDefault;
  const why = installed !== true ? 'Install this CLI first.' : !runnable ? 'Sign in to use it.' : undefined;
  const label = models.find((m) => m.id === selected)?.label ?? 'Model';
  const problem = err || connector?.status.error;
  return (
    <div className="pv-row pv-wrap" data-testid={`provider-${cli.id}`}>
      <div className="flex min-w-0 items-center gap-3">
        <span className="pv-tile">{cli.logo ? <BrandLogo kind={cli.logo} size={15} /> : <Terminal size={15} aria-hidden />}</span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Name>{cli.name}</Name>
            {isDefault && !folder && <span className="pv-badge">Default</span>}
          </div>
          <p className="pv-sub" style={{ marginTop: 0 }}>
            {installed === null ? 'Checking…' : installed ? `${plural(models.length, 'model')} available.` : unavailableHint(cli)}
          </p>
          {problem && <Alert text={problem} mask={settings.providers?.maskEmails ?? false} />}
        </div>
      </div>
      <div className="pv-controls pv-wrap">
        {models.length > 0 && (
          <Menu label={`${cli.name} model for new chats`} width={240} value={selected} trigger={<span>{label}</span>}
            entries={models.map((m) => ({ value: m.id, label: m.label }))} onSelect={pickModel} />
        )}
        {!folder && (
          <Button disabled={!canDefault} title={canDefault ? undefined : why} onClick={() => onChange({ sessions: { ...settings.sessions, model: selected } })}>
            {isDefault ? 'Default' : 'Use by default'}
          </Button>
        )}
        {installed && connector && <CliSignIn c={connector} onError={setErr} />}
        {installed && (
          <label className="flex items-center gap-2 text-[length:var(--fs-meta)] text-text-2">
            <Switch on={shown} label={`Show ${cli.name} in model picker`} busy={hiddenGlobally} onChange={toggle} />
            {hiddenGlobally ? 'Hidden in Global' : 'In picker'}
          </label>
        )}
      </div>
    </div>
  );
}

function CliGroup({ settings, onChange }: Props) {
  const { projects } = useProjects();
  const [scope, setScope] = useState('');
  const withFolder = projects.filter((p) => p.folder && !p.archived)
    .filter((p, i, all) => all.findIndex((q) => q.folder === p.folder) === i);
  const current = withFolder.find((p) => p.folder === scope);
  const entries: MenuEntry[] = [
    { value: '', label: 'Global' },
    ...(withFolder.length ? [{ heading: 'Projects' } as MenuEntry, ...withFolder.map((p) => ({ value: p.folder!, label: p.name, secondary: p.folder }))] : []),
  ];
  const hint = scope
    ? `These defaults apply to ${current?.name ?? 'this project'} only. A provider switched off in the picker is also kept out of new chats here. CLI paths stay global.`
    : 'A CLI is installed when it is found on PATH. Missing CLIs stay listed but are kept out of the model picker, and so are installed ones you switch off. The model next to a provider is what its new chats start with; the button makes that provider the default. CLI paths apply to every project.';
  return (
    <Group id="clis" title="Agent CLIs" hint={hint}
      action={<Menu label="Provider defaults scope" width={280} value={scope} trigger={<span>{current?.name ?? 'Global'}</span>} entries={entries} onSelect={setScope} />}>
      {CLIS.map((cli) => <CliRow key={cli.id} cli={cli} scope={scope} settings={settings} onChange={onChange} />)}
    </Group>
  );
}

function NewChatsGroup({ settings, onChange }: Props) {
  const s = settings.sessions;
  const set = (patch: Partial<AppSettings['sessions']>) => onChange({ sessions: { ...s, ...patch } });
  const modes: MenuEntry[] = PERMISSION_MODES.map((m) => ({ value: m.id, label: m.label, secondary: m.blurb }));
  const { list } = useConnectors();
  const mask = settings.providers?.maskEmails ?? false;
  return (
    <Group id="newchats" title="New chats" hint="Every new chat starts with these.">
      {list?.filter((c) => c.multiAccount).map((c) => {
        const accts = visibleAccounts(c.accounts).filter((a) => a.status.signedIn);
        const cur = accts.find((a) => a.id === s.account?.[c.id]) ?? accts.find((a) => a.default) ?? accts[0];
        return accts.length > 1 && cur && <div key={c.id} className="pv-row pv-row-stack">
          <Name>{c.name} account</Name>
          <Menu label={`${c.name} account for new chats`} width={280} value={cur.id} trigger={<span>{mask ? maskEmail(cur.name) : cur.name}</span>}
            entries={accts.map((a) => ({ value: a.id, label: a.name, secondary: mask ? maskEmail(a.status.detail) : a.status.detail }))}
            onSelect={(v) => set({ account: { ...s.account, [c.id]: v } })} />
        </div>;
      })}
      <div className="pv-row pv-row-stack">
        <Name>Permission mode</Name>
        <Menu label="Default permission mode" width={280} value={s.permissionMode} trigger={<span>{PERMISSION_MODES.find((m) => m.id === s.permissionMode)?.label ?? s.permissionMode}</span>}
          entries={modes} onSelect={(v) => set({ permissionMode: v })} />
      </div>
      <div className="pv-row pv-row-stack">
        <Name>Working folder</Name>
        <div className="flex items-center gap-2">
          <input className="st-input flex-1" aria-label="Default working folder" placeholder="Ask me each time" value={s.cwd} onChange={(e) => set({ cwd: e.target.value })} />
          <FolderPickButton start={s.cwd} onChoose={(p) => set({ cwd: p })} />
        </div>
      </div>
    </Group>
  );
}

export function ProvidersPage({ settings, onChange }: Props) {
  const mask = settings.providers?.maskEmails ?? false;
  const showRemaining = settings.providers?.showRemaining ?? true;
  return (
    <div className="flex flex-col gap-5">
      <p className="pv-sub" style={{ marginTop: 0 }}>Sign in to providers, choose which agent CLIs Canopy can drive, and set what new chats start with.</p>
      <AccountsGroup mask={mask} showRemaining={showRemaining} />
      <UsageGroup settings={settings} onChange={onChange} />
      <CliGroup settings={settings} onChange={onChange} />
      <NewChatsGroup settings={settings} onChange={onChange} />
      <MachinesSection />
    </div>
  );
}
