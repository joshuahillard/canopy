// History cutoff: chats that started before canopy.json historySince are hidden from every chat list.
// A deleted chat's key is hidden the same way, so its logged events never bring it back.
// A chat starts at its first saved event. Transcript replays carry the original time in ts_source.
const chatKey = (e) => `${e.host}:${e.session_id}`;
const startOf = (e) => {
  const a = Date.parse(e.ts);
  const b = Date.parse(e.ts_source);
  return Number.isFinite(b) && (!Number.isFinite(a) || b < a) ? b : a;
};

export function createHistory({ since, deleted = [] }) {
  const starts = new Map();
  const gone = new Set(deleted);
  const cutoff = () => {
    const ms = Date.parse(since() ?? "");
    return Number.isFinite(ms) ? ms : null;
  };
  const api = {
    cutoff,
    /** True when events need filtering at all: a cutoff is set or a chat was deleted. */
    filters: () => cutoff() !== null || gone.size > 0,
    forget(key) { gone.add(key); },
    isDeleted: (key) => gone.has(key),
    deleted: () => [...gone],
    note(e) {
      if (!e || e.session_id === undefined) return;
      const ms = startOf(e);
      if (!Number.isFinite(ms)) return;
      const key = chatKey(e);
      if (!(starts.get(key) <= ms)) starts.set(key, ms);
    },
    /** True when the chat key (host:session_id) may be listed. A chat with no saved events is new, so it is shown. */
    visibleKey(key) {
      if (gone.has(key)) return false;
      const cut = cutoff();
      const at = starts.get(key);
      return cut === null || at === undefined || at >= cut;
    },
    visibleEvent: (e) => api.visibleKey(chatKey(e)) || e?.session_id === undefined,
    /** A Canopy-started chat is listed when it was created at or after the cutoff. */
    visibleCreated(created) {
      const cut = cutoff();
      const ms = Date.parse(created);
      return cut === null || !Number.isFinite(ms) || ms >= cut;
    },
  };
  return api;
}
