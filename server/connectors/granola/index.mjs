// Granola through each person's own personal API key, kept in the OS keychain. Each device keeps its own key.
import { fail as bad } from "../../http.mjs";

const API = "https://public-api.granola.ai/v1";
const DAY = 86_400_000;
const validId = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,127}$/.test(v.trim());

export function granolaConnector({ fetch = globalThis.fetch, now = () => Date.now() } = {}) {
  async function get(key, path) {
    // fetch errors can quote the header value, so they never pass through.
    const r = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) })
      .catch(() => Promise.reject(bad(502, "Could not reach Granola.")));
    if (r.status === 401) throw bad(401, "Granola did not accept this API key.");
    if (r.status === 403) throw bad(403, "Granola does not allow this key to read that.");
    if (r.status === 429) throw bad(429, "Granola rate limited this request, try again in a minute.");
    if (r.status === 404) throw bad(404, "Granola did not return that note.");
    if (!r.ok) throw bad(502, `Granola answered ${r.status}`);
    return r.json().catch(() => Promise.reject(bad(502, "Granola sent a reply Canopy could not read.")));
  }
  const keyOf = async (ctx) => (await ctx.secrets.get("key")) || null;
  const needKey = async (ctx) => (await keyOf(ctx)) ?? Promise.reject(bad(401, "Connect Granola in Settings > Connections."));
  const since = (ms) => new Date(now() - ms).toISOString();
  const list = async (key, param, ms) => (await get(key, `/notes?${param}=${encodeURIComponent(since(ms))}&page_size=30`)).notes ?? [];

  return {
    id: "granola", name: "Granola", icon: "granola", group: "Tools", auth: "token", perDevice: true,
    fields: [{ key: "key", label: "Personal API key", type: "secret" }],
    env: { GRANOLA_API_KEY: "key" },
    inbox: { action: "inbox", label: "Notes" }, details: "details",
    events: { note_created: { label: "New note", action: "newItems" } },

    async status(ctx) {
      const key = await keyOf(ctx);
      if (!key) return { installed: true, signedIn: false, configured: false, detail: "Paste a personal API key from Granola > Settings > API" };
      try { await get(key, "/notes?page_size=1"); return { installed: true, signedIn: true, detail: "Signed in with a personal API key" }; }
      catch (err) { return { installed: true, signedIn: false, detail: err.message, ...(err.status !== 401 && { failed: true }) }; }
    },
    async signIn(ctx, { key } = {}) {
      key = typeof key === "string" ? key.trim() : "";
      if (!/^grn_[A-Za-z0-9_-]+$/.test(key)) throw bad(400, "That is not a Granola personal API key. It starts with grn_.");
      await get(key, "/notes?page_size=1");
      await ctx.secrets.set("key", key);
    },
    async signOut(ctx) {
      if (!(await ctx.secrets.remove("key")) && (await keyOf(ctx))) throw bad(500, "Could not remove the Granola key from the OS keychain.");
    },

    actions: {
      inbox: {
        kind: "read", label: "Recent notes",
        async run(ctx) {
          const notes = await list(await needKey(ctx), "updated_after", 7 * DAY);
          return { items: notes.map((n) => ({
            provider: "granola", kind: "granola", id: n.id, number: 0, title: n.title || "Untitled note", url: "", state: "open", updatedAt: n.updated_at ?? "",
            labels: [], assignees: [], draft: false, repo: "Granola", author: n.owner?.name ?? "",
          })) };
        },
      },
      details: {
        kind: "read", label: "Note details",
        async run(ctx, { id } = {}) {
          if (!validId(id)) throw bad(400, "id is required");
          const key = await needKey(ctx), n = encodeURIComponent(id.trim());
          let note, off = false;
          try { note = await get(key, `/notes/${n}?include=transcript`); }
          catch (err) {
            if (err.status !== 403) throw err;
            off = true; note = await get(key, `/notes/${n}`);
          }
          const parts = [note.summary_markdown ?? ""];
          if (note.web_url) parts.push(`[Open in Granola](${note.web_url})`);
          if (note.transcript?.length) parts.push("## Transcript", note.transcript.map((t) => `${typeof t.speaker === "string" ? t.speaker : t.speaker?.diarization_label ?? t.speaker?.source ?? "Speaker"}: ${t.text}`).join("\n"));
          if (off) parts.push("Transcripts are turned off by the workspace admin.");
          return { body: parts.filter(Boolean).join("\n\n"), author: note.owner?.name ?? "", authorAvatarUrl: "", comments: [] };
        },
      },
      newItems: {
        kind: "read", label: "New notes",
        async run(ctx) {
          const notes = await list(await needKey(ctx), "created_after", DAY);
          return { items: notes.map((n) => ({ key: n.id, title: n.title || "Untitled note", url: n.web_url ?? "", ...(n.owner?.name && { actor: n.owner.name }), createdAt: n.created_at ?? "" })) };
        },
      },
    },
  };
}

export default granolaConnector();
