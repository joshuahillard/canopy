import { randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { platform } from "./platform.mjs";

const defaultSecretsDir = () =>
  process.env.CANOPY_SECRETS_DIR ?? platform.dataRoot;

const secret = () => randomBytes(32).toString("base64url");

// The secret is written to a temp file and hard-linked into place, so the token file never exists empty
// and two processes that race both end up reading the winner's secret.
export function ensure(file, content, fsx = fs) {
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  const put = () => fsx.writeFileSync(tmp, content, { mode: 0o600 });
  put();
  try { fsx.linkSync(tmp, file); } catch (e) { if (e.code !== "EEXIST") { fsx.unlinkSync(tmp); throw e; } }
  if (fsx.readFileSync(file, "utf8").trim()) return fsx.unlinkSync(tmp);
  fsx.renameSync(tmp, file); // empty file left by an older version
}

export function createAuth(dir = defaultSecretsDir()) {
  const accessFile = path.join(dir, "access-token");
  const headerFile = path.join(dir, "hook-header");
  let cached;
  const load = () => {
    if (cached) return cached;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    ensure(accessFile, secret());
    ensure(headerFile, `X-Canopy-Hook-Token: ${secret()}\n`);
    cached = {
      access: fs.readFileSync(accessFile, "utf8").trim(),
      hook: fs.readFileSync(headerFile, "utf8").trim().replace(/^X-Canopy-Hook-Token:\s*/i, ""),
    };
    return cached;
  };
  const same = (given, want) => {
    if (typeof given !== "string" || !want) return false;
    const a = Buffer.from(given), b = Buffer.from(want);
    return a.length === b.length && timingSafeEqual(a, b);
  };
  const cookie = (req, name) => {
    for (const part of String(req.headers.cookie ?? "").split(";")) {
      const i = part.indexOf("=");
      if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
    }
    return undefined;
  };
  return {
    accessFile, headerFile,
    accessToken: () => load().access,
    isAccess: (token) => same(token, load().access),
    hasAccess: (req) => same(req.headers["x-canopy-token"], load().access) || same(cookie(req, "canopy_access"), load().access),
    hasHook: (req) => same(req.headers["x-canopy-hook-token"], load().hook) || same(req.headers["x-canopy-token"], load().access),
  };
}

export const isLoopback = (addr = "") => ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(addr);

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const auth = createAuth();
  const cmd = process.argv[2];
  if (cmd === "link") console.log(`http://${platform.machineName}:${process.env.PORT ?? 8790}/?token=${auth.accessToken()}`);
  else if (cmd === "hook-header") { auth.accessToken(); console.log(auth.headerFile); }
  else { console.error("usage: node server/auth.mjs link | hook-header"); process.exit(1); }
}
