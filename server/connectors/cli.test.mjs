import { test } from "node:test";
import assert from "node:assert/strict";
import { makePlatform } from "../platform.mjs";
import { safeDetail, cliAuth, cliConnector, defaultCtx, resolveCli, runCommand, killRunning } from "./cli.mjs";
import claude from "./claude/index.mjs";
import codex from "./codex/index.mjs";
import cursor from "./cursor/index.mjs";
import grok from "./grok/index.mjs";
import antigravity from "./antigravity/index.mjs";
import github from "./github/index.mjs";

const mac = makePlatform({ platform: "darwin", home: "/Users/x", env: {} });
const win = makePlatform({ platform: "win32", home: "C:\\Users\\x", env: { LOCALAPPDATA: "C:\\L" }, exists: () => false });

// Fake runner: `which` calls succeed for names in `have`; other calls are answered by the first matching prefix in `answers`.
function fakeCtx(have, answers = {}, extra = {}) {
  const calls = [];
  const run = async (file, args) => {
    calls.push([file, ...args]);
    if (file === "/bin/sh") {
      const name = args[1].split(" ").pop();
      return have.includes(name) ? { code: 0, stdout: `${name}\n`, stderr: "" } : { code: 1, stdout: "", stderr: "" };
    }
    const key = [file, ...args].join(" ");
    const hit = Object.entries(answers).find(([k]) => key.startsWith(k));
    return hit ? hit[1] : { code: 1, stdout: "", stderr: "" };
  };
  const authCalls = [];
  return { ctx: defaultCtx({ platform: mac, run, auth: async (...a) => { authCalls.push(a); }, ...extra }), calls, authCalls };
}

test("safeDetail keeps the last line, hides URLs, caps length", () => {
  assert.equal(safeDetail("a\nopen https://x.com/y?code=1 now\n\n"), "open sign-in link now");
  assert.equal(safeDetail("z".repeat(500)).length, 240);
  assert.equal(safeDetail(""), "");
});

test("cliAuth resolves on exit 0 and rejects with a safe detail", async () => {
  await cliAuth(process.execPath, ["-e", "process.exit(0)"], 30_000);
  await assert.rejects(
    cliAuth(process.execPath, ["-e", "console.error('visit https://a.b/c?token=SECRET'); process.exit(3)"], 30_000),
    (e) => e.message === "visit sign-in link");
});

test("cliAuth times out", async () => {
  await assert.rejects(cliAuth(process.execPath, ["-e", "setTimeout(()=>{},60000)"], 200), /timed out/);
});

test("claude status parses auth status JSON", async () => {
  const { ctx } = fakeCtx(["claude"], { "claude auth status": { code: 0, stdout: '{"loggedIn":true,"authMethod":"claude.ai"}', stderr: "" } });
  assert.deepEqual(await claude.status(ctx), { installed: true, signedIn: true, detail: "Signed in with claude.ai" });
  const out = fakeCtx(["claude"], { "claude auth status": { code: 1, stdout: '{"loggedIn":false}', stderr: "" } });
  assert.equal((await claude.status(out.ctx)).signedIn, false);
});

test("missing CLI reports not installed and sign-in throws", async () => {
  const { ctx } = fakeCtx([]);
  assert.deepEqual(await codex.status(ctx), { installed: false, signedIn: false, detail: "Codex CLI not installed" });
  await assert.rejects(codex.signIn(ctx), /not installed/);
});

test("codex and cursor status", async () => {
  const c = fakeCtx(["codex"], { "codex login status": { code: 0, stdout: "Logged in using ChatGPT\n", stderr: "" } });
  assert.equal((await codex.status(c.ctx)).detail, "Logged in using ChatGPT");
  const cu = fakeCtx(["cursor-agent"], { "cursor-agent status": { code: 0, stdout: "Logged in as a@b.c\n", stderr: "" } });
  assert.deepEqual(await cursor.status(cu.ctx), { installed: true, signedIn: true, detail: "Logged in as a@b.c" });
  const no = fakeCtx(["cursor-agent"], { "cursor-agent status": { code: 0, stdout: "Not logged in\n", stderr: "" } });
  assert.equal((await cursor.status(no.ctx)).signedIn, false);
});

test("cursor on Windows uses the agent.ps1 command when present", async () => {
  const { ctx, calls, authCalls } = fakeCtx([], { powershell: { code: 0, stdout: "Logged in as x\n", stderr: "" } }, { platform: win, exists: () => true });
  assert.equal((await cursor.status(ctx)).signedIn, true);
  assert.equal(calls[0][0], "powershell.exe");
  assert.ok(calls[0].includes("-File") && calls[0].at(-1) === "status");
  await cursor.signIn(ctx);
  assert.equal(authCalls[0][1].at(-1), "login");
  assert.equal(authCalls[0][2], 600_000);
});

