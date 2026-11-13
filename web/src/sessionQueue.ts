// Queued messages are kept in this browser per chat, so leaving the chat or reloading does not lose them.
import type { AttachmentMeta } from './api';

export type QueuedMessage = { text: string; attachments: string[]; attachmentMeta?: AttachmentMeta[] };

export const QUEUES_KEY = 'canopy.queues';

export const normQueued = (entry: unknown): QueuedMessage | null => {
  if (typeof entry === 'string') return { text: entry, attachments: [] };
  if (entry && typeof entry === 'object') {
    const o = entry as { text?: unknown; attachments?: unknown; attachmentMeta?: unknown };
    if (typeof o.text !== 'string') return null;
    const attachments = Array.isArray(o.attachments) ? o.attachments.filter((a): a is string => typeof a === 'string') : [];
    const attachmentMeta = Array.isArray(o.attachmentMeta) ? o.attachmentMeta.filter((a): a is AttachmentMeta => !!a && typeof a === 'object' && typeof (a as AttachmentMeta).id === 'string') : undefined;
    return { text: o.text, attachments, ...(attachmentMeta?.length ? { attachmentMeta } : {}) };
  }
  return null;
};

export const readQueues = (): Record<string, QueuedMessage[]> => {
  try {
    const all = JSON.parse(localStorage.getItem(QUEUES_KEY) ?? '{}');
    if (!all || typeof all !== 'object' || Array.isArray(all)) return {};
    const out: Record<string, QueuedMessage[]> = {};
    for (const [id, queue] of Object.entries(all)) {
      if (!Array.isArray(queue)) continue;
      const items = queue.map(normQueued).filter((x): x is QueuedMessage => !!x);
      if (items.length) out[id] = items;
    }
    return out;
  } catch { return {}; }
};

export function saveQueue(id: string, queue: QueuedMessage[]) {
  const all = readQueues();
  if (queue.length) all[id] = queue; else delete all[id];
  try { localStorage.setItem(QUEUES_KEY, JSON.stringify(all)); } catch { /* storage full or blocked: the queue stays in memory */ }
}
/** A deleted chat's queued messages can never be sent. */
export const dropQueue = (id: string) => saveQueue(id, []);
// The server refused the message itself (bad request, no such chat, conflict); sending it again cannot work.
// Timeouts and rate limits are worth another try.
export const refused = (e: unknown) => {
  const status = (e as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429;
};
export const normalizeQueue = (queue: QueuedMessage[]): QueuedMessage[] => queue.map((item) => {
  const out: QueuedMessage = { text: item.text, attachments: item.attachments ?? [] };
  if (item.attachmentMeta?.length) out.attachmentMeta = item.attachmentMeta;
  return out;
});

export function writeQueue(st: { queue: QueuedMessage[] }, id: string, queue: QueuedMessage[]) {
  st.queue = normalizeQueue(queue);
  saveQueue(id, st.queue);
}

/** Test helper: a queued line with no attachments. */
export const q = (text: string, attachments: string[] = []): QueuedMessage => ({ text, attachments });
