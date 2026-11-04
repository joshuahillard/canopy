import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../ui';
import { Vine, VineLeaf, seedOf, useVineLayout } from '../canopy/Vine';
import { LeafDrift } from '../LeafDrift';
import { LeafBreeze } from '../LeafBreeze';
import { DuckArt, DUCK_YELLOW } from '../mascot/Duck';
import { useReducedMotionLive } from '../ui/motion';
import { useSession } from '../useSession';
import { saveVault } from '../vault/store';
import { postScaffold, type Choice, type ScaffoldResult } from '../setup/api';
import { outcomeFrom, stepsFrom } from './steps';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Could not reach the Canopy server.');

export function Build({ choice, onDone, onBack }: { choice: Choice; onDone: (made: string[]) => void; onBack: () => void }) {
  const reduced = useReducedMotionLive();
  const [run, setRun] = useState(0);
  const [fallback, setFallback] = useState(false);
  const [scaffold, setScaffold] = useState<ScaffoldResult | null>(null);
  const [error, setError] = useState('');
  const [linking, setLinking] = useState(false);
  const finished = useRef(false);

  // One scaffold request per attempt; the guard keeps StrictMode's second effect from starting another.
  const started = useRef(-1);
  useEffect(() => {
    if (started.current === run) return;
    started.current = run;
    finished.current = false;
    setScaffold(null); setError('');
    postScaffold(choice, fallback).then(setScaffold, (e) => setError(message(e)));
  }, [run, choice, fallback]);

  const session = useSession(scaffold?.sessionId ?? null);
  const steps = useMemo(() => stepsFrom(session.items), [session.items]);
  const outcome = scaffold?.sessionId ? outcomeFrom(session.items, session.ended) : scaffold ? 'done' : error ? 'failed' : 'running';

  const link = useCallback(async (s: ScaffoldResult, made: string[]) => {
    setLinking(true);
    try {
      await saveVault({ path: s.vault.path, boardsFolder: s.vault.boardsFolder, notesFolder: s.vault.notesFolder, defaultBoard: s.vault.defaultBoard });
      onDone(made);
    } catch (e) { setError(message(e)); setLinking(false); finished.current = false; }
  }, [onDone]);

  useEffect(() => {
    if (outcome !== 'done' || !scaffold || finished.current) return;
    finished.current = true;
    void link(scaffold, scaffold.wrote?.length ? scaffold.wrote : steps.filter((s) => s.text.startsWith('Created')).map((s) => s.text.replace('Created ', '')));
  }, [outcome, scaffold, steps, link]);

  const container = useRef<HTMLUListElement>(null);
  const layout = useVineLayout(container, '[data-step]', [steps.length]);
  const seed = useMemo(() => seedOf(steps[0]?.key ?? 'onboarding'), [steps]);
  const busy = outcome === 'running' || linking;
  const failed = outcome === 'failed' || (!!error && !busy);
  const retry = (fb: boolean) => { setFallback(fb); setRun((n) => n + 1); };

  return (
    <>
      <div className="ob-stage" aria-hidden="true">
        {busy ? <LeafDrift busy /> : !reduced && !failed && <LeafBreeze count={5} />}
        <DuckArt color={DUCK_YELLOW} waddle={busy && !reduced} className="ob-duck" />
      </div>
      <div role="status" aria-live="polite" className="text-[length:var(--fs-body)] text-text-2">
        {failed ? 'That did not finish.' : busy ? 'Setting up your folder...' : 'Folder ready.'}
      </div>
      <ul ref={container} className="ob-steps" aria-label="Steps">
        {layout && <Vine layout={layout} seed={seed} busy={busy} />}
        {steps.map((s, i) => (
          <li key={s.key} data-step className="ob-step">
            <span aria-hidden="true" className="absolute left-0 top-[13px] h-0 w-0"><VineLeaf index={i} running={!s.done} failed={s.failed} /></span>
            <span className="min-w-0 break-words">{s.text}{s.failed ? ' (failed)' : ''}</span>
          </li>
        ))}
      </ul>
      {failed && (
        <div className="flex flex-col gap-3" role="alert">
          <p className="text-[length:var(--fs-body)] text-text">{error || session.error || 'The agent stopped before it finished.'}</p>
          <div className="su-actions">
            <Button variant="ghost" onClick={onBack}>Back</Button>
            <span className="flex gap-2">
              <Button onClick={() => retry(true)}>Create it without the agent</Button>
              <Button variant="primary" onClick={() => retry(false)}>Try again</Button>
            </span>
          </div>
        </div>
      )}
    </>
  );
}