test("grok has no status command and signs in with --oauth", async () => {
  const { ctx, authCalls } = fakeCtx(["grok"]);
  assert.deepEqual(await grok.status(ctx), { installed: true, signedIn: false, detail: "Sign-in state unknown" });
  await grok.signIn(ctx);
  assert.deepEqual(authCalls[0], ["grok", ["login", "--oauth"], 600_000]);
  await grok.signOut(ctx);
  assert.equal(authCalls[1][2], 30_000);
});

test("github status, sign-in args and actions", async () => {
  const { ctx, authCalls, calls } = fakeCtx(["gh"], {
    "gh auth status": { code: 0, stdout: "github.com\n  Logged in to github.com account me (keyring)\n", stderr: "" },
    "git status": { code: 0, stdout: " M a.js\n?? b\n", stderr: "" },
    "gh pr list": { code: 0, stdout: '[{"number":1,"title":"t","url":"u","state":"OPEN"}]', stderr: "" },
  });
  assert.equal((await github.status(ctx)).detail, "Signed in as me");
  await github.signIn(ctx);
  assert.deepEqual(authCalls[0][1], ["auth", "login", "--web", "--hostname", "github.com"]);
  assert.deepEqual(await github.actions.status.run(ctx, { path: "/r" }), { files: [" M a.js", "?? b"] });
  assert.equal((await github.actions.prs.run(ctx, { path: "/r" })).prs[0].number, 1);
  assert.ok(calls.some((c) => c[0] === "gh" && c.includes("--limit")));
  await assert.rejects(github.actions.prs.run(ctx, {}), /path is required/);
});

test("resolveCli falls back to known install dirs when PATH lookup fails", async () => {
  const miss = async () => ({ code: 1, stdout: "", stderr: "" });
  const m = makePlatform({ platform: "darwin", home: "/Users/x", env: {} });
  assert.deepEqual(await resolveCli(defaultCtx({ platform: m, run: miss, exists: (f) => f === "/opt/homebrew/bin/gh" }), "gh"), ["/opt/homebrew/bin/gh"]);
  const env = { APPDATA: "C:/A", LOCALAPPDATA: "C:/L", ProgramFiles: "C:/PF" };
  const w = makePlatform({ platform: "win32", home: "C:/u", env, exists: () => false });
  const npm = w.path.join("C:/A", "npm", "gh.cmd"), links = w.path.join("C:/L", "Microsoft", "WinGet", "Links", "gh.exe");
  assert.deepEqual(await resolveCli(defaultCtx({ platform: w, run: miss, exists: (f) => f === npm }), "gh"), [npm]);
  assert.deepEqual(await resolveCli(defaultCtx({ platform: w, run: miss, exists: (f) => f === links }), "gh"), [links]);
  const timeout = async () => ({ code: -1, stdout: "", stderr: "timed out" });
  assert.deepEqual(await resolveCli(defaultCtx({ platform: w, run: timeout, exists: (f) => f === links }), "gh"), [links]);
  await assert.rejects(resolveCli(defaultCtx({ platform: w, run: timeout, exists: () => false }), "gh"), /timed out/);
});

test("a CLI lookup cut off by server close starts no fallback probe", async () => {
  const m = makePlatform({ platform: "darwin", home: "/Users/x", env: {} });
  for (const bin of ["gh", "cursor"]) {
    const runs = [];
    const run = async (file, args) => { runs.push([file, ...args]); if (runs.length === 1) killRunning(); return { code: 1, stdout: "", stderr: "" }; };
    const ctx = defaultCtx({ platform: m, run, exists: () => true });
    const status = await cliConnector({ id: "t", name: "T", bin, statusArgs: ["status"], parse: () => ({ signedIn: true }) }).status(ctx);
    assert.equal(status.installed, false);
    assert.equal(runs.length, 1);
  }
  const hit = async () => ({ code: 1, stdout: "", stderr: "" });
  assert.deepEqual(await resolveCli(defaultCtx({ platform: m, run: hit, exists: (f) => f === "/opt/homebrew/bin/gh" }), "gh"), ["/opt/homebrew/bin/gh"]);
});

test("resolveCli prefers PATH and returns null when nothing is found", async () => {
  const hit = async () => ({ code: 0, stdout: "/usr/bin/gh\n", stderr: "" });
  const miss = async () => ({ code: 1, stdout: "", stderr: "" });
  assert.deepEqual(await resolveCli(defaultCtx({ platform: mac, run: hit, exists: () => true }), "gh"), ["/usr/bin/gh"]);
  assert.equal(await resolveCli(defaultCtx({ platform: mac, run: miss, exists: () => false }), "gh"), null);
});

