// Release gate: node deploy/check-release.mjs <version> [--latest <path to latest.json>] [--platform <key>]
// --platform checks one updater platform instead of both, for the macOS-first publish.
// Fails with every problem listed when the version, notes or updater manifest do not line up.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const version = (args[0] || "").replace(/^v/, "");
const li = args.indexOf("--latest");
const latestPath = li > 0 ? args[li + 1] : null;
const pi = args.indexOf("--platform");
const platforms = pi > 0 ? [args[pi + 1]] : ["windows-x86_64", "darwin-aarch64"];
const problems = [];
if (!/^\d+\.\d+\.\d+$/.test(version)) problems.push(`Bad version "${args[0] || ""}". Usage: check-release.mjs <version> [--latest <path>] [--platform <key>]`);
else {
  const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
  try {
    const v = JSON.parse(read("src-tauri/tauri.conf.json")).version;
    if (v !== version) problems.push(`src-tauri/tauri.conf.json version is ${v}, expected ${version}`);
  } catch (e) { problems.push(`Cannot read src-tauri/tauri.conf.json: ${e.message}`); }
  try {
    const v = read("src-tauri/Cargo.toml").match(/\[package\][^[]*?^version\s*=\s*"([^"]+)"/ms)?.[1];
    if (v !== version) problems.push(`src-tauri/Cargo.toml version is ${v}, expected ${version}`);
  } catch (e) { problems.push(`Cannot read src-tauri/Cargo.toml: ${e.message}`); }
  const notes = path.join(root, "release-notes", `${version}.md`);
  if (!fs.existsSync(notes) || fs.statSync(notes).size === 0) problems.push(`release-notes/${version}.md is missing or empty`);
  if (li > 0) {
    try {
      const j = JSON.parse(fs.readFileSync(latestPath, "utf8"));
      if (j.version !== version) problems.push(`latest.json version is ${j.version}, expected ${version}`);
      for (const k of platforms) if (!j.platforms?.[k]) problems.push(`latest.json is missing platform ${k}`);
    } catch (e) { problems.push(`Cannot read latest.json (${latestPath}): ${e.message}`); }
  }
}
if (problems.length) {
  for (const p of problems) console.error(`release check: ${p}`);
  process.exit(1);
}
console.log(`release check ok ${version}`);
