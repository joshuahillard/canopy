import { SquareTerminal } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Session, State } from '../shared';
import { BrandLogo, logoFor } from '../logos';
import { engineOf } from '../models';
import { modelLabel } from '../Sidebar';
import { chatTotals, ESTIMATED_COST_BASIS, sessionDuration } from '../numbers';
import { shortAge, tokensLabel } from '../canopy/live';
import { workingAgents } from '../FlowPanel';
import { hostLabel } from '../machines';
import { Pop, UsageMeter, useLimits } from './UsageMeter';

export function StatusBar({ session, state, termOpen, onToggleTerminal }: {
  session: Session | null; state: State; termOpen: boolean; onToggleTerminal: () => void;
}) {
  const { limits, busy, load } = useLimits();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 30_000);
    return () => clearInterval(timer);
  }, []);
  const current = session ? state.sessions[session.key] ?? session : null;
  const totals = current ? chatTotals(current, []) : null;
  const last = current ? Date.parse(current.last_seen) : NaN;
  const facts: [string, string][] = current ? [
    ['Machine', hostLabel(current.host)],
    ['Agents working', String(workingAgents(current, now))],
    ['Ran', shortAge(sessionDuration(current, now))],
    ...(Number.isFinite(last) ? [['Last active', `${shortAge(now - last)} ago`] as [string, string]] : []),
    ...(totals?.tokens !== undefined ? [['Tokens', tokensLabel(totals.tokens).replace(' tokens', '')] as [string, string]] : []),
    ...(totals?.cost != null ? [['Estimated cost', `$${totals.cost.toFixed(2)}`] as [string, string]] : []),
  ] : [];
  return <footer data-testid="status-bar" className="aw-statusbar" aria-label="Status bar">
    <Pop testId="model-button" popId="model-popover" label="Chat details"
      trigger={<>{current && <BrandLogo kind={logoFor(current.model, engineOf(current.model))} size={13} />}<span>{current ? modelLabel(current.model ?? null) : 'No chat'}</span></>}>
      {current ? <dl className="aw-sb-facts" title={ESTIMATED_COST_BASIS}>
        {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl> : <p className="aw-sb-note">No chat is open.</p>}
    </Pop>
    <UsageMeter limits={limits} now={now} busy={busy} onRefresh={() => void load(true)} />
    <span className="aw-sb-spacer" />
    <button type="button" data-testid="terminal-button" className="aw-sb-btn" aria-label="Terminal" aria-pressed={termOpen} onClick={onToggleTerminal}>
      <SquareTerminal size={14} aria-hidden /><span>Terminal</span>
    </button>
  </footer>;
}
