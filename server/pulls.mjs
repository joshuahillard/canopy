import { execFile } from 'node:child_process';

const OWNER = 'joshuahillard';
const FIELDS = 'repository,number,title,state,isDraft,url,updatedAt';
let cache = null;
let repoCache = null;
const branchCache = new Map();
const TTL = 60000;

export function _resetCache() { cache = null; repoCache = null; branchCache.clear(); }

export function defaultRunner(args) {
  return new Promise((resolve, reject) => {
    execFile('gh', args, { timeout: 15000, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, stdout) =>
      err ? reject(err) : resolve(stdout));
  });
}

const json = async (runner, args) => JSON.parse(await runner(args));

async function load(runner) {
  const since = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const base = ['search', 'prs', '--owner', OWNER, '--sort', 'updated', '--limit', '20', '--json', FIELDS];
  const [open, merged] = await Promise.all([
    json(runner, [...base, '--state', 'open']),
    json(runner, [...base, '--merged', '--merged-at', `>=${since}`]),
  ]);
  const rows = [...open.map((p) => ({ ...p, state: 'open' })), ...merged.map((p) => ({ ...p, state: 'merged' }))]
    .filter((p) => typeof p.repository?.nameWithOwner === 'string' && p.repository.nameWithOwner.startsWith(`${OWNER}/`));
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

async function listRepos(runner) {
  if (!repoCache || Date.now() - repoCache.at > TTL) {
    const repos = await json(runner, ['repo', 'list', OWNER, '--limit', '100', '--json', 'nameWithOwner']);
    repoCache = { at: Date.now(), names: repos.map((r) => r.nameWithOwner).filter((n) => typeof n === 'string' && n.startsWith(`${OWNER}/`)) };
  }
  return repoCache.names;
}

async function loadBranch(runner, branch) {
  const names = await listRepos(runner);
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
  try {
    if (branch) {
      const hit = branchCache.get(branch);
      if (hit && Date.now() - hit.at <= TTL) return { pulls: hit.pulls };
      const pulls = await loadBranch(runner, branch);
      branchCache.set(branch, { at: Date.now(), pulls });
      return { pulls };
    }
    if (!cache || Date.now() - cache.at > TTL) cache = { at: Date.now(), pulls: await load(runner) };
    return { pulls: cache.pulls };
  } catch {
    return { pulls: [] };
  }
}
