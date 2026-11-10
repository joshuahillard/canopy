import { createHash } from "node:crypto";

export function createAudit({ store, telemetry, out = process.stdout, includePromptText = false }) {
  const counter = telemetry.counter("canopy.audit.events");
  return {
    async record({ action, user, role, target, detail = {}, span }) {
      const ts = new Date().toISOString();
      const traceId = span?.traceId;
      const row = { ts, type: "audit", action, user: user?.email || user?.sub, sub: user?.sub, role, target, detail, traceId };
      out.write(`${JSON.stringify(row)}\n`);
      counter.add(1, { action });
      telemetry.log("INFO", `audit ${action}`, { "audit.action": action, "audit.user": row.user, "audit.role": role, "audit.target": target }, span);
      try {
        await store.audit({ ts, action, sub: user?.sub, email: user?.email, role, target, detail, traceId });
      } catch (e) {
        telemetry.log("ERROR", `audit write failed: ${e.message}`, { "audit.action": action }, span);
      }
    },
    promptDetail(text) {
      const d = { chars: text.length, sha256: createHash("sha256").update(text).digest("hex") };
      if (includePromptText) d.text = text;
      return d;
    },
  };
}
