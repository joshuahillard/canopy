import { test } from "node:test";
import assert from "node:assert/strict";
import { makePlatform, envVar, notify } from "./platform.mjs";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";

const none = () => false;

test("windows uses LOCALAPPDATA/Canopy, upper-case COMPUTERNAME, powershell and taskkill", () => {
  const p = makePlatform({ platform: "win32", env: { LOCALAPPDATA: "C:\\Users\\sam\\AppData\\Local", COMPUTERNAME: "DESK-1" }, home: "C:\\Users\\sam", hostname: "Desk-1", exists: none });
  assert.equal(p.os, "windows");
  assert.equal(p.dataRoot, "C:\\Users\\sam\\AppData\\Local\\CanopyData");
  assert.equal(p.machineName, "DESK-1");
  assert.equal(p.curl, "curl.exe");
  assert.equal(p.shell().file, "powershell.exe");
  assert.deepEqual(p.killTreeCommand(42), ["taskkill", ["/PID", "42", "/T", "/F"]]);
  assert.equal(p.whichCommand("claude")[0], "where.exe");
  assert.match(p.cursorCommand().at(-1), /cursor-agent\\agent\.ps1$/);
});

test("agyPath finds agy.exe on PATH, ignores the shim, then Packages, then Links, else null", () => {
  const env = { LOCALAPPDATA: "C:\\L", PATH: "C:\\bin;C:\\other" };
  const mk = (have, dirs = []) => makePlatform({ platform: "win32", env, home: "C:\\h", hostname: "x", exists: (f) => have.includes(f), readdir: () => dirs });
  assert.equal(mk(["C:\\other\\agy.exe"]).agyPath(), "C:\\other\\agy.exe");
  assert.equal(mk(["C:\\bin\\agy"]).agyPath(), null, "the extensionless shim is never returned");
  const pkg = "C:\\L\\Microsoft\\WinGet\\Packages\\Google.AntigravityCLI_Microsoft.Winget.Source_8wekyb3d8bbwe\\agy.exe";
  assert.equal(mk([pkg], ["Other.Pkg", "Google.AntigravityCLI_Microsoft.Winget.Source_8wekyb3d8bbwe"]).agyPath(), pkg);
  const links = "C:\\L\\Microsoft\\WinGet\\Links\\agy.exe";
  assert.equal(mk([links]).agyPath(), links);
  assert.equal(mk([]).agyPath(), null);
});

test("agyPath on mac and linux checks PATH then ~/.local/bin", () => {
  const mk = (have) => makePlatform({ platform: "darwin", env: { PATH: "/a:/b" }, home: "/Users/x", exists: (f) => have.includes(f) });
  assert.equal(mk(["/b/agy"]).agyPath(), "/b/agy");
  assert.equal(mk(["/Users/x/.local/bin/agy"]).agyPath(), "/Users/x/.local/bin/agy");
  assert.equal(mk([]).agyPath(), null);
});

test("windows keeps the legacy AgentWatch folder when it exists", () => {
  const p = makePlatform({ platform: "win32", env: { LOCALAPPDATA: "C:\\L" }, home: "C:\\h", hostname: "x", exists: (d) => d === "C:\\L\\AgentWatch" });
  assert.equal(p.dataRoot, "C:\\L\\AgentWatch");
  assert.equal(p.dataPath("events"), "C:\\L\\AgentWatch\\events");
});

test("mac uses Application Support, hostname without .local, zsh, curl and process-group kill", () => {
  const p = makePlatform({ platform: "darwin", env: {}, home: "/Users/sam", hostname: "Sams-MacBook.local", exists: none });
  assert.equal(p.os, "mac");
  assert.equal(p.dataRoot, "/Users/sam/Library/Application Support/CanopyData");
  assert.equal(p.machineName, "SAMS-MACBOOK");
  assert.equal(p.curl, "curl");
  assert.equal(p.shell().file, "/bin/zsh");
  assert.deepEqual(p.killTreeCommand(42), ["kill", ["-TERM", "-42"]]);
  assert.deepEqual(p.cursorCommand(), ["cursor-agent"]);
});

test("linux follows XDG_DATA_HOME and SHELL; LOCALAPPDATA is ignored off Windows", () => {
  const p = makePlatform({ platform: "linux", env: { XDG_DATA_HOME: "/x/data", SHELL: "/usr/bin/fish", LOCALAPPDATA: "/nope" }, home: "/home/sam", hostname: "box", exists: none });
  assert.equal(p.dataRoot, "/x/data/CanopyData");
  assert.equal(p.shell().file, "/usr/bin/fish");
  assert.equal(makePlatform({ platform: "linux", env: {}, home: "/home/sam", hostname: "box", exists: none }).dataRoot, "/home/sam/.local/share/CanopyData");
});

