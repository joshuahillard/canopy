import { test } from "node:test";
import assert from "node:assert/strict";
import { makePlatform } from "../platform.mjs";
import { defaultCtx } from "./cli.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import github, { clonedRepos } from "./github/index.mjs";
import { createConnectors } from "./index.mjs";

const store = new Map();
const secrets = {
  get: async (s, a) => store.get(`${s}/${a}`) ?? null,
  set: async (s, a, v) => void store.set(`${s}/${a}`, v),
  remove: async (s, a) => store.delete(`${s}/${a}`),
};

function route(status, search) {
  return async (file, args) => {
    if (file === "/bin/sh") return { code: 0, stdout: "gh\n", stderr: "" };
    if (args[0] === "auth" && args[1] === "status") return status;
    if (args[0] === "search") return search;
    return { code: 0, stdout: "[]", stderr: "" };
  };
}

const mac = makePlatform({ platform: "darwin", home: "/Users/x", env: {} });
const lbl = [{ name: "bug", color: "d73a4a" }];
const pr = (n, state, at, extra = {}) => ({ number: n, title: `pr${n}`, url: `https://github.com/o/r/pull/${n}`, state, repository: { nameWithOwner: "o/r" }, author: { login: "ana" }, assignees: [{ login: "bo" }], labels: lbl, updatedAt: at, isDraft: false, ...extra });
const issue = (n, state, at) => ({ number: n, title: `i${n}`, url: `https://github.com/o/r/issues/${n}`, state, repository: { nameWithOwner: "o/r" }, author: { login: "ana" }, assignees: [], updatedAt: at });

function setup(data, view = {}) {
  const calls = [];
  const run = async (file, args) => {
    calls.push([file, ...args]);
    if (file === "/bin/sh") return { code: 0, stdout: "gh\n", stderr: "" };
    if (args[0] === "auth" && args[1] === "status") return { code: 0, stdout: "Logged in to github.com account me\n", stderr: "" };
    if (args[0] !== "search") return { code: 0, stdout: JSON.stringify(view), stderr: "" };
    const want = args[args.indexOf("--state") + 1];
    const out = (args[1] === "issues" ? data.issues : args.includes("--merged") ? data.merged : data.prs).filter((p) => !args.includes("--state") || p.state === want);
    return { code: 0, stdout: JSON.stringify(out), stderr: "" };
  };
  return { ctx: defaultCtx({ platform: mac, run, auth: async () => {} }), calls, gh: () => calls.filter((c) => c[0] === "gh") };
}
const data = {
  prs: [pr(1, "open", "2026-01-01T00:00:00Z", { isDraft: true }), pr(2, "closed", "2026-01-03T00:00:00Z"), pr(3, "closed", "2026-01-04T00:00:00Z")],
  merged: [pr(3, "closed", "2026-01-04T00:00:00Z")],
  issues: [issue(9, "open", "2026-01-02T00:00:00Z")],
};

test("items returns the shared InboxItem shape, newest first, open by default", async () => {
  const s = setup(data);
  const { items } = await github.actions.items.run(s.ctx, {});
  assert.deepEqual(items.map((i) => i.number), [9, 1]);
  assert.deepEqual(items[1], { provider: "github", kind: "pr", id: "https://github.com/o/r/pull/1", number: 1, title: "pr1", url: "https://github.com/o/r/pull/1", state: "open", updatedAt: "2026-01-01T00:00:00Z", labels: lbl, assignees: [{ login: "bo" }], draft: true, repo: "o/r", author: "ana" });
  assert.deepEqual([items[0].draft, items[0].labels, items[0].kind], [false, [], "issue"]);
  const search = s.gh().filter((c) => c.includes("search"));
  assert.equal(search.length, 2);
  assert.ok(search.every((c) => c.includes("--involves=@me") && !c.some((a) => a.startsWith("--assignee")) && c.includes("open")));
  assert.ok(!search.find((c) => c[2] === "issues").join(",").includes("isDraft"));
});

test("all detects merged prs and keeps closed ones", async () => {
  const s = setup(data);
  const { items } = await github.actions.items.run(s.ctx, { state: "all" });
  assert.deepEqual(items.map((i) => [i.number, i.state]), [[3, "merged"], [2, "closed"], [9, "open"], [1, "open"]]);
  assert.equal(s.gh().filter((c) => c.includes("search")).length, 3);
  await assert.rejects(github.actions.items.run(setup(data).ctx, { state: "merged" }), /state must be/);
});

test("mine adds --assignee=@me to both searches", async () => {
  const s = setup(data);
  await github.actions.items.run(s.ctx, { mine: true });
  assert.ok(s.gh().filter((c) => c.includes("search")).every((c) => c.includes("--assignee=@me")));
});