test("cliAuth reports stderr to onStderr", async () => {
  const seen = [];
  await cliAuth(process.execPath, ["-e", "console.error('hello')"], 10_000, { onStderr: (t) => seen.push(t) });
  assert.match(seen.join(""), /hello/);
});

test("github sign-in surfaces the one-time code and opens the URL once", async () => {
  const progress = [], opened = [];
  const auth = async (_f, _a, _t, { onStderr }) => {
    onStderr("! First copy your one-time code: ABCD-1234\n");
    onStderr("! First copy your one-time code: ABCD-1234\nOpen this URL to continue in your web browser: https://github.com/login/device\n");
  };
  const { ctx } = fakeCtx(["gh"], {}, { auth, progress: (p) => progress.push(p), openUrl: (u) => opened.push(u) });
  await github.signIn(ctx);
  assert.deepEqual(progress, [{ code: "ABCD-1234", url: "https://github.com/login/device" }]);
  assert.deepEqual(opened, ["https://github.com/login/device"]);
});

test("cursor on macOS falls back to cliDirs", async () => {
  const dir = mac.cliDirs("cursor-agent")[0];
  const { ctx } = fakeCtx([], {}, { exists: (f) => f === dir });
  assert.deepEqual(await resolveCli(ctx, "cursor"), [dir]);
});

test("killRunning stops a command that is still running", async () => {
  const started = Date.now();
  const p = runCommand(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { timeout: 60_000 });
  await new Promise((r) => setTimeout(r, 300));
  killRunning();
  const r = await p;
  assert.notEqual(r.code, 0);
  assert.ok(Date.now() - started < 20_000);
});

test("cmd shim arguments with shell metacharacters are refused, not run", { skip: process.platform !== "win32" }, async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cmd-inject-")), marker = path.join(dir, "pwned.txt");
  const shim = path.join(dir, "stub.cmd");
  fs.writeFileSync(shim, "@echo ok\r\n");
  try {
    const bad = await runCommand(shim, ["x", `& echo hi > "${marker}"`]);
    assert.equal(fs.existsSync(marker), false);
    assert.equal(bad.code, -1);
    const good = await runCommand(shim, ["pr", "list", "--json", "number,title,url", "--repo", "a/b-c.d"]);
    assert.equal(good.code, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("agy resolves through platform.agyPath, then the login shell off Windows", async () => {
  const hit = makePlatform({ platform: "darwin", home: "/Users/x", env: { PATH: "/a" }, exists: (f) => f === "/a/agy" });
  const none = makePlatform({ platform: "darwin", home: "/Users/x", env: { PATH: "/a" }, exists: () => false });
  assert.deepEqual(await resolveCli(defaultCtx({ platform: hit }), "agy"), ["/a/agy"]);
  const shell = (stdout) => async () => ({ code: stdout ? 0 : 1, stdout, stderr: "" });
  assert.deepEqual(await resolveCli(defaultCtx({ platform: none, exists: () => false, run: shell("/opt/x/agy\n") }), "agy"), ["/opt/x/agy"]);
  assert.equal(await resolveCli(defaultCtx({ platform: none, exists: () => false, run: shell("") }), "agy"), null);
  const win = makePlatform({ platform: "win32", home: "C:\\Users\\x", env: {}, exists: () => false });
  assert.equal(await resolveCli(defaultCtx({ platform: win, run: shell("C:\\x\\agy\n") }), "agy"), null);
});

test("antigravity status parses login --status", async () => {
  const p = makePlatform({ platform: "darwin", home: "/Users/x", env: { PATH: "/a" }, exists: (f) => f === "/a/agy" });
  const mkCtx = (r) => defaultCtx({ platform: p, run: async () => r });
  assert.deepEqual(await antigravity.status(mkCtx({ code: 0, stdout: "Signed in as a@b.c (Google OAuth).\n", stderr: "" })), { installed: true, signedIn: true, detail: "Signed in as a@b.c (Google OAuth)." });
  assert.deepEqual(await antigravity.status(mkCtx({ code: 1, stdout: "", stderr: "Not signed in" })), { installed: true, signedIn: false, detail: "Not signed in" });
  const missing = defaultCtx({ platform: makePlatform({ platform: "darwin", home: "/Users/x", env: {}, exists: () => false }), exists: () => false, run: async () => ({ code: 1, stdout: "", stderr: "" }) });
  assert.equal((await antigravity.status(missing)).installed, false);
});