test("CANOPY_DATA_ROOT overrides every OS", () => {
  for (const platform of ["win32", "darwin", "linux"]) assert.equal(makePlatform({ platform, env: { CANOPY_DATA_ROOT: "/tmp/c" }, home: "/h", hostname: "h", exists: none }).dataRoot, "/tmp/c");
});

test("data roots prefer an existing CanopyData folder, preserve legacy-only installs and honor overrides", () => {
  for (const [platform, appDataBase] of [
    ["win32", "C:\\Users\\sam\\AppData\\Local"],
    ["darwin", "/Users/sam/Library/Application Support"],
    ["linux", "/Users/sam/.local/share"],
  ]) {
    const join = platform === "win32" ? path.win32.join : path.posix.join;
    const current = join(appDataBase, "CanopyData");
    const legacy = join(appDataBase, "AgentWatch");
    for (const [present, expected] of [
      [[current, legacy], current],
      [[current], current],
      [[legacy], legacy],
      [[], current],
    ]) {
      const result = makePlatform({ platform, env: { LOCALAPPDATA: appDataBase }, home: "/Users/sam", exists: (d) => present.includes(d) });
      assert.equal(result.dataRoot, expected, `${platform}: ${present.join(", ")}`);
      assert.equal(result.dataPath("events"), join(expected, "events"));
    }
    const overridden = makePlatform({ platform, env: { LOCALAPPDATA: appDataBase, CANOPY_DATA_ROOT: "/explicit" }, home: "/Users/sam", exists: () => true });
    assert.equal(overridden.dataRoot, "/explicit", platform);
  }
});

test("python is python on Windows and python3 elsewhere", () => {
  assert.equal(makePlatform({ platform: "win32", env: {}, home: "C:/u", hostname: "b", exists: () => false }).python, "python");
  assert.equal(makePlatform({ platform: "darwin", env: {}, home: "/Users/u", hostname: "b", exists: () => false }).python, "python3");
});

test("cliDirs lists install locations per OS", () => {
  const mac = makePlatform({ platform: "darwin", env: {}, home: "/Users/u", hostname: "b", exists: none }).cliDirs("gh");
  assert.equal(mac[0], "/opt/homebrew/bin/gh");
  assert.ok(mac.includes("/Users/u/.local/bin/gh") && mac.includes("/home/linuxbrew/.linuxbrew/bin/gh"));
  const env = { APPDATA: "C:/A", LOCALAPPDATA: "C:/L", ProgramFiles: "C:/PF" };
  const win = makePlatform({ platform: "win32", env, home: "C:/u", hostname: "b", exists: none }).cliDirs("gh");
  assert.ok(win.includes(path.win32.join("C:/A", "npm", "gh.cmd")));
  assert.ok(win.includes(path.win32.join("C:/L", "Microsoft", "WinGet", "Links", "gh.exe")));
  assert.ok(win.includes(path.win32.join("C:/PF", "GitHub CLI", "gh.exe")));
  const bare = makePlatform({ platform: "win32", env: {}, home: "C:/u", hostname: "b", exists: none }).cliDirs("gh");
  assert.deepEqual(bare, [path.win32.join("C:/Program Files", "GitHub CLI", "gh.exe"), path.win32.join("C:/Program Files", "GitHub CLI", "gh.cmd")]);
});

test("openUrlCommand picks the OS opener", () => {
  const cmd = (platform) => makePlatform({ platform, env: {}, home: "/h", hostname: "b", exists: none }).openUrlCommand("https://x");
  assert.deepEqual(cmd("win32"), ["rundll32", ["url.dll,FileProtocolHandler", "https://x"]]);
  assert.deepEqual(cmd("darwin"), ["open", ["https://x"]]);
  assert.deepEqual(cmd("linux"), ["xdg-open", ["https://x"]]);
});

test("envVar prefers CANOPY_ and falls back to the old AGENT_WATCH_ name", () => {
  assert.equal(envVar("DATA", { CANOPY_DATA: "new", AGENT_WATCH_DATA: "old" }), "new");
  assert.equal(envVar("DATA", { AGENT_WATCH_DATA: "old" }), "old");
  assert.equal(envVar("DATA", {}), undefined);
});

