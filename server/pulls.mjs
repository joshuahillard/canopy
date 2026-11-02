import { execFile } from 'node:child_process';

const FIELDS = 'repository,number,title,state,isDraft,url,updatedAt';
let repoCache = null;
let ownerCache = null;
const branchCache = new Map();
const TTL = 5 * 60_000;

export function _resetCache() { repoCache = null; ownerCache = null; branchCache.clear(); }

export function defaultRunner(args, { signal } = {}) {
  return new Promise((resolve, reject) => {
    execFile('gh', args, { timeout: 5000, signal, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, stdout) =>
      err ? reject(err) : resolve(stdout));
  });
}

const json = async (runner, args) => JSON.parse(await runner(args));

// The signed-in gh account owns the pull requests Canopy lists.
async function getOwner(runner) {
  if (!ownerCache || Date.now() - ownerCache.at > TTL) {
    const login = String(await runner(['api', 'user', '--jq', '.login'])).trim();
    if (!/^[A-Za-z0-9-]+$/.test(login)) throw new Error('gh returned no login');
    ownerCache = { at: Date.now(), login };
  }
  return ownerCache.login;
}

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
      out.checks = { passed: roll.filter((c) => (c.conclusion || c.state) === 'SUCCESS').length, total: roll.length };
    } catch { return null; }
    return out;
  })).then((list) => list.filter(Boolean));
}

const rollup = (roll = []) => ({ passed: roll.filter((c) => (c.conclusion || c.state) === 'SUCCESS').length, total: roll.length });

async function listRepos(runner, owner) {
  if (!repoCache || repoCache.owner !== owner || Date.now() - repoCache.at > TTL) {
    const repos = await json(runner, ['repo', 'list', owner, '--limit', '100', '--json', 'nameWithOwner']);
    repoCache = { at: Date.now(), owner, names: repos.map((r) => r.nameWithOwner).filter((n) => typeof n === 'string' && n.startsWith(`${owner}/`)) };
  }
  return repoCache.names;
}

async function loadBranch(runner, branch, owner) {
  const names = await listRepos(runner, owner);
  const pulls = [];
  let next = 0;
  const worker = async () => {
    while (next < names.length) {
      const repo = names[next++];
      let list;
      try {
        list = await json(runner, ['pr', 'list', '--repo', repo, '--head', branch, '--state', 'all', '--json', 'number,title,state,isDraft,url,headRefName,additions,deletions,statusCheckRollup,reviewRequests,updatedAt']);
      } catch { continue; }
      for (const p of list) {
        if (p.headRefName !== branch) continue;
        pulls.push({
          repo, number: p.number, title: p.title, state: String(p.state).toLowerCase(), isDraft: !!p.isDraft, url: p.url,
          branch, checks: rollup(p.statusCheckRollup), additions: p.additions || 0, deletions: p.deletions || 0,
          reviewRequested: (p.reviewRequests || []).length > 0, updatedAt: p.updatedAt,
        });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, names.length) }, worker));
  return pulls;
}

export async function getPulls({ branch } = {}, runner = defaultRunner) {
  const key = branch ?? '';
  let entry = branchCache.get(key);
  if (!entry) {
    entry = { pulls: [], owner: null, at: 0, pending: null };
    branchCache.set(key, entry);
  }
  const reply = () => ({ pulls: entry.pulls, owner: entry.owner });
  if (Date.now() - entry.at <= TTL) return reply();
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
      const owner = await getOwner(boundedRunner);
      return { owner, pulls: await (branch ? loadBranch(boundedRunner, branch, owner) : load(boundedRunner, owner)) };
    };
    entry.pending = Promise.race([refresh(), timeout])
      .then(r => { entry.pulls = r.pulls; entry.owner = r.owner; })
      .catch(() => { /* Preserve stale pulls when GitHub is unavailable. */ })
      .finally(() => { clearTimeout(timer); entry.at = Date.now(); entry.pending = null; });
  }
  if (entry.at) return reply();
  await entry.pending;
  return reply();
}
