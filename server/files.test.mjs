import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createFileLister, rankFiles } from "./files.mjs";

test("rank: name prefix, then name, then path, then letters in order", () => {
  const files = ["src/components/Button.tsx", "src/app.ts", "docs/apple.md", "src/ui/buttons.css", "server/sapp.mjs"];
  assert.deepEqual(rankFiles(files, "app"), ["src/app.ts", "docs/apple.md", "server/sapp.mjs"]);
  assert.deepEqual(rankFiles(files, "btn").slice(0, 2), ["src/ui/buttons.css", "src/components/Button.tsx"]);
  assert.equal(rankFiles(files, "").length, 5);
});

test("lister falls back to a walk that skips node_modules and caches per folder", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-files-"));
  fs.mkdirSync(path.join(dir, "src"));
  fs.mkdirSync(path.join(dir, "node_modules", "x"), { recursive: true });
  fs.writeFileSync(path.join(dir, "src", "a.ts"), "");
  fs.writeFileSync(path.join(dir, "node_modules", "x", "b.js"), "");
  let t = 0;
  let runs = 0;
  const list = createFileLister({ run: async () => { runs++; throw new Error("fatal: not a git repository (or any of the parent directories): .git"); }, now: () => t });
  assert.deepEqual(await list(dir), ["src/a.ts"]);
  await list(dir);
  assert.equal(runs, 1);
  t = 31_000;
  await list(dir);
  assert.equal(runs, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("other git failures list nothing instead of walking past .gitignore", async () => {
  let walked = false;
  const list = createFileLister({ run: async () => { throw new Error("detected dubious ownership in repository"); }, walk: async () => { walked = true; return ["secret.env"]; } });
  assert.deepEqual(await list("C:/x"), []);
  assert.equal(walked, false);
});

test("the folder cache stays bounded", async () => {
  let runs = 0;
  const list = createFileLister({ run: async (cwd) => { runs++; return [cwd]; }, now: () => 0 });
  for (let i = 0; i < 30; i++) await list(`/r${i}`);
  await list("/r29");
  assert.equal(runs, 30, "a recent folder stays cached");
  await list("/r0");
  assert.equal(runs, 31, "the oldest folder was evicted");
});
