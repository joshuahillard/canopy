// Breeze: record the mic in the page, transcribe on this machine with whisper.cpp, then sort what was said into items.
import { spawn, execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { platform, killTree } from "./platform.mjs";
import { runClaude } from "./titles.mjs";

export const MODEL = {
  name: "ggml-large-v3-turbo-q5_0.bin",
  url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin",
  size: 574_041_195,
  sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
};
export const KINDS = ["task", "idea", "note", "question"];
const MAX_AUDIO = 64 * 1024 * 1024; // about 34 minutes of 16 kHz mono 16-bit audio
const WHISPER_MS = 10 * 60_000;

/** CANOPY_WHISPER_CLI, then whisper-cli inside the desktop bundle (resources/whisper), then a local build (build/whisper). */
export function findWhisper({ env = process.env, plat = platform, serverDir = import.meta.dirname, exists = fs.existsSync } = {}) {
  const exe = plat.win ? "whisper-cli.exe" : "whisper-cli";
  const tries = [env.CANOPY_WHISPER_CLI, path.join(serverDir, "..", "whisper", exe), path.join(serverDir, "..", "build", "whisper", exe)];
  return tries.find((f) => f && exists(f)) ?? null;
}

/** Vulkan devices whisper-cli printed on stderr. `integrated` is ggml's uma flag. */
export function vulkanDevices(stderr) {
  return [...stderr.matchAll(/ggml_vulkan: (\d+) = (.+?) \(.*?\| uma: (\d)/g)].map((m) => ({ index: Number(m[1]), name: m[2].trim(), integrated: m[3] === "1" }));
}

/** The GGML_VK_VISIBLE_DEVICES value that keeps whisper on a dedicated GPU, or null when there is nothing to choose. */
export function pickGpu(devices) {
  const dedicated = devices.find((d) => !d.integrated);
  return dedicated && devices.length > 1 ? String(dedicated.index) : null;
}

/** Windows privacy switches for the mic: "blocked" when any of them is off, else "allowed". Other OSes ask in the page. */
export function micFromRegistry(outputs) {
  return outputs.some((o) => /\bValue\s+REG_SZ\s+Deny\b/i.test(o)) ? "blocked" : "allowed";
}
const MIC_KEYS = [
  "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone",
  "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone",
  "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged",
];
const regQuery = (key) => new Promise((resolve) => execFile("reg.exe", ["query", key, "/v", "Value"], { windowsHide: true }, (err, out) => resolve(err ? "" : out)));
export const readMic = async (plat = platform, query = regQuery) => plat.win ? micFromRegistry(await Promise.all(MIC_KEYS.map(query))) : "unknown";

const MIC_SETTINGS = { windows: "ms-settings:privacy-microphone", mac: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone" };
const openUrlNow = (plat, target) => {
  const [cmd, args] = plat.openUrlCommand(target);
  spawn(cmd, args, { windowsHide: true, stdio: "ignore", detached: !plat.win }).on("error", () => {}).unref();
};

/** The last few typed messages and replies of a chat's transcript, oldest first. */
export function chatHistory(log, max = 6) {
  return log.filter((e) => (e.type === "user" || e.type === "assistant_text") && e.text?.trim())
    .slice(-max).map((e) => ({ role: e.type === "user" ? "you" : "agent", text: e.text.trim(), ts: e.ts }));
}

/** Pulls the items out of the model's reply. Throws when there are none. */
export function parseItems(reply) {
  const s = reply.indexOf("{");
  const e = reply.lastIndexOf("}");
  if (s < 0 || e < s) throw new Error("no JSON in the reply");
  const items = (JSON.parse(reply.slice(s, e + 1)).items ?? [])
    .filter((i) => i && typeof i.text === "string" && i.text.trim())
    .map((i) => ({ kind: KINDS.includes(i.kind) ? i.kind : "note", text: i.text.trim() }));
  if (!items.length) throw new Error("no items in the reply");
  return items;
}

export const sortPrompt = (transcript) => `Sort this spoken note into separate items. Reply with JSON only, in this shape:
{"items":[{"kind":"task","text":"..."}]}
kind is one of: task (something to do), idea, note (a fact or update), question.
Make one item per separate thing said, as a short plain sentence close to the speaker's words. Keep names, dates, times and amounts. Leave out filler.

Transcript:
${transcript}`;

/** Runs whisper-cli and returns { text, stderr }. */
export function transcribe({ bin, model, wav, env = process.env, threads = Math.min(8, os.availableParallelism()), timeoutMs = WHISPER_MS }) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ["-m", model, "-f", wav, "-t", String(threads), "-np", "-nt"], { windowsHide: true, env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    let out = "";
    let err = "";
    const timer = setTimeout(() => { killTree(child); reject(new Error("transcription timed out")); }, timeoutMs);
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`whisper-cli exited ${code}: ${err.trim().split("\n").pop()}`));
      resolve({ text: out, stderr: err });
    });
  });
}

