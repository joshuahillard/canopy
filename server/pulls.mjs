import { execFile } from 'node:child_process';

const FIELDS = 'repository,number,title,state,isDraft,url,updatedAt';
let ownerCache = null;
const branchCache = new Map();
const TTL = 5 * 60_000;
// After a failed refresh, requests serve the cached list until this passes instead of each waiting on gh again.
const RETRY = 30_000;

export function _resetCache() { ownerCache = null; branchCache.clear(); }

function defaultRunner(args, { signal } = {}) {
  return new Promise((resolve, reject) => {
    execFile('gh', args, { timeout: 5000, signal, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, stdout) =>
      err ? reject(err) : resolve(stdout));
  });
}

const json = async (runner, args) => JSON.parse(await runner(args));

const ORIGIN = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/;
/** owner/name of a folder's GitHub origin, or null. */
export function originRepo(folder, git = (args) => new Promise((resolve, reject) => {
  execFile('git', args, { timeout: 5000, windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
})) {
  return git(['-C', folder, 'remote', 'get-url', 'origin']).then((out) => ORIGIN.exec(String(out).trim())?.[1] ?? null, () => null);
}

// The signed-in gh account owns the pull requests Canopy lists.
async function getOwner(runner) {
  if (!ownerCache || Date.now() - ownerCache.at > TTL) {
    const login = String(await runner(['api', 'user', '--jq', '.login'])).trim();
    if (!/^[A-Za-z0-9-]+$/.test(login)) throw new Error('gh returned no login');
    ownerCache = { at: Date.now(), login };
  }
  return ownerCache.login;
}

const PASSED = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);
const rollup = (roll = []) => ({ passed: roll.filter((c) => PASSED.has(c.conclusion || c.state)).length, total: roll.length });

async function load(runner, owner) {
  const since = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const base = ['search', 'prs', '--owner', owner, '--sort', 'updated', '--limit', '20', '--json', FIELDS];
  const [open, merged] = await Promise.all([
    json(runner, [...base, '--state', 'open']),
    json(runner, [...base, '--merged', '--merged-at', `>=${since}`]),
  ]);
  const rows = [...open.map((p) => ({ ...p, state: 'open' })), ...merged.map((p) => ({ ...p, state: 'merged' }))]
    .filter((p) => typeof p.repository?.nameWithOwner === 'string' && p.repository.nameWithOwner.startsWith(`${owner}/`));
  let views = 0;
  return Promise.all(rows.map(async (p) => {
    const repo = p.repository.nameWithOwner;
    const out = {
      repo, number: p.number, title: p.title, state: p.state, isDraft: !!p.isDraft, url: p.url,
      branch: null, checks: { passed: 0, total: 0 }, additions: 0, deletions: 0, reviewRequested: false, updatedAt: p.updatedAt,
    };
    if (p.state !== 'open' || views++ >= 10) return out;
    try {
      const v = await json(runner, ['pr', 'view', String(p.number), '--repo', repo, '--json', 'headRefName,additions,deletions,statusCheckRollup,reviewRequests']);
      const roll = v.statusCheckRollup || [];
      out.branch = v.headRefName ?? null;
      out.additions = v.additions || 0;
      out.deletions = v.deletions || 0;
      out.reviewRequested = (v.reviewRequests || []).length > 0;
      out.checks = rollup(roll);
    } catch { /* keep the search row without its details */ }
    return out;
  }));
}

// One search finds the branch's pull requests, in the chat's repo when known, else across the owner's repos; each hit is then viewed.
async function loadBranch(runner, branch, owner, repo) {
  const rows = (await json(runner, ['search', 'prs', ...(repo ? ['--repo', repo] : ['--owner', owner]), '--head', branch, '--limit', '20', '--json', FIELDS]))
    .filter((p) => typeof p.repository?.nameWithOwner === 'string' && (repo ? p.repository.nameWithOwner === repo : p.repository.nameWithOwner.startsWith(`${owner}/`)));
  const pulls = await Promise.all(rows.map(async (p) => {
    const repo = p.repository.nameWithOwner;
    const out = {
      repo, number: p.number, title: p.title, state: String(p.state).toLowerCase(), isDraft: !!p.isDraft, url: p.url,
      branch, checks: rollup(), additions: 0, deletions: 0, reviewRequested: false, updatedAt: p.updatedAt,
    };
    try {
      const v = await json(runner, ['pr', 'view', String(p.number), '--repo', repo, '--json', 'state,headRefName,additions,deletions,statusCheckRollup,reviewRequests']);
      if (v.headRefName !== branch) return null;
      Object.assign(out, {
        state: String(v.state).toLowerCase(), checks: rollup(v.statusCheckRollup), additions: v.additions || 0, deletions: v.deletions || 0,
        reviewRequested: (v.reviewRequests || []).length > 0,
      });
    } catch { /* keep the search row without its details */ }
    return out;
  }));
  // A reused branch keeps its old merged pulls; the open one comes first, then the newest.
  return pulls.filter(Boolean).sort((a, b) => (b.state === 'open') - (a.state === 'open') || String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

const MAX_BRANCHES = 200;
// git ref rules, plus a length cap: no empty, "..", control chars, spaces, ~^:?*[\, or leading "-".
const BAD_BRANCH = /^-|\.\.|[\x00-\x20\x7f~^:?*[\\]/;
export const validBranch = (b) => typeof b === 'string' && b.length > 0 && b.length <= 200 && !BAD_BRANCH.test(b);

export async function getPulls({ branch, repo } = {}, runner = defaultRunner) {
  if (branch && !validBranch(branch)) throw Object.assign(new Error('Invalid branch'), { status: 400 });
  if (!branch || !/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) repo = undefined;
  const key = `${repo ?? ''}|${branch ?? ''}`;
  let entry = branchCache.get(key);
  if (!entry) {
    entry = { pulls: [], owner: null, at: 0, failedAt: 0, pending: null };
    if (branchCache.size >= MAX_BRANCHES) branchCache.delete(branchCache.keys().next().value);
    branchCache.set(key, entry);
  }
  const reply = () => ({ pulls: entry.pulls, owner: entry.owner });
  if (Date.now() - entry.at <= TTL || Date.now() - entry.failedAt < RETRY) return reply();
  if (!entry.pending) {
    const controller = new AbortController();
    const boundedRunner = (args) => {
      controller.signal.throwIfAborted();
      return runner(args, { signal: controller.signal });
    };
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error('Pull request refresh timed out')); }, 5000);
    });
    const refresh = async () => {
      // A repo-scoped lookup lists that repo's pulls, so its owner is the one the web checks them against.
      const owner = repo ? repo.split('/')[0] : await getOwner(boundedRunner);
      return { owner, pulls: await (branch ? loadBranch(boundedRunner, branch, owner, repo) : load(boundedRunner, owner)) };
    };
    // Only a successful refresh counts as fresh; after a failure or timeout a request after RETRY tries again.
    entry.pending = Promise.race([refresh(), timeout])
      .then(r => { entry.pulls = r.pulls; entry.owner = r.owner; entry.at = Date.now(); entry.failedAt = 0; })
      .catch(() => { entry.failedAt = Date.now(); /* Preserve stale pulls when GitHub is unavailable. */ })
      .finally(() => { clearTimeout(timer); entry.pending = null; });
  }
  if (entry.at) return reply();
  await entry.pending;
  return reply();
}
