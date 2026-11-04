#!/usr/bin/env node
// Posts a draft to Canopy's approval queue and optionally waits for Josh's decision.
// node tools/approval.mjs post --kind slack --title T --body-file F [--source S] [--target X] [--wait SECONDS]
// Prints {id, decision, body}. Exit 0 approve or edit, 2 drop, 3 timeout, 1 error.
// CANOPY_URL (default http://127.0.0.1:8790); token from CANOPY_TOKEN or access-token in the Canopy data root.
import fs from "node:fs";
import { parseArgs } from "node:util";
import { createAuth } from "../server/auth.mjs";

const POLL_MS = Number(process.env.CANOPY_APPROVAL_POLL_MS) || 2000;
// Set exitCode and let the loop end; process.exit() with open fetch sockets can crash Node on Windows.
const die = (msg) => { console.error(msg); process.exitCode = 1; };

const { positionals, values: v } = parseArgs({
  allowPositionals: true,
  options: { kind: { type: "string" }, title: { type: "string" }, "body-file": { type: "string" }, source: { type: "string" }, target: { type: "string" }, wait: { type: "string" } },
});
if (positionals[0] !== "post") { die("usage: approval.mjs post --kind K --title T --body-file F [--source S] [--target X] [--wait SECONDS]"); process.exit(1); }
if (!v.title || !v["body-file"]) { die("--title and --body-file are required."); process.exit(1); }

const base = (process.env.CANOPY_URL || "http://127.0.0.1:8790").replace(/\/$/, "");
let token = process.env.CANOPY_TOKEN;
if (!token) { try { token = createAuth().accessToken(); } catch { /* try without */ } }
const headers = { "content-type": "application/json", ...(token ? { "x-canopy-token": token } : {}) };
const call = async (method, p, body) => {
  const r = await fetch(base + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${t}`);
  return JSON.parse(t);
};

try {
  const { id } = await call("POST", "/api/approval-queue", {
    kind: v.kind, title: v.title, source: v.source, target: v.target, body: fs.readFileSync(v["body-file"], "utf8"),
  });
  const deadline = v.wait === undefined ? null : Date.now() + Number(v.wait) * 1000;
  for (;;) {
    const r = await call("GET", `/api/approval-queue/${id}`);
    if (r.status !== "pending" || deadline === null) {
      console.log(JSON.stringify({ id, decision: r.decision, body: r.body }));
      process.exitCode = r.decision === "drop" ? 2 : r.decision ? 0 : 3;
      break;
    }
    if (Date.now() >= deadline) { console.log(JSON.stringify({ id, decision: null, body: null })); process.exitCode = 3; break; }
    await new Promise((res) => setTimeout(res, Math.min(POLL_MS, Math.max(50, deadline - Date.now()))));
  }
} catch (e) { die(e.message); }
