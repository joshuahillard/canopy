import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { foremanAccounts, foremanAccount, foremanFile } from "./foremanAccounts.mjs";

let tmp, root, env;
const w = (p, t) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); };

before(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "foreman-acct-")));
  root = path.join(tmp, "Customers");
  env = { FOREMAN_HOME: path.join(tmp, "home") };
  w(path.join(env.FOREMAN_HOME, "workspaces.json"), JSON.stringify({ workspaces: [{ root }] }));
  w(path.join(root, "Northwind", "task.md"), `# Northwind work

## northwind:<work-item-slug>

\`\`\`
## northwind:fenced
\`\`\`

<!--
## northwind:commented
-->

## northwind:renewal

**Status:** Open
**Tracker:** https://example.com/NW-1

### Confirmed facts

- See [the ticket](https://example.com/NW-1) and [docs](https://example.com/docs).

### Next action

- Call the admin

## northwind:sso

**Status:** Blocked by customer
**Tracker:** none

### Next action

Wait for the IdP

## northwind:old

**Status:** Closed
`);
  w(path.join(root, "Northwind", "tests.md"), "# Tests\n\n```json foreman-tests\n{\"customer\":\"Northwind\",\"suites\":[{\"name\":\"Login\"},\"Refunds\"]}\n```\n");
  w(path.join(root, "Northwind", "evidence", "run-1.json"), "{}");
  w(path.join(root, "Northwind", "test-sheet.csv"), "a,b\n");
  w(path.join(root, "Northwind", ".secret.md"), "hidden");
  w(path.join(root, "Globex", "task.md"), "# Globex\n");
  w(path.join(root, "Acme Health", "task.md"), "# Acme\n\n## acme:one\n\n**Status:** Open\n");
  w(path.join(root, "NoTask", "readme.md"), "x");
  w(path.join(tmp, "outside.md"), "outside");
  // Windows without Developer Mode refuses file links; link.md is then missing, which foremanFile also refuses.
  try { fs.symlinkSync(path.join(tmp, "outside.md"), path.join(root, "Northwind", "link.md")); } catch (e) { if (e.code !== "EPERM") throw e; }
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("foremanAccounts lists accounts with counts, sorted, and keeps the old shape", () => {
  const r = foremanAccounts(root, env);
  assert.equal(r.workspace, true);
  assert.deepEqual(r.accounts.map((a) => a.key), ["Acme Health", "Globex", "Northwind"]);
  const nw = r.accounts.find((a) => a.key === "Northwind");
  assert.deepEqual([nw.folder, nw.open, nw.blocked], [path.join(root, "Northwind"), 2, 1]);
  assert.match(nw.updated, /^\d{4}-\d\d-\d\dT/);
  assert.deepEqual(foremanAccounts(tmp, env), { workspace: false });
});

test("foremanAccount parses work, sections, tests, files and links", () => {
  const a = foremanAccount(path.join(root, "Northwind"), env);
  assert.deepEqual(a.work.map((x) => [x.id, x.status, x.tracker, x.nextAction]), [
    ["northwind:renewal", "Open", "https://example.com/NW-1", "Call the admin"],
    ["northwind:sso", "Blocked by customer", null, "Wait for the IdP"],
    ["northwind:old", "Closed", null, ""],
  ]);
  assert.ok(!a.sections.some((s) => /fenced|commented/.test(s.heading)));
  assert.equal(a.sections[0].line, 1);
  assert.deepEqual(a.tests.suites, [{ name: "Login" }, { name: "Refunds" }]);
  assert.deepEqual(a.tests.receipts.map((r) => r.path), ["evidence/run-1.json"]);
  assert.equal(a.tests.sheet, true);
  assert.ok(!a.files.some((f) => f.path.startsWith(".")));
  assert.deepEqual(a.links.map((l) => l.url), ["https://example.com/NW-1", "https://example.com/docs"]);
});

test("foremanAccount is null outside a registered root or without task.md", () => {
  assert.equal(foremanAccount(path.join(root, "NoTask"), env), null);
  assert.equal(foremanAccount(root, env), null);
  assert.equal(foremanAccount(tmp, env), null);
});

test("foremanFile reads text and refuses unsafe paths", () => {
  const f = path.join(root, "Northwind");
  assert.equal(foremanFile(f, "tests.md", env).truncated, false);
  assert.match(foremanFile(f, "evidence/run-1.json", env).text, /\{\}/);
  for (const bad of ["../Globex/task.md", "/etc/passwd", ".secret.md", "link.md", "evidence", "nope.md", "a.png", ""]) assert.equal(foremanFile(f, bad, env), null, bad);
  assert.equal(foremanFile(path.join(root, "NoTask"), "readme.md", env), null);
  w(path.join(f, "big.txt"), "x".repeat(300 * 1024));
  const big = foremanFile(f, "big.txt", env);
  assert.equal(big.text.length, 200 * 1024);
  assert.equal(big.truncated, true);
});
