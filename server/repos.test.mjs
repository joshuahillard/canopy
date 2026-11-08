import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getRepos } from "./repos.mjs";

const SCRATCH = path.join(os.tmpdir(), "canopy-night", `repos-${process.pid}`);
after(() => fs.rmSync(SCRATCH, { recursive: true, force: true }));

function commit(dir, date, msg) {
  const env = { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
  execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false",
    "commit", "--allow-empty", "-q", "-m", msg], { env });
}

test("getRepos counts commits per local author day and dedupes folders", async () => {
  const repo = path.join(SCRATCH, "demo-repo");
  const sub = path.join(repo, "src");
  fs.mkdirSync(sub, { recursive: true });
  execFileSync("git", ["init", "-q", repo]);
  const d1 = new Date(2026, 9, 30, 10);
  const d2 = new Date(2026, 9, 31, 15);
  commit(repo, d1.toISOString(), "one");
  commit(repo, d2.toISOString(), "two");
  commit(repo, new Date(2026, 9, 31, 16).toISOString(), "three");

  const now = new Date(2026, 10, 1, 12).getTime();
  const res = await getRepos({ folders: [repo, sub, repo.toUpperCase(), path.join(SCRATCH, "missing"), SCRATCH], now });
  const demo = res.repos.filter((r) => r.name === "demo-repo");
  assert.equal(demo.length, 1);
  assert.deepEqual(demo[0].days, { "2026-10-30": 1, "2026-10-31": 2 });
  assert.equal(demo[0].total, 3);
  assert.ok(res.repos.length >= 2, "includes the repo holding the server");
  assert.deepEqual(res.repos.map((r) => r.total), res.repos.map((r) => r.total).sort((a, b) => b - a));
  assert.equal(await getRepos({ folders: [repo, sub, repo.toUpperCase(), path.join(SCRATCH, "missing"), SCRATCH], now }), res);

  const { getRepoDay } = await import("./repos.mjs");
  const day = await getRepoDay({ path: demo[0].path, day: "2026-10-31" });
  assert.deepEqual(day.commits.map((c) => c.subject).sort(), ["three", "two"]);
  assert.equal(day.commits.find((c) => c.subject === "two").time, "15:00");
});

test("getRepoDay lists one day's commits and refuses unknown repos and bad days", async () => {
  const { getRepoDay } = await import("./repos.mjs");
  assert.deepEqual((await getRepoDay({ path: "C:/nope", day: "2026-10-30" })).error, "unknown repo");
  assert.equal((await getRepoDay({ path: "x", day: "../../etc" })).error, "day must be YYYY-MM-DD");
  assert.equal((await getRepoDay({ path: "x", day: "2026-02-31" })).error, "no such day");
});

test("B067: a commit rebased long after its author date is listed on its author day", async () => {
  const { getRepoDay } = await import("./repos.mjs");
  const repo = path.join(SCRATCH, "rebased-repo");
  fs.mkdirSync(repo, { recursive: true });
  execFileSync("git", ["init", "-q", repo]);
  const env = { ...process.env, GIT_AUTHOR_DATE: new Date(2026, 9, 10, 9).toISOString(), GIT_COMMITTER_DATE: new Date(2026, 9, 28, 9).toISOString() };
  execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-q", "-m", "picked"], { env });
  const res = await getRepos({ folders: [repo], now: new Date(2026, 10, 1, 12).getTime() });
  const r = res.repos.find((x) => x.name === "rebased-repo");
  assert.deepEqual(r.days, { "2026-10-10": 1 });
  assert.deepEqual((await getRepoDay({ path: r.path, day: "2026-10-10" })).commits.map((c) => c.subject), ["picked"]);
});

test("getRepos does not cache a result whose git log failed", async () => {
  const repo = path.join(SCRATCH, "flaky-repo");
  fs.mkdirSync(repo, { recursive: true });
  execFileSync("git", ["init", "-q", repo]);
  const now = new Date(2026, 10, 1, 12).getTime();
  commit(repo, new Date(2026, 10, 1, 9).toISOString(), "one");
  const bad = path.join(repo, ".git", "refs", "heads", "bad");
  fs.writeFileSync(bad, "0000000000000000000000000000000000000001\n");
  const first = await getRepos({ folders: [repo], now });
  assert.equal(first.repos.find((r) => r.name === "flaky-repo").total, 0);
  fs.rmSync(bad);
  const cached = await getRepos({ folders: [repo], now: now + 5_000 });
  assert.equal(cached.repos.find((r) => r.name === "flaky-repo").total, 0);
  const second = await getRepos({ folders: [repo], now: now + 20_000 });
  assert.equal(second.repos.find((r) => r.name === "flaky-repo").total, 1);
});
