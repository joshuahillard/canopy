import { useState } from 'react';
import { Button } from '../ui';
import { CanopyMark } from '../CanopyMark';
import { putSetup, type Choice } from '../setup/api';
import { MachineStep } from '../setup/Setup';
import { Welcome } from './Welcome';
import { Location } from './Location';
import { Build } from './Build';

const TITLES = ['Welcome to Canopy', 'You and this machine', 'Where do you keep your files?', 'Setting up your folder', 'You are ready'];

/** First run: Welcome, Machine, Location, Build, Done. Skip and Open Canopy both mark setup done. */
export function Onboarding({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [made, setMade] = useState<string[]>([]);
  const [err, setErr] = useState('');

  const finish = async () => {
    setErr('');
    try { await putSetup({ setupDone: true }); onDone(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not save.'); }
  };
  const next = () => setStep((n) => n + 1);

  return (
    <main id="main" tabIndex={-1} className="su-page relative isolate outline-none">
      <div className="dg-field-pin !absolute !-z-10 inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
      <div className="su-card glass">
        <header className="su-head">
          <div className="ob-top">
            <CanopyMark size={28} sprout />
            {step < 4 && step !== 1 && <Button variant="ghost" onClick={() => void finish()}>Skip setup</Button>}
          </div>
          <div className="ob-progress">
            <ol className="ob-dots">
              {TITLES.map((t, i) => <li key={t} className={i === step ? 'is-now' : i < step ? 'is-past' : ''} aria-current={i === step ? 'step' : undefined}><span className="sr-only">{t}</span></li>)}
            </ol>
            <span className="ob-step-text">Step {step + 1} of {TITLES.length}</span>
          </div>
          <h1>{TITLES[step]}</h1>
        </header>
        {step === 0 && <Welcome onNext={next} />}
        {step === 1 && <MachineStep onNext={next} onSkip={() => void finish()} />}
        {step === 2 && <Location onBack={() => setStep(1)} onNext={(c) => { setChoice(c); setStep(3); }} />}
        {step === 3 && choice && <Build choice={choice} onBack={() => setStep(2)} onDone={(m) => { setMade(m); setStep(4); }} />}
        {step === 4 && (
          <>
            {made.length > 0
              ? <div className="flex flex-col gap-2"><p className="text-[length:var(--fs-body)] text-text-2">Made for you:</p><ul className="ob-made">{made.map((m) => <li key={m}>{m}</li>)}</ul></div>
              : <p className="text-[length:var(--fs-body)] text-text-2">Your folder is linked.</p>}
            <div className="su-actions"><Button variant="primary" onClick={() => void finish()}>Open Canopy</Button></div>
          </>
        )}
        {err && <p role="alert" className="text-[length:var(--fs-body)] text-stale">{err}</p>}
      </div>
    </main>
  );
}
