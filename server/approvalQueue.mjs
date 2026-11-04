import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { crossSite } from "./httpGuard.mjs";

const MAX_BODY = 64 * 1024;
const MAX_DECIDED = 200;
const FIELD = { source: 80, kind: 40, title: 200, target: 300 };
const ID = /^[0-9a-f-]{36}$/;

const json = (res, code, obj) => {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(obj));
};

const readBody = (req, res) => new Promise((resolve) => {
  if (Number(req.headers["content-length"]) > MAX_BODY) { json(res, 413, { error: "The request body is too large." }); req.resume(); return resolve(null); }
  const chunks = [];
  let size = 0, over = false;
  req.on("data", (c) => {
    if (over) return;
    size += c.length;
    if (size > MAX_BODY) { over = true; json(res, 413, { error: "The request body is too large." }); return resolve(null); }
    chunks.push(c);
  });
  req.on("end", () => { if (!over) resolve(Buffer.concat(chunks)); });
  req.on("error", () => resolve(null));
});

const fail = (status, message) => Object.assign(new Error(message), { status });

/** A JSON-file queue of drafts that wait for Josh's Approve, Edit or Drop. `file` is its path; `onChange(pending)` fires after every change. */
export function createApprovalQueue({ file, onChange = () => {} }) {
  let items = [];
  try { const v = JSON.parse(fs.readFileSync(file, "utf8")); if (Array.isArray(v)) items = v; } catch { /* first run */ }
  let chain = Promise.resolve();

  const pending = () => items.filter((i) => i.status === "pending");
  const persist = () => {
    const decided = items.filter((i) => i.status !== "pending");
    if (decided.length > MAX_DECIDED) {
      const drop = new Set(decided.slice(0, decided.length - MAX_DECIDED).map((i) => i.id));
      items = items.filter((i) => !drop.has(i.id));
    }
    const text = JSON.stringify(items);
    chain = chain.then(async () => {
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      await fs.promises.writeFile(tmp, text);
      await fs.promises.rename(tmp, file);
    }).catch(() => {});
    onChange(pending());
  };

  const text = (v, name, max, required) => {
    if (v == null || v === "") { if (required) throw fail(400, `${name} is required.`); return ""; }
    if (typeof v !== "string" || v.length > max) throw fail(400, `${name} must be a string of at most ${max} characters.`);
    return v;
  };

  function add(b) {
    const body = text(b.body, "body", MAX_BODY, true);
    const item = {
      id: randomUUID(), status: "pending", created: new Date().toISOString(),
      source: text(b.source, "source", FIELD.source) || "agent", kind: text(b.kind, "kind", FIELD.kind) || "note",
      title: text(b.title, "title", FIELD.title, true), body, target: text(b.target, "target", FIELD.target),
      decision: null, finalBody: null, decided: null,
    };
    items.push(item);
    persist();
    return item;
  }

  function decide(id, b) {
    const item = items.find((i) => i.id === id);
    if (!item) throw fail(404, "No such item.");
    if (item.status !== "pending") throw fail(409, "That item was already decided.");
    if (!["approve", "edit", "drop"].includes(b.decision)) throw fail(400, "decision must be approve, edit or drop.");
    const finalBody = b.decision === "drop" ? null : b.decision === "edit" ? text(b.body, "body", MAX_BODY, true) : item.body;
    item.decision = b.decision;
    item.status = b.decision === "drop" ? "dropped" : b.decision === "edit" ? "edited" : "approved";
    item.finalBody = finalBody;
    item.decided = new Date().toISOString();
    persist();
    return item;
  }

  const result = (i) => ({ id: i.id, status: i.status, decision: i.decision, body: i.finalBody });

  async function route(req, res, url) {
    const m = /^\/api\/approval-queue(?:\/([^/]+))?$/.exec(url.pathname);
    if (!m) return false;
    try {
      const id = m[1] ?? null;
      if (id && !ID.test(id)) throw fail(400, "That id is not allowed.");
      if (req.method === "GET" && !id) { json(res, 200, { items: pending() }); return true; }
      if (req.method === "GET") {
        const i = items.find((x) => x.id === id);
        if (!i) throw fail(404, "No such item.");
        json(res, 200, result(i));
        return true;
      }
      if (req.method !== "POST") { res.writeHead(405); res.end(); return true; }
      if (crossSite(req)) { res.writeHead(403); res.end(); return true; }
      const raw = await readBody(req, res);
      if (!raw) return true;
      let b;
      try { b = JSON.parse(raw.toString("utf8")); } catch { b = null; }
      if (!b || typeof b !== "object" || Array.isArray(b)) throw fail(400, "The body must be a JSON object.");
      if (id) json(res, 200, result(decide(id, b)));
      else json(res, 200, { id: add(b).id });
      return true;
    } catch (e) {
      if (!e.status) throw e;
      json(res, e.status, { error: e.message });
      return true;
    }
  }

  return { route, pending, flush: () => chain };
}
