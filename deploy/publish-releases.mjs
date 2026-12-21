// Copies a finished release from the private code repo to the public releases repo, so installs and updates need no GitHub sign-in.
// Run after the desktop build for a tag has published: node deploy/publish-releases.mjs 0.2.1
// --platform <key> mirrors a release that has one platform so far; a later run adds the rest with --clobber.
// Needs gh signed in with access to both repos, or SOURCE_GH_TOKEN for the code repo and GH_TOKEN for the releases repo. Works on Windows and macOS.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE = process.env.CANOPY_SOURCE_REPO || "joshuahillard/canopy";
const TARGET = process.env.CANOPY_UPDATE_REPO || "joshuahillard/canopy-releases";
const version = (process.argv[2] || "").replace(/^v/, "");
const pi = process.argv.indexOf("--platform");
const platform = pi > 0 ? ["--platform", process.argv[pi + 1]] : [];
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("usage: node deploy/publish-releases.mjs <version>");
  process.exit(1);
}
const tag = `v${version}`;
const here = path.dirname(fileURLToPath(import.meta.url));
const notes = path.join(here, "..", "release-notes", `${version}.md`);
const check = (...extra) => execFileSync(process.execPath, [path.join(here, "check-release.mjs"), version, ...extra], { stdio: "inherit" });
check();

const gh = (...args) => execFileSync("gh", args, { stdio: ["ignore", "pipe", "inherit"] }).toString();
const sourceEnv = process.env.SOURCE_GH_TOKEN ? { ...process.env, GH_TOKEN: process.env.SOURCE_GH_TOKEN } : process.env;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-publish-"));
try {
  execFileSync("gh", ["release", "download", tag, "-R", SOURCE, "-D", dir], { stdio: ["ignore", "pipe", "inherit"], env: sourceEnv });
  // latest.json points the updater at asset URLs; point them at the public repo. Signatures cover file contents, so they stay valid.
  const latest = path.join(dir, "latest.json");
  check("--latest", latest, ...platform);
  fs.writeFileSync(latest, fs.readFileSync(latest, "utf8").replaceAll(`github.com/${SOURCE}/`, `github.com/${TARGET}/`));
  const files = fs.readdirSync(dir).map((f) => path.join(dir, f));
  let exists = true;
  try { gh("release", "view", tag, "-R", TARGET); } catch { exists = false; }
  if (exists) gh("release", "upload", tag, "-R", TARGET, "--clobber", ...files);
  else gh("release", "create", tag, "-R", TARGET, "--title", `Canopy ${tag}`, "--notes-file", notes, "--latest", ...files);
  console.log(`Published ${tag} to ${TARGET} (${files.length} files).`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