test("items reports gh auth errors as 401, not an unhandled 500", async () => {
  const run = async (file, args) => {
    if (file === "/bin/sh") return { code: 0, stdout: "gh\n", stderr: "" };
    if (args[0] === "auth" && args[1] === "status") return { code: 0, stdout: "Logged in to github.com account me\n", stderr: "" };
    return { code: 1, stdout: "", stderr: "x\nnot logged in" };
  };
  await assert.rejects(github.actions.items.run(defaultCtx({ platform: mac, run, auth: async () => {} }), {}), (e) => e.status === 401 && /Sign in/.test(e.message));
});

test("items does not preflight auth status; search auth errors map to 401", async () => {
  const run = async (file, args) => {
    if (file === "/bin/sh") return { code: 0, stdout: "gh\n", stderr: "" };
    if (args[0] === "auth") throw new Error("auth status should not run");
    return { code: 1, stdout: "", stderr: "not logged in" };
  };
  await assert.rejects(github.actions.items.run(defaultCtx({ platform: mac, run, auth: async () => {} }), {}), (e) => e.status === 401);
});

test("items maps gh timeouts to 504", async () => {
  const run = async (file, args) => {
    if (file === "/bin/sh") return { code: 0, stdout: "gh\n", stderr: "" };
    if (args[0] === "auth") return { code: 0, stdout: "Logged in to github.com account me\n", stderr: "" };
    return { code: -1, stdout: "", stderr: "boom\ntimed out" };
  };
  await assert.rejects(github.actions.items.run(defaultCtx({ platform: mac, run, auth: async () => {} }), {}), (e) => e.status === 504);
});

test("the items HTTP route returns 401 when gh search is not authed", async () => {
  const c = createConnectors({ secrets, platform: mac, run: route({ code: 0, stdout: "Logged in to github.com account me\n", stderr: "" }, { code: 1, stdout: "", stderr: "not logged in\n" }), auth: async () => {} });
  await c.loaded;
  const res = await new Promise((resolve) => {
    c.handle({ method: "POST", body: {} }, {}, new URL("http://x/api/connectors/github/actions/items"), {
      json: (_res, code, obj) => resolve({ code, obj }),
      readBody: (_req, _res, cb) => cb({}),
    });
  });
  assert.equal(res.code, 401);
  assert.match(res.obj.error, /Sign in/);
});

test("the notifications inbox action is gone", () => {
  assert.equal(github.actions.inbox, undefined);
});

test("details parses body, author and comments", async () => {
  const s = setup(data, { body: "hello", author: { login: "ana" }, comments: [{ id: "IC_1", author: { login: "bo" }, body: "hi", createdAt: "2026-01-02T00:00:00Z", url: "u" }] });
  const d = await github.actions.details.run(s.ctx, { kind: "pr", repo: "o/r", number: 5 });
  assert.deepEqual(d, { body: "hello", author: "ana", comments: [{ id: "IC_1", author: "bo", body: "hi", createdAt: "2026-01-02T00:00:00Z", url: "u", replies: [] }] });
  assert.deepEqual(s.gh()[0].slice(1), ["pr", "view", "5", "--repo", "o/r", "--json", "body,author,comments"]);
});

test("details validates kind, repo and number", async () => {
  const { ctx } = setup(data);
  for (const bad of [{ kind: "x", repo: "o/r", number: 1 }, { kind: "pr", repo: "o/r; rm", number: 1 }, { kind: "pr", repo: "o", number: 1 }, { kind: "pr", repo: "o/r", number: 0 }, { kind: "pr", repo: "o/r", number: "1" }]) {
    await assert.rejects(github.actions.details.run(ctx, bad), (e) => e.status === 400);
  }
});

test("prAction maps each action like MonoCode and is a write", async () => {
  assert.equal(github.actions.prAction.kind, "write");
  const want = { merge: ["merge", "--merge"], squash: ["merge", "--squash"], rebase: ["merge", "--rebase"], draft: ["ready", "--undo"], ready: ["ready"], close: ["close"], reopen: ["reopen"] };
  for (const [action, [sub, ...flags]] of Object.entries(want)) {
    const s = setup(data);
    assert.deepEqual(await github.actions.prAction.run(s.ctx, { repo: "o/r", number: 7, action }), { ok: true });
    assert.deepEqual(s.gh()[0].slice(1), ["pr", sub, "7", "--repo", "o/r", ...flags]);
  }
});

