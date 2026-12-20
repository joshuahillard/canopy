import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { foremanSkills, noteInit } from "./foremanSkills.mjs";

let tmp, prev;
const w = (p, t) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); };
const skill = (d, name, desc) => w(path.join(d, "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: "${desc}"\n---\nbody`);

before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "foreman-skills-"));
  prev = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = tmp;
  skill(tmp, "ceops-ticket", "File a ticket");
  skill(tmp, "humanizer", "Edit prose");
  w(path.join(tmp, "commands", "review.md"), "---\ndescription: Review a diff\n---\n");
  const live = path.join(tmp, "plugins", "cache", "foreman", "0.1");
  const stale = path.join(tmp, "plugins", "cache", "other", "0.0");
  skill(live, "intake-request", "Intake");
  skill(stale, "ghost", "Not installed");
  w(path.join(tmp, "plugins", "installed_plugins.json"), JSON.stringify({ plugins: { "foreman@m": [{ installPath: live }] } }));
});
after(() => { process.env.CLAUDE_CONFIG_DIR = prev ?? ""; if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR; fs.rmSync(tmp, { recursive: true, force: true }); });

test("foremanSkills scans skills, commands and installed plugins only", () => {
  const by = Object.fromEntries(foremanSkills().skills.map((s) => [s.name, s]));
  assert.deepEqual(by["humanizer"], { name: "humanizer", description: "Edit prose", group: "Skills" });
  assert.equal(by["ceops-ticket"].group, "Foreman");
  assert.deepEqual([by["review"].group, by["review"].description], ["Commands", "Review a diff"]);
  assert.equal(by["foreman:intake-request"].group, "Foreman");
  assert.ok(!Object.keys(by).some((n) => n.includes("ghost")));
});

test("noteInit merges names from the last init record", () => {
  noteInit({ type: "assistant_text" });
  noteInit({ type: "init", skills: ["humanizer", "vercel:deploy"], slashCommands: ["compact"] });
  const names = foremanSkills().skills.map((s) => s.name);
  assert.ok(names.includes("vercel:deploy") && names.includes("compact"));
  assert.equal(names.filter((n) => n === "humanizer").length, 1);
});
