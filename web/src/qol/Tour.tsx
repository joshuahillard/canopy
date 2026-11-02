import { useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatKeys } from '../shortcuts';

const KEY = 'canopy.tour';
export const TOUR_EVENT = 'canopy:tour';

/** target lists selectors in order of preference; the first one on screen gets the ring. */
interface Step { title: string; body: string; target: string[] }
const STEPS: Step[] = [
  { title: 'Your chats', target: ['.aw-list:not(.aw-list-drawer)', '.aw-tabbar-list-btn'], body: 'Every Claude Code, Codex and Cursor chat on your machines lands here, newest first. Use the ⋯ menu on a chat to star, pin, tag or rename it.' },
  { title: 'Search everything', target: ['.aw-nav button[title="Search"]'], body: `${formatKeys('Mod+K')} searches chat titles and the words inside every message. Pick a result to jump straight to that message.` },
  { title: 'Watch the agents', target: ['#main'], body: 'Home shows what is running now and what waits on you. Open a chat to see its Canopy tree of dispatched agents. Press ? any time for shortcuts.' },
];

/** Start the tour again, for example from the shortcut sheet. */
export const startTour = () => window.dispatchEvent(new Event(TOUR_EVENT));

/**
 * A three-step first-run tour. It never blocks the page: a card in the corner and a ring around the
 * part it describes. It shows once per browser and stays out of automated test browsers.
 */
export function Tour() {
  const [step, setStep] = useState<number | null>(() => (navigator.webdriver || localStorage.getItem(KEY) ? null : 0));
  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    const start = () => setStep(0);
    window.addEventListener(TOUR_EVENT, start);
    return () => window.removeEventListener(TOUR_EVENT, start);
  }, []);
  useLayoutEffect(() => {
    if (step === null) return;
    const find = () => STEPS[step].target.map((t) => document.querySelector<HTMLElement>(t)).find((el) => { const b = el?.getBoundingClientRect(); return b && b.width > 0 && b.height > 0; });
    const measure = () => {
      const r = find()?.getBoundingClientRect();
      setRect((p) => (r && p && p.left === r.left && p.top === r.top && p.width === r.width && p.height === r.height ? p : r ?? null));
    };
    measure();
    // Layout and animations keep moving the target after mount: follow size changes and transitions.
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);
    const el = find();
    if (el) ro.observe(el);
    window.addEventListener('resize', measure);
    document.addEventListener('transitionend', measure, true);
    document.addEventListener('animationend', measure, true);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
      document.removeEventListener('transitionend', measure, true);
      document.removeEventListener('animationend', measure, true);
    };
  }, [step]);
  useEffect(() => {
    if (step === null) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') finish(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step]);
  if (step === null) return null;
  const finish = () => { localStorage.setItem(KEY, 'done'); setStep(null); };
  const s = STEPS[step];
  const last = step === STEPS.length - 1;
  return createPortal(<>
    {rect && <div aria-hidden className="aw-tour-ring" style={{ top: rect.top + 4, left: rect.left + 4, width: rect.width - 8, height: rect.height - 8 }} />}
    <section role="region" aria-label="Canopy tour" className="aw-tour">
      <div className="flex items-center gap-2 text-[12px] tabular-nums text-text-3">
        {STEPS.map((_, i) => <span key={i} aria-hidden className={`h-1 w-5 rounded-full ${i <= step ? 'bg-[var(--accent-fill)]' : 'bg-[var(--hover)]'}`} />)}
        <span className="ml-1">Step {step + 1} of {STEPS.length}</span>
      </div>
      <h2 className="mt-2.5 text-[15px] font-semibold text-text">{s.title}</h2>
      <p className="mt-1 text-[13px] leading-[1.55] text-text-2">{s.body}</p>
      <div className="mt-3.5 flex items-center gap-2">
        <button type="button" className="nk-btn nk-btn-ghost" onClick={finish}>Skip tour</button>
        <span className="ml-auto" />
        {step > 0 && <button type="button" className="nk-btn nk-btn-default" onClick={() => setStep(step - 1)}>Back</button>}
        <button type="button" autoFocus className="nk-btn nk-btn-primary" onClick={() => (last ? finish() : setStep(step + 1))}>{last ? 'Done' : 'Next'}</button>
      </div>
    </section>
  </>, document.body);
}
