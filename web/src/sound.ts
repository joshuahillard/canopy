import { useEffect, useRef } from 'react';
import type { State } from './shared';
import { inQuietHours } from './qol/notify';

export type Kind = 'done' | 'waiting';

const NOTES: Record<Kind, number[]> = { done: [660], waiting: [523, 659] };
const NOTE_LEN = 0.5;
const ATTACK = 0.03;
const PEAK = 0.12;
const NOTE_GAP = 0.2;
const DEBOUNCE_MS = 400;

let ctx: AudioContext | null = null;
let armed = false;

// Browsers block audio until the user interacts; stay silent until then.
if (typeof window !== 'undefined') {
  const unlock = () => {
    armed = true;
    ctx ??= new AudioContext();
    void ctx.resume();
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
  };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
}

/** force plays even in quiet hours, for the preview button in Settings. */
export function playTone(kind: Kind, force = false) {
  if (!armed || !ctx || (!force && inQuietHours())) return;
  const c = ctx;
  NOTES[kind].forEach((freq, i) => {
    const start = c.currentTime + i * NOTE_GAP;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(PEAK, start + ATTACK);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + NOTE_LEN);
    osc.connect(gain).connect(c.destination);
    osc.start(start);
    osc.stop(start + NOTE_LEN + 0.02);
  });
}

function snapshot(state: State) {
  const out = new Map<string, string>();
  for (const s of Object.values(state.sessions)) {
    out.set(s.key, String(s.status));
    for (const a of Object.values(s.subagents ?? {})) out.set(`${s.key}/${a.agent_id}`, `sub:${a.status}`);
  }
  return out;
}

// "done" when a subagent finishes, "waiting" when a session turns waiting or idle.
// A burst inside DEBOUNCE_MS plays one tone; waiting wins over done.
// Pass enabled=false while scrubbing so replay stays silent.
export function useAgentSounds(state: State, enabled = true) {
  const prev = useRef<Map<string, string> | null>(null);
  const pending = useRef<Kind | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const next = snapshot(state);
    const before = prev.current;
    prev.current = next;
    if (!before || !enabled) return;
    for (const [id, status] of next) {
      const was = before.get(id);
      if (was === undefined || was === status) continue;
      const kind: Kind | null =
        status === 'sub:done' ? 'done' : status === 'waiting' || status === 'idle' ? 'waiting' : null;
      if (kind) pending.current = pending.current === 'waiting' ? 'waiting' : kind;
    }
    if (pending.current && !timer.current) {
      timer.current = setTimeout(() => {
        const k = pending.current;
        pending.current = null;
        timer.current = undefined;
        if (k) playTone(k);
      }, DEBOUNCE_MS);
    }
  }, [state, enabled]);

  useEffect(() => () => clearTimeout(timer.current), []);
}
