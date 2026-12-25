// Shared helpers for connectors that wrap a vendor CLI. The CLI owns credentials; nothing here stores or logs them.
import fs from "node:fs";
import { spawn } from "node:child_process";
import { platform as realPlatform, killTree } from "../platform.mjs";

export const SIGN_IN_MS = 600_000;
const SIGN_OUT_MS = 30_000;

// Last non-empty line, URLs hidden, whitespace collapsed, 240 chars.
export function safeDetail(text) {
  const last = String(text ?? "").split(/\r?\n/).reverse().find((l) => l.trim()) ?? "";
  return last.replace(/https?:\/\/\S+/gi, "sign-in link").split(/\s+/).filter(Boolean).join(" ").slice(0, 240);
}

// Node cannot spawn .cmd/.bat directly on Windows; run those through the shell.
// cmd.exe would act on these characters even inside quotes, so an argument holding one is refused.
export const CMD_UNSAFE = /[&|<>^%!"\r\n\0]/;
const launch = (file, args, opts) => {
  if (!/\.(cmd|bat)$/i.test(file)) return spawn(file, args, opts);
  if (args.some((a) => CMD_UNSAFE.test(a))) throw new Error("argument has characters cmd.exe would run");
  return spawn([`"${file}"`, ...args].join(" "), { ...opts, shell: true });
};

// CLI children still running, so a closing server can stop them.
const running = new Set();
// Bumped on each close, so a lookup that was running then stops instead of trying the fallback and probing again.
let closes = 0;
export function killRunning() { closes++; for (const c of running) killTree(c); running.clear(); }

// Run a command and capture output.
export function runCommand(file, args, { timeout = 30_000, cwd, stdin, env } = {}) {
  return new Promise((resolve) => {
    let child;
    try { child = launch(file, args, { cwd, windowsHide: true, stdio: ["pipe", "pipe", "pipe"], ...(env && { env: { ...process.env, ...env } }) }); }
    catch (err) { return resolve({ code: -1, stdout: "", stderr: err.message }); }
    running.add(child);
    let stdout = "", stderr = "", done = false;
    const finish = (code) => { if (done) return; done = true; running.delete(child); clearTimeout(timer); resolve({ code, stdout, stderr }); };
    const timer = setTimeout(() => { killTree(child); stderr += "\ntimed out"; finish(-1); }, timeout);
    child.stdout.on("data", (c) => { stdout = (stdout + c).slice(-1_000_000); });
    child.stderr.on("data", (c) => { stderr = (stderr + c).slice(-65_536); });
    child.on("error", (err) => { stderr += err.message; finish(-1); });
    child.on("close", (code) => finish(code ?? -1));
    child.stdin.on("error", () => {});
    child.stdin.end(stdin ?? "");
  });
}

// Spawn the CLI's own login/logout: stdin null, stdout ignored, stderr tail kept. Rejects with a safe detail.
export function cliAuth(file, args, timeoutMs, { onStderr, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = launch(file, args, { cwd: realPlatform.home, windowsHide: true, stdio: ["ignore", "ignore", "pipe"], ...(env && { env: { ...process.env, ...env } }) });
    running.add(child);
    let tail = "", done = false;
    const end = (err) => { if (done) return; done = true; running.delete(child); clearTimeout(timer); killTree(child); err ? reject(new Error(err)) : resolve(); };
    const timer = setTimeout(() => end("Sign-in timed out. Please try again."), timeoutMs);
    child.stderr.on("data", (c) => { tail = (tail + c).slice(-65_536); onStderr?.(tail); });
    child.on("error", (e) => end(`Could not start the CLI: ${e.code ?? "error"}`));
    child.on("close", (code) => end(code === 0 ? null : safeDetail(tail) || "The CLI exited unexpectedly"));
  });
}

function openUrl(url) {
  const [cmd, args] = realPlatform.openUrlCommand(url);
  try { spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true }).on("error", () => {}).unref(); } catch {}
}

// Context passed to connectors. Tests override run/auth/exists.
export function defaultCtx(over = {}) {
  return { platform: realPlatform, run: runCommand, auth: cliAuth, exists: fs.existsSync, secrets: null, progress: () => {}, openUrl, ...over };
}

// `where` can list an extensionless npm shim first; prefer something Windows can launch.
const pick = (p, out) => {
  const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return p.win ? lines.find((l) => /\.(exe|cmd|bat|com)$/i.test(l)) ?? lines[0] : lines[0];
};

// Resolve a CLI to [file, ...prefixArgs], or null when not installed.
export async function resolveCli(ctx, bin) {
  const p = ctx.platform;
  const seen = closes;
  if (bin === "cursor") {
    const cmd = p.cursorCommand();
    if (p.win) return ctx.exists(cmd[cmd.length - 1]) ? cmd : null;
    const [file, args] = p.whichCommand(cmd[0]);
    const r = await ctx.run(file, args, { timeout: 10_000 });
    if (closes !== seen) return null;
    if (r.code === 0 && r.stdout.trim()) return cmd;
    const hit = p.cliDirs(cmd[0]).find((f) => ctx.exists(f));
    return hit ? [hit] : null;
  }
  if (bin === "agy") {
    const hit = p.agyPath();
    if (hit || p.win) return hit ? [hit] : null; // `where` on Windows would offer its bash shim
  }
  const [file, args] = p.whichCommand(bin);
  const r = await ctx.run(file, args, { timeout: 10_000 });
  if (closes !== seen) return null;
  if (r.code === 0 && r.stdout.trim()) return [pick(p, r.stdout)];
  const hit = p.cliDirs(bin).find((f) => ctx.exists(f));
  if (hit) return [hit];
  if (/timed out/.test(r.stderr)) throw new Error("Could not check (timed out)");
  return null;
}

// Factory for a "cli-login" connector. statusArgs + parse turn the CLI's status command into signedIn/detail.
export function cliConnector({ id, name, icon, bin, signIn, signOut, statusArgs, parse, group = "Models" }) {
  const need = async (ctx) => {
    const cli = await resolveCli(ctx, bin);
    if (!cli) throw new Error(`${name} CLI not installed`);
    return cli;
  };
  return {
    id, name, icon, group, auth: "cli-login", fields: [],
    async status(ctx) {
      const cli = await resolveCli(ctx, bin);
      if (!cli) return { installed: false, signedIn: false, detail: `${name} CLI not installed` };
      if (!statusArgs) return { installed: true, signedIn: false, detail: "Sign-in state unknown" };
      const r = await ctx.run(cli[0], [...cli.slice(1), ...statusArgs], { timeout: 20_000 });
      if (/timed out/.test(r.stderr)) return { installed: true, signedIn: false, detail: "Could not check (timed out)", failed: true };
      return { installed: true, ...parse(r) };
    },
    async signIn(ctx) {
      const cli = await need(ctx);
      await ctx.auth(cli[0], [...cli.slice(1), ...signIn], SIGN_IN_MS);
    },
    async signOut(ctx) {
      if (!signOut) throw new Error(`${name} has no sign-out command`);
      const cli = await need(ctx);
      await ctx.auth(cli[0], [...cli.slice(1), ...signOut], SIGN_OUT_MS);
    },
    actions: {},
    // Run the CLI with extra args (used by actions).
    async call(ctx, args, opts) {
      const cli = await need(ctx);
      return ctx.run(cli[0], [...cli.slice(1), ...args], opts);
    },
  };
}
