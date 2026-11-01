import { execFile } from 'node:child_process';

const OWNER = 'joshuahillard';
const FIELDS = 'repository,number,title,state,isDraft,url,updatedAt';
let cache = null;

export function _resetCache() { cache = null; }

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
    } catch { /* keep defaults */ }
    return out;
  }));
}

export async function getPulls({ branch } = {}, runner = defaultRunner) {
  try {
    if (!cache || Date.now() - cache.at > 60000) cache = { at: Date.now(), pulls: await load(runner) };
  } catch {
    return { pulls: [] };
  }
  return { pulls: branch ? cache.pulls.filter((p) => p.branch === branch) : cache.pulls };
}