/** Seconds of audio in a 16-bit PCM WAV. */
export function wavSeconds(buf) {
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") throw Object.assign(new Error("not a WAV file"), { status: 400 });
  const rate = buf.readUInt32LE(24);
  const bytesPerSec = buf.readUInt32LE(28);
  if (!rate || !bytesPerSec) throw Object.assign(new Error("bad WAV header"), { status: 400 });
  return (buf.length - 44) / bytesPerSec;
}

export function createBreeze({
  plat = platform, dir = plat.dataPath("breeze"), bin = () => findWhisper({ plat }), mic = () => readMic(plat),
  run = transcribe, sort = (prompt) => runClaude(prompt, { model: "haiku", timeoutMs: 90_000 }), fetchImpl = fetch, now = Date.now,
  env = process.env, model = MODEL, openUrl = openUrlNow,
} = {}) {
  const modelFile = path.join(dir, model.name);
  const entriesFile = path.join(dir, "entries.json");
  // Read on first use, so a server that never opens Breeze never touches its folder.
  let entries = null;
  const list = () => {
    if (entries) return entries;
    try { entries = JSON.parse(fs.readFileSync(entriesFile, "utf8")).entries ?? []; } catch { entries = []; }
    // An entry left mid-sort by a restart gets a retry button instead of a spinner that never ends.
    for (const e of entries) if (e.items === null && !e.sortError) e.sortError = "Sorting stopped when Canopy restarted.";
    return entries;
  };
  let download = null; // { got, total, error }
  let gpu; // undefined until the first run shows the devices
  let busy = false;
  let micState = null; // read on first load and when the page asks again (window focus), not on every poll

  const save = () => {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${entriesFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ entries }, null, 1));
    fs.renameSync(tmp, entriesFile);
  };
  const fail = (status, message) => Object.assign(new Error(message), { status });

  async function status(freshMic = false) {
    if (freshMic || micState === null) micState = await mic();
    const have = fs.existsSync(modelFile);
    return {
      os: plat.win ? "windows" : plat.mac ? "mac" : "other",
      engine: { ready: !!bin() },
      model: { name: model.name, size: model.size, ready: have && !download, download, folder: dir },
      mic: micState,
      busy,
      entries: list(),
    };
  }

  function startDownload() {
    if (download && !download.error) return;
    if (fs.existsSync(modelFile)) return;
    download = { got: 0, total: model.size, error: null };
    const part = `${modelFile}.part`;
    let out;
    void (async () => {
      try {
        fs.mkdirSync(dir, { recursive: true });
        const res = await fetchImpl(model.url);
        if (!res.ok || !res.body) throw new Error(`download failed: HTTP ${res.status}`);
        const hash = crypto.createHash("sha256");
        out = fs.createWriteStream(part);
        for await (const chunk of res.body) {
          hash.update(chunk);
          download.got += chunk.length;
          if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
        }
        await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
        if (download.got !== model.size || hash.digest("hex") !== model.sha256) throw new Error("the downloaded model did not match; try again");
        fs.renameSync(part, modelFile);
        download = null;
      } catch (e) {
        if (out && !out.closed) await new Promise((r) => out.destroy().once("close", r));
        fs.rmSync(part, { force: true });
        download = { got: 0, total: model.size, error: e.message };
      }
    })();
  }

  function removeModel() {
    if (download && !download.error) throw fail(409, "the model is downloading");
    if (busy) throw fail(409, "a recording is being transcribed");
    fs.rmSync(modelFile, { force: true });
    download = null;
  }

  async function sortEntry(entry) {
    entry.items = null;
    entry.sortError = null;
    save();
    try {
      entry.items = entry.transcript ? parseItems(await sort(sortPrompt(entry.transcript))) : [];
    } catch (e) {
      entry.sortError = /ENOENT|not found|not recognized/i.test(e.message) ? "Sorting needs the Claude CLI on this machine." : `Sorting failed: ${e.message}`;
    }
    save();
  }

  async function record(buf) {
    if (busy) throw fail(409, "a recording is already being transcribed");
    const whisper = bin();
    if (!whisper) throw fail(503, "whisper-cli is not installed with this build of Canopy");
    if (!fs.existsSync(modelFile)) throw fail(409, "download the speech model first");
    const seconds = wavSeconds(buf);
    busy = true;
    const wav = path.join(os.tmpdir(), `canopy-breeze-${crypto.randomUUID()}.wav`);
    try {
      fs.writeFileSync(wav, buf);
      const started = now();
      const go = () => run({ bin: whisper, model: modelFile, wav, env: gpu ? { ...env, GGML_VK_VISIBLE_DEVICES: gpu } : env });
      let { text, stderr } = await go();
      if (gpu === undefined) {
        // whisper uses Vulkan device 0. When that is integrated graphics and a dedicated GPU exists, pin it and run again.
        gpu = pickGpu(vulkanDevices(stderr));
        if (gpu && gpu !== "0") ({ text } = await go());
      }
      const entry = { id: crypto.randomUUID(), at: new Date(started).toISOString(), seconds: Math.round(seconds * 10) / 10, tookMs: now() - started, transcript: text.replace(/\s+/g, " ").trim(), items: null, sortError: null };
      list().unshift(entry);
      void sortEntry(entry);
      return entry;
    } finally {
      busy = false;
      fs.rmSync(wav, { force: true });
    }
  }

  function readAudio(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      // Past the cap, keep reading and dropping the body so the 413 reply reaches the page.
      req.on("data", (c) => {
        size += c.length;
        if (size <= MAX_AUDIO) chunks.push(c);
      });
      req.on("end", () => (size > MAX_AUDIO ? reject(fail(413, "the recording is too long (over 30 minutes)")) : resolve(Buffer.concat(chunks))));
      req.on("error", reject);
    });
  }

  return {
    status, startDownload, removeModel, record, sortEntry,
    handle(req, res, url, { json, readBody, device, sessions }) {
      const m = /^\/api\/breeze(?:\/(model|entries|mic-settings|chats)(?:\/([\w-]+)(?:\/(sort|items)(?:\/(\d+))?)?)?)?$/.exec(url.pathname);
      if (!m) return false;
      const [, what, id, action, n] = m;
      const reply = (code, fn) => Promise.resolve().then(fn).then((v) => json(res, code, v ?? { ok: true }), (err) => json(res, err.status ?? 500, { error: err.message }));
      const find = () => list().find((e) => e.id === id) ?? (() => { throw fail(404, "no such recording"); })();
      const M = req.method;
      if (!what && M === "GET") reply(200, () => status(url.searchParams.has("mic")));
      else if (what === "mic-settings" && M === "POST") reply(200, () => {
        if (device !== "local") throw fail(403, "open the microphone settings on the computer running Canopy");
        const target = MIC_SETTINGS[plat.os];
        if (!target) throw fail(404, "no microphone settings page on this system");
        openUrl(plat, target);
      });
      else if (what === "model" && M === "POST") reply(202, startDownload);
      else if (what === "model" && M === "DELETE") reply(200, removeModel);
      else if (what === "entries" && !id && M === "POST") reply(201, async () => record(await readAudio(req)));
      else if (what === "entries" && id && !action && M === "DELETE") reply(200, () => { find(); entries = list().filter((e) => e.id !== id); save(); });
      else if (what === "entries" && id && action === "sort" && M === "POST") reply(202, () => { void sortEntry(find()); });
      else if (what === "entries" && id && action === "items" && n && M === "PATCH") readBody(req, res, (b) => reply(200, () => {
        const item = find().items?.[Number(n)] ?? (() => { throw fail(404, "no such item"); })();
        for (const k of ["chat", "card"]) if (typeof b[k] === "string") item[k] = b[k];
        save();
        return item;
      }));
      else if (what === "chats" && M === "GET") reply(200, () => ({
        chats: (url.searchParams.get("ids") ?? "").split(",").filter(Boolean).slice(0, 50).map((cid) => {
          if (!sessions?.has(cid)) return { id: cid, missing: true };
          const session = sessions.info(cid);
          return { id: cid, title: session.title ?? null, status: session.status, messages: chatHistory(sessions.transcript(cid)) };
        }),
      }));
      else return false;
      return true;
    },
  };
}
