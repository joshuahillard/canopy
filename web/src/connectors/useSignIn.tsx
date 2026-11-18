import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader } from 'lucide-react';
import { getConnectors, signInConnector } from './api';
import type { ConnectorStatus } from './api';
import { signInOutcome } from './accounts';

export type SignInPhase = 'idle' | 'waiting' | 'done' | 'error';
type Prompt = ConnectorStatus['prompt'];

const POLL_MS = 2000;
const CAP_MS = 10 * 60 * 1000;

/** Starts a connector's browser sign-in and polls until it finishes. One run per click. */
export function useSignIn(id: string, onDone?: () => void, account?: string) {
  const [phase, setPhase] = useState<SignInPhase>('idle');
  const [error, setError] = useState('');
  const [prompt, setPrompt] = useState<Prompt>(null);
  const running = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const live = useRef(true);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => { live.current = true; return () => { live.current = false; clearTimeout(timer.current); }; }, []);

  const start = useCallback(async (acct: string | undefined = account) => {
    if (running.current) return;
    running.current = true;
    setPhase('waiting'); setError(''); setPrompt(null);
    const finish = (p: SignInPhase, err = '') => {
      running.current = false;
      if (!live.current) return;
      setPhase(p); setError(err);
      if (p === 'done') done.current?.();
    };
    try { await signInConnector(id, acct ? { account: acct } : {}); }
    catch (e) {
      const m = e instanceof Error ? e.message : '';
      if (!/\b409\b|already/i.test(m)) return finish('error', m || 'Could not start sign-in.');
    }
    const deadline = Date.now() + CAP_MS;
    const poll = async () => {
      if (!live.current) { running.current = false; return; }
      try {
        // No refresh: the server drops this account's cached status when its sign-in ends, and the other connectors need no new check.
        const c = (await getConnectors()).find((x) => x.id === id);
        const s = acct ? c?.accounts.find((a) => a.id === acct)?.status : c?.status;
        if (s && !s.pending) { const r = signInOutcome(s); return finish(r.ok ? 'done' : 'error', r.error); }
        if (live.current) setPrompt(s?.prompt ?? null);
      } catch { /* keep polling until the cap */ }
      if (!live.current) { running.current = false; return; }
      if (Date.now() >= deadline) return finish('error', 'Sign-in timed out. Try again.');
      timer.current = setTimeout(() => void poll(), POLL_MS);
    };
    timer.current = setTimeout(() => void poll(), POLL_MS);
  }, [id, account]);

  const reset = useCallback(() => { setPhase('idle'); setError(''); }, []);

  return { phase, error, prompt, start, reset };
}

interface PanelProps {
  label: string;
  phase: SignInPhase;
  error: string;
  prompt: Prompt;
  onClick: () => void;
  className?: string;
  disabled?: boolean;
  title?: string;
}

export function SignInPanel({ label, phase, error, prompt, onClick, className = 'nk-btn nk-btn-primary up-sm', disabled, title }: PanelProps) {
  return (
    <div className="si-panel">
      {(phase === 'idle' || phase === 'error') && <button type="button" className={className} disabled={disabled} title={title} onClick={onClick}>{label}</button>}
      {phase === 'waiting' && (
        <div className="si-wait" role="status">
          <span className="si-line"><Loader size={12} className="up-spin" aria-hidden />Waiting for browser…</span>
          {prompt?.code && (
            <span className="si-line">
              Enter code <span className="si-code">{prompt.code}</span> in the browser
              <a href={prompt.url} target="_blank" rel="noreferrer">Open GitHub</a>
            </span>
          )}
          {prompt && !prompt.code && <span className="si-line"><a href={prompt.url} target="_blank" rel="noreferrer">Open the sign-in page</a></span>}
        </div>
      )}
      {phase === 'done' && <span className="si-line" role="status">Signed in</span>}
      {error && <p role="alert" className="si-err">{error}</p>}
    </div>
  );
}
