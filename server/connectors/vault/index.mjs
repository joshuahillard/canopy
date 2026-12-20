// Cloud task findings from the work vault's needs-josh.json, shown as Inbox items. Read only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fail as bad } from "../../http.mjs";
import { foremanAccounts } from "../../foremanAccounts.mjs";

const expand = (p) => (p === "~" || p.startsWith("~/") ? path.join(os.homedir(), p.slice(1)) : p);
const rootOf = (ctx) => expand(typeof ctx.config?.root === "string" && ctx.config.root.trim() ? ctx.config.root.trim() : "~/Work/Vault");
const cloudDir = (ctx) => path.join(rootOf(ctx), "20 Outputs", "Cloud");
const text = (v) => (typeof v === "string" ? v : "");

function readItems(ctx) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(cloudDir(ctx), "needs-josh.json"), "utf8"));
    return (Array.isArray(raw?.items) ? raw.items : []).filter((i) => i && text(i.id) && text(i.title));
  } catch { return []; }
}

const links = (i) => (Array.isArray(i.links) ? i.links.filter((l) => l && text(l.url)) : []);

// Customer folders sit in Docs/Customers beside the vault's Work folder.
const customerFolder = (ctx, slug) => {
  if (!slug) return null;
  const dir = path.join(rootOf(ctx), "..", "Docs", "Customers");
  return foremanAccounts(dir).accounts?.find((a) => a.key === slug)?.folder ?? null;
};

export function vaultConnector({ now = () => Date.now() } = {}) {
  let last = now();
  return {
    id: "vault", name: "Work vault", icon: "vault", group: "Tools", auth: "token",
    fields: [],
    adminFields: [{ key: "root", label: "Vault folder", type: "text" }],
    inbox: { action: "inbox", label: "Cloud findings" }, details: "details",
    events: { item_added: { label: "New cloud finding", action: "newItems" } },

    async status(ctx) {
      if (fs.existsSync(cloudDir(ctx))) return { installed: true, signedIn: true, detail: "Reading cloud task findings from the vault" };
      return { installed: true, signedIn: true, configured: false, detail: "Set the vault folder in Settings" };
    },
    // validate() requires both; a local file needs no sign-in.
    async signIn() {},
    async signOut() {},

    actions: {
      inbox: {
        kind: "read", label: "Cloud findings",
        async run(ctx) {
          return { items: readItems(ctx).map((i) => ({
            provider: "vault", kind: "vault", id: i.id, number: 0, title: i.title, url: links(i)[0]?.url ?? "", state: "open", updatedAt: text(i.run_at),
            labels: [i.kind, i.customer, i.task].filter((n) => text(n)).map((name) => ({ name, color: "" })),
            assignees: [], draft: false, repo: text(i.task), author: "cloud task",
            cwd: customerFolder(ctx, i.customer), prompt: text(i.prompt), agent: text(i.agent),
          })) };
        },
      },
      details: {
        kind: "read", label: "Finding details",
        async run(ctx, { id } = {}) {
          const i = readItems(ctx).find((x) => x.id === id);
          if (!i) throw bad(404, "That finding is no longer in needs-josh.json.");
          const parts = [text(i.context)];
          if (links(i).length) parts.push(`Links\n\n${links(i).map((l) => `- [${text(l.label) || l.url}](${l.url})`).join("\n")}`);
          if (text(i.report)) parts.push(`Source: ${i.report}`);
          return { body: parts.filter(Boolean).join("\n\n"), author: "cloud task", authorAvatarUrl: "", comments: [], url: links(i)[0]?.url ?? "" };
        },
      },
      newItems: {
        kind: "read", label: "New cloud findings",
        async run(ctx) {
          const prev = last;
          last = now();
          const fresh = readItems(ctx).filter((i) => Date.parse(i.run_at) > prev);
          return { items: fresh.map((i) => ({ key: i.id, title: i.title, url: links(i)[0]?.url ?? "", actor: "cloud task", createdAt: i.run_at })) };
        },
      },
    },
  };
}

export default vaultConnector();
