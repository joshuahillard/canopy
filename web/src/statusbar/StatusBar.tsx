import { SquareTerminal } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Session, State } from '../shared';
import { BrandLogo, logoFor } from '../logos';
import { engineOf } from '../models';
import { modelLabel } from '../Sidebar';
import { chatTotals, ESTIMATED_COST_BASIS, sessionDuration } from '../numbers';
import { shortAge, tokensLabel } from '../canopy/live';
import { workingAgents } from '../FlowPanel';
import { hostLabel } from '../machines';
import { useLiveSessions } from '../useSession';
import { parseRoute } from '../appRoute';
import { Pop, UsageMeter, useLimits } from './UsageMeter';
import { resolveStatusSession, resolveStatusModel } from './resolveSession';
import { TEAM } from '../team';

const PROVIDER = { claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor' } as Record<string, string>;

export function StatusBar({ session, state, account, mask, termOpen, onToggleTerminal }: {
  session: Session | null; state: State; account?: string | null; mask?: boolean; termOpen: boolean; onToggleTerminal: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 30_000);
    return () => clearInterval(timer);
  }, []);
  const { sessions: lives } = useLiveSessions();
  const active = parseRoute().active;
  const resolved = useMemo(
    () => resolveStatusSession(state, lives, session, active),
    [state, lives, session, active],
  );
  const current = resolved ? state.sessions[resolved.key] ?? resolved : null;
  // The meter follows the open chat: its provider, and its account when it is not the default.
  const model = resolveStatusModel(lives, active, current);
  const engine = current ? engineOf(model) : 'claude';
  const { limits, busy, load } = useLimits(!TEAM && (engine === 'claude' || engine === 'codex') ? account ?? engine : null);
  const totals = current ? chatTotals(current, []) : null;
  const last = current ? Date.parse(current.last_seen) : NaN;
  const facts: [string, string][] = current ? [
    ['Machine', hostLabel(current.host)],
    ['Agents working', String(workingAgents(current, now))],
    ['Ran', shortAge(sessionDuration(current, now))],
    ...(Number.isFinite(last) ? [['Last active', `${shortAge(now - last)} ago`] as [string, string]] : []),
    ...(totals?.tokens !== undefined ? [['Tokens', tokensLabel(totals.tokens).replace(' tokens', '')] as [string, string]] : []),
    // Subscription chats are measured against plan limits (the usage meter); dollars are only for API-key accounts.
    ...(limits?.auth === 'API key' && totals?.cost != null ? [['API cost', `$${totals.cost.toFixed(2)}`] as [string, string]] : []),
    ...(limits?.plan || limits?.auth === 'API key' ? [] : [['Cost', 'Unavailable'] as [string, string]]),
  ] : [];
  return <footer data-testid="status-bar" className="aw-statusbar" aria-label="Status bar">
    <Pop testId="model-button" popId="model-popover" label="Chat details"
      trigger={<>{current && <BrandLogo kind={logoFor(model, engineOf(model))} size={13} />}<span>{current ? modelLabel(model) : 'No chat'}</span></>}>
      {current ? <dl className="aw-sb-facts" title={ESTIMATED_COST_BASIS}>
        {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl> : <p className="aw-sb-note">No chat is open.</p>}
    </Pop>
    {!TEAM && <UsageMeter mask={mask} provider={PROVIDER[engine]} limits={limits} now={now} busy={busy} onRefresh={() => void load(true)} />}
    <span className="aw-sb-spacer" />
    {!TEAM && <button type="button" data-testid="terminal-button" className="aw-sb-btn" aria-label="Terminal" aria-pressed={termOpen} onClick={onToggleTerminal}>
      <SquareTerminal size={14} aria-hidden /><span>Terminal</span>
    </button>}
  </footer>;
}
