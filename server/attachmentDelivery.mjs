import fs from "node:fs";
import { userMessage } from "./claudeAdapter.mjs";
import { isImageMime } from "./attachments.mjs";

const CLAUDE_IMAGE_MAX = 5 * 1024 * 1024;
const NO_TEXT = "The user sent files without a message. Use the conversation context to decide what to do with them.";

export function buildWirePrompt(text, files) {
  const body = (text || "").trim();
  if (!files.length) return body;
  const lines = files.map((f) => f.abs || f.file);
  const block = `Attached files:\n${lines.map((p) => `- ${p}`).join("\n")}`;
  if (!body) return block;
  return `${body}\n\n${block}`;
}

export const wirePrompt = buildWirePrompt;

export function displayText(text, hasAttachments) {
  const body = (text || "").trim();
  if (body) return body;
  return hasAttachments ? "" : body;
}

export function engineText(text, hasAttachments) {
  const body = (text || "").trim();
  if (body) return body;
  return hasAttachments ? NO_TEXT : body;
}

export function buildClaudeUserMessage(text, resolved) {
  const prompt = engineText(text, resolved.length > 0);
  const images = [];
  const paths = [];
  for (const f of resolved) {
    if (f.kind === "image" && f.size <= CLAUDE_IMAGE_MAX && isImageMime(f.mime)) {
      const data = fs.readFileSync(f.abs);
      const media = f.mime === "image/jpeg" ? "image/jpeg" : f.mime;
      images.push({ type: "image", source: { type: "base64", media_type: media, data: data.toString("base64") } });
    } else paths.push(f);
  }
  const lineText = paths.length ? buildWirePrompt(prompt, paths) : prompt;
  return userMessage(lineText, images);
}

export const claudeBlocks = buildClaudeUserMessage;

export function codexStdinPrompt(text, resolved) {
  const prompt = engineText(text, resolved.length > 0);
  const files = resolved.filter((f) => f.kind !== "image" || !isImageMime(f.mime));
  return buildWirePrompt(prompt, files);
}

export function codexImagePaths(resolved) {
  return resolved.filter((f) => f.kind === "image" && isImageMime(f.mime)).map((f) => f.abs);
}

export const codexPrompt = codexStdinPrompt;
export const codexImages = codexImagePaths;

export function cursorStdinPrompt(text, resolved) {
  return buildWirePrompt(engineText(text, resolved.length > 0), resolved);
}

export const cursorPrompt = cursorStdinPrompt;
