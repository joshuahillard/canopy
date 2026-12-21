import { spawn } from "node:child_process";
import { platform } from "./platform.mjs";
import http2 from "node:http2";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Native Codex ThreadService schema: codex-rs/cloud-client/src/discovery.rs and activation_wire.rs.
export function protobufFields(buffer) {
  let offset = 0;
  const fields = [];
  const integer = () => {
    let value = 0, shift = 0, byte;
    do {
      if (offset >= buffer.length || shift > 49) throw new Error("Invalid Codex cloud response");
      byte = buffer[offset++]; value += (byte & 127) * 2 ** shift; shift += 7;
    } while (byte & 128);
    return value;
  };
  while (offset < buffer.length) {
    const tag = integer(), wire = tag & 7;
    let value;
    if (wire === 0) value = integer();
    else if (wire === 2) {
      const length = integer();
      if (offset + length > buffer.length) throw new Error("Invalid Codex cloud response");
      value = buffer.subarray(offset, offset += length);
    } else if (wire === 1 || wire === 5) {
      offset += wire === 1 ? 8 : 4;
      if (offset > buffer.length) throw new Error("Invalid Codex cloud response");
      continue;
    } else throw new Error("Invalid Codex cloud response");
    fields.push([tag >>> 3, value]);
  }
  return fields;
}

export function decodeCloudThreads(payload) {
  const list = protobufFields(payload).find(([tag]) => tag === 1)?.[1];
  if (!Buffer.isBuffer(list)) throw new Error("Invalid Codex cloud thread list");
  return protobufFields(list).filter(([tag]) => tag === 1).map(([, bytes]) => {
    const fields = new Map(protobufFields(bytes));
    const text = (tag) => fields.get(tag)?.toString();
    const status = fields.get(29);
    const kind = status ? protobufFields(status)[0]?.[0] : null;
    return { id: text(14), title: text(17) || text(21), created_at: fields.get(5) * 1000,
      status: kind === 4 ? "running" : kind === 3 ? "failed" : "unknown" };
  });
}

export function refreshCodexAuth(home) {
  return new Promise((resolve, reject) => {
    const binary = platform.cliDirs("codex").find((file) => fs.existsSync(file)) ?? "codex";
    const [file, args, options] = platform.runCommand(binary, ["app-server", "--stdio"]);
    const child = spawn(file, args, { ...options, env: { ...process.env, CODEX_HOME: home }, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    let buffer = "", settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true; clearTimeout(timer); child.kill();
      if (ok) resolve(); else reject(new Error("Codex sign-in refresh failed; sign in to Codex again"));
    };
    const timer = setTimeout(() => done(false), 20_000);
    const send = (message) => child.stdin.write(JSON.stringify(message) + "\n");
    child.on("error", () => done(false)); child.on("exit", () => done(false));
    child.stdin.on("error", () => done(false));
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      if (buffer.length > 1024 * 1024) return done(false);
      let end;
      while ((end = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
        let message; try { message = JSON.parse(line); } catch { continue; }
        if (message.id === 1) {
          if (message.error) return done(false);
          send({ method: "initialized" });
          send({ id: 2, method: "account/read", params: { refreshToken: true } });
        } else if (message.id === 2) done(!message.error);
      }
    });
    send({ id: 1, method: "initialize", params: { clientInfo: { name: "canopy", version: "1" } } });
  });
}

export async function listCodexCloud({ home = process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), connect = http2.connect, refreshAuth = refreshCodexAuth, retry = true } = {}) {
  let tokens;
  try { tokens = JSON.parse(fs.readFileSync(path.join(home, "auth.json"), "utf8")).tokens; } catch {}
  if (!tokens?.access_token || !tokens.account_id || !/^[\x21-\x7e]+$/.test(tokens.access_token) || !/^[\x21-\x7e]+$/.test(tokens.account_id)) throw new Error("Sign in to Codex with ChatGPT to read cloud tasks");
  return new Promise((resolve, reject) => {
    const client = connect("https://codex-cloud-backend.chatgpt.com");
    const fail = (message) => { clearTimeout(deadline); client.destroy(); reject(new Error(message)); };
    const deadline = setTimeout(() => fail("Codex cloud listing timed out"), 15_000);
    client.on("error", () => fail("Codex cloud connection failed"));
    let request;
    try { request = client.request({ ":method": "POST", ":path": "/oaiproto.codex_app_server_backend.ThreadService/ListThreads", "content-type": "application/grpc", te: "trailers", authorization: `Bearer ${tokens.access_token}`, "chatgpt-account-id": tokens.account_id }); }
    catch { fail("Codex cloud request could not be created"); return; }
    let status, grpcStatus, size = 0;
    const chunks = [];
    request.on("response", (headers) => { status = headers[":status"]; grpcStatus = headers["grpc-status"]; });
    request.on("trailers", (headers) => { grpcStatus = headers["grpc-status"]; });
    request.setTimeout(15_000, () => fail("Codex cloud listing timed out"));
    request.on("error", () => fail("Codex cloud listing failed"));
    request.on("data", (chunk) => { size += chunk.length; if (size > 8 * 1024 * 1024) fail("Codex cloud response too large"); else chunks.push(chunk); });
    request.on("end", async () => {
      clearTimeout(deadline);
      client.close();
      if (retry && (status === 401 || String(grpcStatus) === "16")) {
        try { await refreshAuth(home); } catch { return reject(new Error("Codex sign-in refresh failed; sign in to Codex again")); }
        try { resolve(await listCodexCloud({ home, connect, refreshAuth, retry: false })); } catch (error) { reject(error); }
        return;
      }
      if (status !== 200 || String(grpcStatus) !== "0") return reject(new Error(`Codex cloud listing rejected (HTTP ${status}, gRPC ${grpcStatus ?? "unknown"})`));
      try {
        const bytes = Buffer.concat(chunks);
        if (bytes.length < 5 || bytes[0] !== 0 || bytes.readUInt32BE(1) !== bytes.length - 5) throw new Error("Invalid Codex cloud response frame");
        resolve(decodeCloudThreads(bytes.subarray(5)));
      } catch (error) { reject(error); }
    });
    const body = Buffer.from([16, 20, 24, 1, 32, 2, 40, 0, 50, 0]);
    const header = Buffer.alloc(5); header.writeUInt32BE(body.length, 1);
    request.end(Buffer.concat([header, body]));
  });
}
