import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeAtomic } from "./jsonFile.mjs";

test("writeAtomic with expectVersion on a missing file returns false and leaves no temp file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jsonfile-"));
  try {
    assert.equal(writeAtomic(path.join(dir, "gone.json"), "{}", "abc"), false);
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