test("prAction rejects bad input with 400 and runs nothing", async () => {
  for (const bad of [{ action: "delete" }, { action: "toString" }, { action: "merge", number: -1 }, { action: "merge", repo: "nope" }]) {
    const s = setup(data);
    await assert.rejects(github.actions.prAction.run(s.ctx, { repo: "o/r", number: 1, ...bad }), (e) => e.status === 400);
    assert.equal(s.gh().length, 0);
  }
});

test("Maven repos come through like any other: items, prs, details and prAction", async () => {
  const maven = pr(7, "open", "2026-01-05T00:00:00Z", { url: "https://github.com/mavenagi-apps/MavenOS/pull/7", repository: { nameWithOwner: "mavenagi-apps/MavenOS" } });
  const { ctx } = setup({ prs: [...data.prs, maven], merged: [], issues: data.issues });
  const { items } = await github.actions.items.run(ctx, {});
  assert.equal(items.some((i) => i.repo === "mavenagi-apps/MavenOS"), true);
  const list = setup({}, [{ number: 7, url: maven.url }, { number: 1, url: "https://github.com/o/r/pull/1" }]);
  assert.deepEqual((await github.actions.prs.run(list.ctx, { path: "/x" })).prs.map((p) => p.number), [7, 1]);
  const s = setup({});
  await github.actions.prAction.run(s.ctx, { repo: "mavenagi/x", number: 7, action: "close" });
  assert.equal(s.gh().length, 1);
});

test("clonedRepos lists GitHub origins one and two folders deep and skips other remotes", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cloned-"));
  try {
    const clone = (rel, url) => { fs.mkdirSync(path.join(root, rel, ".git"), { recursive: true }); fs.writeFileSync(path.join(root, rel, ".git", "config"), `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`); };
    clone("a", "https://github.com/joshuahillard/canopy.git");
    clone("maven/os", "git@github.com:mavenagi-apps/MavenOS.git");
    clone("other", "https://gitlab.com/x/y.git");
    fs.mkdirSync(path.join(root, "plain"));
    assert.deepEqual(clonedRepos([root, path.join(root, "missing")]), ["joshuahillard/canopy", "mavenagi-apps/MavenOS"]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("comment posts with gh, trims the body, rejects empty input", async () => {
  const s = setup(data);
  assert.equal(github.actions.comment.kind, "write");
  const r = await github.actions.comment.run(s.ctx, { kind: "pr", repo: "o/r", number: 4, body: " Hi " });
  assert.equal(typeof r.url, "string");
  assert.deepEqual(s.gh()[0].slice(1), ["pr", "comment", "4", "--repo", "o/r", "--body-file", "-"]);
  await assert.rejects(github.actions.comment.run(s.ctx, { kind: "pr", repo: "o/r", number: 4, body: " " }), (e) => e.status === 400);
  assert.equal(s.gh().length, 1);
});

test("B122: repoItems lists one repo's open issues or drafts by anyone", async () => {
  const s = setup(data, [{ number: 5, title: "t", url: "https://github.com/o/r/pull/5", author: { login: "zed" } }]);
  const { items } = await github.actions.repoItems.run(s.ctx, { kind: "draft", repo: "o/r" });
  assert.deepEqual(items, [{ kind: "pr", draft: true, number: 5, title: "t", url: "https://github.com/o/r/pull/5", author: "zed" }]);
  const call = s.gh()[0];
  assert.deepEqual(call.slice(call.indexOf("pr"), call.indexOf("pr") + 4), ["pr", "list", "--repo", "o/r"]);
  assert.ok(call.includes("--draft") && !call.includes("--involves=@me"));
  await github.actions.repoItems.run(s.ctx, { kind: "issue", path: "/w" });
  assert.ok(s.gh()[1].includes("issue") && !s.gh()[1].includes("--repo"));
  await assert.rejects(github.actions.repoItems.run(s.ctx, { kind: "issue", repo: "--bad" }), /owner\/name/);
});

test("comment sends the body over stdin, not argv", async () => {
  const seen = [];
  const s = setup(data);
  const run = async (file, args, opts) => { seen.push({ args, opts }); return file === "/bin/sh" ? { code: 0, stdout: "gh\n", stderr: "" } : { code: 0, stdout: "u\n", stderr: "" }; };
  const ctx = defaultCtx({ platform: mac, run, auth: async () => {} });
  await github.actions.comment.run(ctx, { kind: "pr", repo: "o/r", number: 4, body: " a & b | c " });
  const gh = seen.find((x) => x.args[0] === "pr");
  assert.deepEqual(gh.args, ["pr", "comment", "4", "--repo", "o/r", "--body-file", "-"]);
  assert.equal(gh.opts.stdin, "a & b | c");
  void s;
});
