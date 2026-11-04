import { test } from "node:test";
import assert from "node:assert/strict";
import { makePlatform } from "../platform.mjs";
import { defaultCtx } from "./cli.mjs";
import github from "./github/index.mjs";

const mac = makePlatform({ platform: "darwin", home: "/Users/x", env: {} });
const pr = (n, state, at, extra = {}) => ({ number: n, title: `pr${n}`, url: `https://github.com/o/r/pull/${n}`, state, repository: { nameWithOwner: "o/r" }, author: { login: "ana" }, assignees: [{ login: "bo" }], updatedAt: at, isDraft: false, ...extra });
const issue = (n, state, at) => ({ number: n, title: `i${n}`, url: `https://github.com/o/r/issues/${n}`, state, repository: { nameWithOwner: "o/r" }, author: { login: "ana" }, assignees: [], updatedAt: at });

function setup(data) {
  const calls = [];
  const run = async (file, args) => {
    calls.push([file, ...args]);
    if (file === "/bin/sh") return { code: 0, stdout: "gh\n", stderr: "" };
    const want = args[args.indexOf("--state") + 1];
    const out = (args[1] === "issues" ? data.issues : args.includes("--merged") ? data.merged : data.prs).filter((p) => !args.includes("--state") || p.state === want);
    return { code: 0, stdout: JSON.stringify(out), stderr: "" };
  };
  return { ctx: defaultCtx({ platform: mac, run, auth: async () => {} }), calls };
}
const data = {
  prs: [pr(1, "open", "2026-01-01T00:00:00Z", { isDraft: true }), pr(2, "closed", "2026-01-03T00:00:00Z"), pr(3, "closed", "2026-01-04T00:00:00Z")],
  merged: [pr(3, "closed", "2026-01-04T00:00:00Z")],
  issues: [issue(9, "open", "2026-01-02T00:00:00Z")],
};

test("items maps prs and issues, newest first, open by default", async () => {
  const { ctx, calls } = setup(data);
  const { items } = await github.actions.items.run(ctx, {});
  assert.deepEqual(items.map((i) => i.number), [9, 1]);
  assert.deepEqual(items[1], { id: "https://github.com/o/r/pull/1", kind: "pr", repo: "o/r", number: 1, title: "pr1", url: "https://github.com/o/r/pull/1", state: "open", author: "ana", assignees: ["bo"], at: "2026-01-01T00:00:00Z", draft: true });
  assert.equal("draft" in items[0], false);
  const gh = calls.filter((c) => c[0] === "gh");
  assert.equal(gh.length, 2);
  assert.ok(gh.every((c) => c.includes("--involves=@me") && c.includes("--limit") && c.includes("50") && c.includes("open")));
  assert.ok(!gh.find((c) => c[2] === "issues").join(",").includes("isDraft"));
});

test("closed drops merged prs, merged lists only merged, all marks merged", async () => {
  const closed = (await github.actions.items.run(setup(data).ctx, { state: "closed" })).items;
  assert.deepEqual(closed.map((i) => [i.number, i.state]), [[2, "closed"]]);
  const m = setup(data);
  const merged = (await github.actions.items.run(m.ctx, { state: "merged" })).items;
  assert.deepEqual(merged.map((i) => [i.number, i.state]), [[3, "merged"]]);
  assert.equal(m.calls.filter((c) => c[0] === "gh").length, 1);
  const all = (await github.actions.items.run(setup(data).ctx, { state: "all" })).items;
  assert.deepEqual(all.map((i) => [i.number, i.state]), [[3, "merged"], [2, "closed"], [9, "open"], [1, "open"]]);
  await assert.rejects(github.actions.items.run(setup(data).ctx, { state: "x" }), /state must be/);
});

test("items reports gh errors", async () => {
  const run = async (file) => (file === "/bin/sh" ? { code: 0, stdout: "gh\n", stderr: "" } : { code: 1, stdout: "", stderr: "x\nnot logged in" });
  await assert.rejects(github.actions.items.run(defaultCtx({ platform: mac, run, auth: async () => {} }), {}), /not logged in/);
});

test("inbox items carry repo and kind", async () => {
  const note = (id, type, url) => ({ id, subject: { title: "t", type, url }, repository: { full_name: "o/r" }, reason: "mention", updated_at: "2026-01-01T00:00:00Z", unread: true });
  const body = [note("1", "PullRequest", "https://api.github.com/repos/o/r/pulls/5"), note("2", "Issue", "https://api.github.com/repos/o/r/issues/6"), note("3", "Release", null)];
  const run = async (file) => (file === "/bin/sh" ? { code: 0, stdout: "gh\n", stderr: "" } : { code: 0, stdout: JSON.stringify(body), stderr: "" });
  const { items } = await github.actions.inbox.run(defaultCtx({ platform: mac, run, auth: async () => {} }));
  assert.deepEqual(items.map((i) => [i.repo, i.kind]), [["o/r", "pr"], ["o/r", "issue"], ["o/r", "other"]]);
  assert.equal(items[0].url, "https://github.com/o/r/pull/5");
});
