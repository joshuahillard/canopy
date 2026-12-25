// Every OS-specific choice lives here. Other modules call `platform` (or makePlatform in tests) instead of reading process.platform.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFile } from "node:child_process";

export function makePlatform({ platform = process.platform, env = process.env, home = os.homedir(), hostname = os.hostname(), exists = fs.existsSync, readdir = fs.readdirSync } = {}) {
  const win = platform === "win32";
  const mac = platform === "darwin";
  const p = win ? path.win32 : path.posix;

  // Where per-user app data goes on each OS. LOCALAPPDATA is only trusted on Windows.
  const appDataBase = win ? (env.LOCALAPPDATA || p.join(home, "AppData", "Local"))
    : mac ? p.join(home, "Library", "Application Support")
    : (env.XDG_DATA_HOME || p.join(home, ".local", "share"));

  // An old folder must not displace an established CanopyData install.
  const currentDir = p.join(appDataBase, "CanopyData");
  const legacyDir = p.join(appDataBase, "AgentWatch");
  const dataRoot = env.CANOPY_DATA_ROOT || (exists(currentDir) || !exists(legacyDir) ? currentDir : legacyDir);

  // Windows COMPUTERNAME is upper case and existing installs key events on it; match that everywhere.
  const machineName = (win && env.COMPUTERNAME ? env.COMPUTERNAME : hostname).replace(/\.local$/i, "").toUpperCase();

  const api = {
    os: win ? "windows" : mac ? "mac" : "linux",
    win, mac,
    path: p,
    home,
    appDataBase,
    dataRoot,
    dataPath: (...parts) => p.join(dataRoot, ...parts),
    machineName,
    python: win ? "python" : "python3",
    curl: win ? "curl.exe" : "curl",
    // Interactive terminal shell.
    shell: () => win ? { file: "powershell.exe", args: ["-NoLogo"] } : { file: env.SHELL || (mac ? "/bin/zsh" : "/bin/bash"), args: ["-l"] },
    // Command that kills a process and its children.
    killTreeCommand: (pid) => win ? ["taskkill", ["/PID", String(pid), "/T", "/F"]] : ["kill", ["-TERM", `-${pid}`]],
    // Command that prints the full path of a CLI, or exits non-zero.
    whichCommand: (name) => win ? ["where.exe", [name]] : ["/bin/sh", ["-lc", `command -v ${name}`]],
    // Command that prints every install of a CLI on the PATH, one per line.
    whichAllCommand: (name) => win ? ["where.exe", [name]] : ["/bin/sh", ["-lc", `which -a ${name}`]],
    // Places a CLI is usually installed that a GUI-launched app's PATH may miss.
    cliDirs: (bin) => {
      if (!win) {
        let nvmBin;
        try {
          const nvm = env.NVM_DIR || p.join(home, ".nvm");
          const isVersion = (v) => /^v?\d+(?:\.\d+){0,2}$/.test(v);
          let version = "default";
          // An alias names a version or another alias (default -> lts/* -> lts/jod -> v22.12.0); node and stable mean the newest installed.
          for (let hops = 0; hops < 4 && !isVersion(version) && version !== "node" && version !== "stable"; hops++) version = fs.readFileSync(p.join(nvm, "alias", version), "utf8").trim();
          const want = isVersion(version) ? `v${version.replace(/^v/, "")}` : null;
          const versions = p.join(nvm, "versions", "node");
          const selected = fs.readdirSync(versions).filter((v) => /^v\d/.test(v) && (!want || v === want || v.startsWith(`${want}.`)))
            .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))[0];
          if (selected && exists(p.join(versions, selected, "bin"))) nvmBin = p.join(versions, selected, "bin");
        } catch { /* nvm is optional */ }
        return ["/opt/homebrew/bin", "/usr/local/bin", p.join(home, ".local", "bin"), p.join(home, ".npm-global", "bin"), p.join(home, ".bun", "bin"), p.join(home, ".claude", "local"), "/home/linuxbrew/.linuxbrew/bin", nvmBin].filter(Boolean).map((d) => p.join(d, bin));
      }
      const dirs = [
        env.APPDATA && p.join(env.APPDATA, "npm"),
        env.LOCALAPPDATA && p.join(env.LOCALAPPDATA, "Programs", bin),
        p.join(env.ProgramFiles || "C:/Program Files", "GitHub CLI"),
        env.LOCALAPPDATA && p.join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links"),
      ].filter(Boolean);
      // Antigravity's WinGet install lives in a versioned Packages folder, and its Links entry may be missing.
      if (bin === "agy" && env.LOCALAPPDATA) {
        const pkgs = p.join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Packages");
        let found = [];
        try { found = readdir(pkgs).filter((d) => /^Google\.AntigravityCLI_/i.test(d)).sort(); } catch { /* no packages folder */ }
        return [...found.map((d) => p.join(pkgs, d, "agy.exe")), p.join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links", "agy.exe")];
      }
      return dirs.flatMap((d) => [`${bin}.exe`, `${bin}.cmd`].map((f) => p.join(d, f)));
    },
    // The Antigravity CLI: PATH first (agy.exe on Windows, never its extensionless bash shim), then the usual install folders.
    agyPath: () => {
      const names = win ? ["agy.exe"] : ["agy"];
      const onPath = String(env.PATH ?? env.Path ?? "").split(win ? ";" : ":").filter(Boolean).flatMap((d) => names.map((n) => p.join(d, n)));
      return [...onPath, ...api.cliDirs("agy")].find((f) => exists(f)) ?? null;
    },
    // npm's CLI script beside a node binary: next to node.exe on Windows, under <prefix>/lib elsewhere.
    npmCliPath: (execPath) => win ? p.join(p.dirname(execPath), "node_modules", "npm", "bin", "npm-cli.js")
      : p.join(p.dirname(p.dirname(execPath)), "lib", "node_modules", "npm", "bin", "npm-cli.js"),
    // [file, args, options] to run a CLI. Windows .cmd/.bat shims cannot be execFile'd directly (EINVAL on Node 20.12+), so go through cmd.exe.
    runCommand: (file, args = []) => {
      if (!win || !/\.(cmd|bat)$/i.test(file)) return [file, args, {}];
      const parts = [file, ...args].map(String);
      if (parts.some((a) => /["%^&|<>\r\n]/.test(a))) throw new Error("unsafe characters in command");
      return ["cmd.exe", ["/d", "/s", "/c", `"${parts.map((a) => `"${a}"`).join(" ")}"`], { windowsVerbatimArguments: true }];
    },
    // [file, args, spawn options] to open a path (view) or show it selected in its folder. Windows paths cannot hold
    // quotes, so explorer gets them verbatim; a trailing backslash would escape the closing quote, so it is dropped.
    openPathCommand: (target, view) => {
      if (win) {
        const t = target.replace(/\\+$/, "").replace(/^([A-Za-z]:)$/, "$1\\.");
        return ["explorer.exe", [view ? `"${t}"` : `/select,"${t}"`], { windowsVerbatimArguments: true }];
      }
      if (mac) return ["open", view ? [target] : ["-R", target], {}];
      return ["xdg-open", [view ? target : p.dirname(target)], {}];
    },
    // The Tailscale CLI: the Windows and Mac installers do not put it on PATH.
    tailscale: win ? p.join(env.ProgramFiles || "C:/Program Files", "Tailscale", "tailscale.exe")
      : mac && exists("/Applications/Tailscale.app/Contents/MacOS/Tailscale") ? "/Applications/Tailscale.app/Contents/MacOS/Tailscale" : "tailscale",
    openUrlCommand: (url) => win ? ["rundll32", ["url.dll,FileProtocolHandler", url]] : mac ? ["open", [url]] : ["xdg-open", [url]],
    // Cursor ships agent.ps1 on Windows and a cursor-agent binary elsewhere.
    cursorCommand: () => win ? ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", p.join(appDataBase, "cursor-agent", "agent.ps1")] : ["cursor-agent"],
    obsidianConfig: () => {
      if (env.OBSIDIAN_CONFIG) return env.OBSIDIAN_CONFIG;
      if (win) return p.join(env.APPDATA ?? p.join(home, "AppData", "Roaming"), "obsidian", "obsidian.json");
      if (mac) return p.join(home, "Library", "Application Support", "obsidian", "obsidian.json");
      return p.join(home, ".config", "obsidian", "obsidian.json");
    },
    monocodeDb: () => {
      if (env.CANOPY_MONOCODE_DB != null) return env.CANOPY_MONOCODE_DB;
      if (win) return p.join(env.APPDATA ?? p.join(home, "AppData", "Roaming"), "com.monocode.desktop", "monocode.db");
      if (mac) return p.join(home, "Library", "Application Support", "com.monocode.desktop", "monocode.db");
      return p.join(home, ".local", "share", "com.monocode.desktop", "monocode.db");
    },
    // MonoCode's project import sources. CANOPY_MONOCODE_DIR replaces its whole app folder; only Windows has a default.
    monocodeImport: () => {
      const tail = ["EBWebView", "Default", "Local Storage", "leveldb"];
      if (env.CANOPY_MONOCODE_DIR) return { remoteFile: p.join(env.CANOPY_MONOCODE_DIR, "remote-machines.json"), storageDir: p.join(env.CANOPY_MONOCODE_DIR, ...tail) };
      if (!win) return { remoteFile: null, storageDir: null };
      return {
        remoteFile: p.join(env.APPDATA ?? "", "com.monocode.desktop", "remote-machines.json"),
        storageDir: p.join(appDataBase, "com.monocode.desktop", ...tail),
      };
    },
    fileManager: win ? "explorer.exe" : mac ? "open" : "xdg-open",
  };
  return api;
}

// The AGENT_WATCH_ name is for old installs.
export const envVar = (name, env = process.env) => env["CANOPY_" + name] ?? env["AGENT_WATCH_" + name];

export const platform = makePlatform();

const NOTIFY_SCRIPT = ["on run argv", "display notification (item 1 of argv) with title (item 2 of argv)", "end run"].join("\n");

// Fire and forget; text and title go in as argv so nothing is escaped.
export function notify(title, text, { platform: os = process.platform, exec = execFile } = {}) {
  if (os !== "darwin") return;
  try { exec("osascript", ["-e", NOTIFY_SCRIPT, text, title], () => {}); } catch { /* a missed notification is not an error */ }
}

const KILL_GRACE_MS = 3000;

export function killTree(child) {
  if (!child?.pid) return;
  const [cmd, args] = platform.killTreeCommand(child.pid);
  if (!platform.win) {
    try { process.kill(-child.pid, "SIGTERM"); } catch { return void child.kill(); }
    // A child that ignores SIGTERM would outlive stop, delete and shutdown.
    setTimeout(() => { try { process.kill(-child.pid, "SIGKILL"); } catch { /* group is gone */ } }, KILL_GRACE_MS);
    return;
  }
  const k = spawn(cmd, args, { windowsHide: true, stdio: "ignore" });
  k.on("error", () => child.kill());
}
