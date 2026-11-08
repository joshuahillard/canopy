// Queued messages are kept in this browser per chat, so leaving the chat or reloading does not lose them.
export const QUEUES_KEY = 'canopy.queues';
export const readQueues = (): Record<string, string[]> => {
  try { return JSON.parse(localStorage.getItem(QUEUES_KEY) ?? '{}') ?? {}; } catch { return {}; }
};
export function saveQueue(id: string, queue: string[]) {
  const all = readQueues();
  if (queue.length) all[id] = queue; else delete all[id];
  localStorage.setItem(QUEUES_KEY, JSON.stringify(all));
}
/** A deleted chat's queued messages can never be sent. */
export const dropQueue = (id: string) => saveQueue(id, []);
// The server refused the message itself (bad request, no such chat, conflict); sending it again cannot work.
// Timeouts and rate limits are worth another try.
export const refused = (e: unknown) => {
  const status = (e as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429;
};
export function writeQueue(st: { queue: string[] }, id: string, queue: string[]) {
  st.queue = queue;
  saveQueue(id, queue);
}