test("npmCliPath: beside node.exe on Windows, under <prefix>/lib elsewhere", () => {
  const win = makePlatform({ platform: "win32", env: {}, home: "C:\\u", exists: none });
  assert.equal(win.npmCliPath("C:\\Program Files\\nodejs\\node.exe"), "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js");
  const mac = makePlatform({ platform: "darwin", env: {}, home: "/Users/s", exists: none });
  assert.equal(mac.npmCliPath("/opt/homebrew/Cellar/node/22/bin/node"), "/opt/homebrew/Cellar/node/22/lib/node_modules/npm/bin/npm-cli.js");
});

test("obsidianConfig and monocodeDb read env overrides and OS default paths", () => {
  const env = { OBSIDIAN_CONFIG: "/custom/obs.json", CANOPY_MONOCODE_DB: "/custom/mono.db" };
  for (const platform of ["win32", "darwin", "linux"]) {
    const p = makePlatform({ platform, env, home: platform === "win32" ? "C:\\Users\\sam" : "/Users/sam", hostname: "h", exists: none });
    assert.equal(p.obsidianConfig(), "/custom/obs.json");
    assert.equal(p.monocodeDb(), "/custom/mono.db");
  }
  const win = makePlatform({ platform: "win32", env: { APPDATA: "C:\\Roaming" }, home: "C:\\Users\\sam", hostname: "h", exists: none });
  assert.equal(win.obsidianConfig(), path.win32.join("C:\\Roaming", "obsidian", "obsidian.json"));
  assert.equal(win.monocodeDb(), path.win32.join("C:\\Roaming", "com.monocode.desktop", "monocode.db"));
  assert.equal(win.fileManager, "explorer.exe");
  const mac = makePlatform({ platform: "darwin", env: {}, home: "/Users/sam", hostname: "h", exists: none });
  assert.equal(mac.obsidianConfig(), "/Users/sam/Library/Application Support/obsidian/obsidian.json");
  assert.equal(mac.monocodeDb(), "/Users/sam/Library/Application Support/com.monocode.desktop/monocode.db");
  assert.equal(mac.fileManager, "open");
  const lin = makePlatform({ platform: "linux", env: {}, home: "/home/sam", hostname: "h", exists: none });
  assert.equal(lin.obsidianConfig(), "/home/sam/.config/obsidian/obsidian.json");
  assert.equal(lin.monocodeDb(), "/home/sam/.local/share/com.monocode.desktop/monocode.db");
  assert.equal(lin.fileManager, "xdg-open");
});

test("monocodeImport uses CANOPY_MONOCODE_DIR on every OS and defaults on Windows only", () => {
  const w = makePlatform({ platform: "win32", env: { CANOPY_MONOCODE_DIR: "C:/X" }, home: "C:/X", exists: none });
  assert.deepEqual(w.monocodeImport(), { remoteFile: path.win32.join("C:/X", "remote-machines.json"), storageDir: path.win32.join("C:/X", "EBWebView", "Default", "Local Storage", "leveldb") });
  const m = makePlatform({ platform: "darwin", env: { CANOPY_MONOCODE_DIR: "/scratch" }, home: "/Users/sam", exists: none });
  assert.deepEqual(m.monocodeImport(), { remoteFile: "/scratch/remote-machines.json", storageDir: "/scratch/EBWebView/Default/Local Storage/leveldb" });
  assert.deepEqual(makePlatform({ platform: "darwin", env: {}, home: "/Users/sam", exists: none }).monocodeImport(), { remoteFile: null, storageDir: null });
  const d = makePlatform({ platform: "win32", env: { APPDATA: "C:/R", LOCALAPPDATA: "C:/L" }, home: "C:/X", exists: none }).monocodeImport();
  assert.equal(d.remoteFile, path.win32.join("C:/R", "com.monocode.desktop", "remote-machines.json"));
  assert.equal(d.storageDir, path.win32.join("C:/L", "com.monocode.desktop", "EBWebView", "Default", "Local Storage", "leveldb"));
});

