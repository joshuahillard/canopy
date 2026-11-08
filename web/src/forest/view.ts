export interface Reply<T> { ok: boolean; data: T | null; error?: string }

/** Turns a call() result into a view or an error. A failed reply's JSON body is never a view. */
export function forestReply<T>(r: Reply<T>): { view: T; error?: undefined } | { error: string; view?: undefined } {
  if (r.ok && r.data) return { view: r.data };
  return { error: r.error ?? 'Could not reach Canopy.' };
}

/** One color per person, from the theme's status and model tokens, picked by their place in the member list. */
const PERSON = ['--working', '--model-codex', '--stream', '--model-opus', '--model-fable', '--model-grok', '--waiting', '--done'];
export const personColor = (members: { id: string }[], id: string) => {
  const i = members.findIndex((m) => m.id === id);
  return i < 0 ? 'var(--text-quiet)' : `var(${PERSON[i % PERSON.length]})`;
};