test("runCommand wraps .cmd/.bat in cmd.exe on Windows only", () => {
  const win = makePlatform({ platform: "win32", env: {}, home: "C:\\u", exists: none });
  assert.deepEqual(win.runCommand("C:\\Users\\a b\\claude.cmd", ["update"]), ["cmd.exe", ["/d", "/s", "/c", '""C:\\Users\\a b\\claude.cmd" "update""'], { windowsVerbatimArguments: true }]);
  assert.deepEqual(win.runCommand("C:\\node.exe", ["x"]), ["C:\\node.exe", ["x"], {}]);
  assert.throws(() => win.runCommand("claude.cmd", ["a&calc"]), /unsafe/);
  const mac = makePlatform({ platform: "darwin", env: {}, home: "/Users/s", exists: none });
  assert.deepEqual(mac.runCommand("/usr/local/bin/claude.cmd", ["update"]), ["/usr/local/bin/claude.cmd", ["update"], {}]);
});

test("killTree escalates to SIGKILL when the child ignores SIGTERM", { skip: process.platform === "win32" }, async () => {
  const { spawn } = await import("node:child_process");
  const { killTree } = await import("./platform.mjs");
  const child = spawn(process.execPath, ["-e", "process.on('SIGTERM',()=>{});console.log('up');setTimeout(()=>{},60000)"], { detached: true, stdio: ["ignore", "pipe", "ignore"] });
  await new Promise((r) => child.stdout.once("data", r));
  const closed = new Promise((r) => child.on("close", (code, signal) => r(signal)));
  killTree(child);
  assert.equal(await closed, "SIGKILL");
});

test("cliDirs resolves nvm's default version and tolerates missing installs", { skip: process.platform === "win32" }, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-nvm-"));
  try {
    const alias = path.join(home, ".nvm", "alias", "default");
    const dir = path.join(home, ".nvm", "versions", "node", "v22.14.0", "bin");
    fs.mkdirSync(path.dirname(alias), { recursive: true });
    fs.writeFileSync(alias, "v22.14.0\n");
    for (const platform of ["darwin", "linux"]) {
      const p = makePlatform({ platform, home, env: {} });
      assert.ok(!p.cliDirs("claude").includes(path.join(dir, "claude")));
      fs.mkdirSync(dir, { recursive: true });
      assert.ok(p.cliDirs("claude").includes(path.join(dir, "claude")));
      fs.rmSync(dir, { recursive: true });
    }
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(path.join(home, ".nvm", "versions", "node", "v22.9.0", "bin"), { recursive: true });
    fs.mkdirSync(path.join(home, ".nvm", "versions", "node", "v23.1.0", "bin"), { recursive: true });
    fs.mkdirSync(path.join(home, ".nvm", "alias", "lts"));
    fs.writeFileSync(path.join(home, ".nvm", "alias", "lts", "*"), "v22.14.0\n");
    for (const version of ["22", "22.14", "lts/*"]) {
      fs.writeFileSync(alias, version);
      assert.ok(makePlatform({ platform: "linux", home, env: {} }).cliDirs("claude").includes(path.join(dir, "claude")));
    }
    fs.writeFileSync(alias, "node");
    assert.ok(makePlatform({ platform: "linux", home, env: {} }).cliDirs("claude").includes(path.join(home, ".nvm", "versions", "node", "v23.1.0", "bin", "claude")));
    assert.ok(makePlatform({ platform: "linux", home: "/nowhere", env: { NVM_DIR: path.join(home, ".nvm") } }).cliDirs("claude").includes(path.join(home, ".nvm", "versions", "node", "v23.1.0", "bin", "claude")));
    fs.writeFileSync(alias, "default");
    assert.doesNotThrow(() => makePlatform({ platform: "linux", home, env: {} }).cliDirs("claude"));
    const win = makePlatform({ platform: "win32", home, env: {} });
    assert.equal(win.cliDirs("claude").length, 2);
    fs.unlinkSync(alias);
    assert.doesNotThrow(() => makePlatform({ platform: "linux", home, env: {} }).cliDirs("claude"));
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("notify is a no-op off darwin and passes text and title as osascript argv on darwin", () => {
  const calls = [];
  const exec = (...a) => calls.push(a);
  notify("T", "body", { platform: "linux", exec });
  notify("T", "body", { platform: "win32", exec });
  assert.equal(calls.length, 0);
  notify('T "q"', 'a "b" \\ c', { platform: "darwin", exec });
  assert.equal(calls.length, 1);
  const [file, args] = calls[0];
  assert.equal(file, "osascript");
  assert.deepEqual(args.slice(-2), ['a "b" \\ c', 'T "q"']);
  assert.match(args[1], /item 1 of argv.*item 2 of argv/s);
  assert.doesNotThrow(() => notify("T", "b", { platform: "darwin", exec: () => { throw new Error("x"); } }));
});
