import { useEffect, useState } from 'react';
import { GitBranch } from 'lucide-react';

type Pull = {
  repo: string; number: number; title: string; url: string; branch: string;
  checks: { passed: number; total: number }; additions: number; deletions: number;
};
/** The pull belongs to `owner`, the gh login the server lists pulls for. */
function ownedPull(pull: Pull, owner: string) {
  if (!owner) return false;
  try {
    const url = new URL(pull.url);
    return url.protocol === 'https:' && url.hostname === 'github.com' && url.pathname.startsWith(`/${owner}/`) && (!pull.repo.includes('/') || pull.repo.startsWith(`${owner}/`));
  } catch { return false; }
}
/** The chat's pull: owned, on its branch, and from the repo named by the nearest folder of the chat's path that names one (repo folders carry the repo name). */
export function pullFor(pulls: Pull[], owner: string, branch: string, cwd: string): Pull | null {
  const candidates = pulls.filter(p => ownedPull(p, owner) && p.branch === branch);
  for (const folder of cwd.toLowerCase().split(/[\\/]+/).reverse()) {
    const pull = candidates.find(p => p.repo.split('/').pop()!.toLowerCase() === folder);
    if (pull) return pull;
  }
  return null;
}

export function PrStrip({ branch, cwd }: { branch?: string | null; cwd?: string | null }) {
  const [pull, setPull] = useState<Pull | null>(null);
  const [owner, setOwner] = useState('');
  useEffect(() => {
    setPull(null);
    if (!branch || !cwd) return;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const response = await fetch(`/api/pulls?branch=${encodeURIComponent(branch)}&cwd=${encodeURIComponent(cwd)}`, { signal: controller.signal });
        if (!response.ok) throw new Error('Pull requests unavailable');
        const data = await response.json() as { pulls: Pull[]; owner?: string };
        if (controller.signal.aborted) return;
        setOwner(data.owner ?? '');
        setPull(pullFor(data.pulls, data.owner ?? '', branch, cwd));
      } catch { /* keep the last pull; the server keeps serving its cache */ }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 60_000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [branch, cwd]);
  if (!branch || !pull || pull.branch !== branch) return null;
  return <section aria-label="Pull request" className="m-3 shrink-0 rounded-md border border-border bg-raised p-3 text-xs">
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <div className="mb-1 text-text-2">Pull request</div>
        <div className="text-text"><span className="text-accent-text">{(pull.repo ?? '').replace(`${owner}/`, '')} #{pull.number}</span> {pull.title}</div>
      </div>
      <a href={pull.url} target="_blank" rel="noopener noreferrer" className="rounded-md bg-accent px-3 py-2 text-text hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text">Review</a>
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="flex min-w-0 items-center gap-1 text-accent-text" title={pull.branch}><GitBranch size={12} aria-hidden="true" /><span className="max-w-32 truncate">{pull.branch}</span></span>
      <span className="flex items-center gap-1 text-text-2">
        <span aria-hidden="true" className="flex gap-1">{Array.from({ length: Math.min(pull.checks.total, 8) }, (_, i) => <span key={i} className="h-1.5 w-1.5 rounded-full" style={{ background: i < pull.checks.passed ? 'var(--done)' : 'var(--waiting)' }} />)}</span>
        {pull.checks.passed} of {pull.checks.total} passing
      </span>
      <span className="ml-auto whitespace-nowrap text-text-2 tabular-nums">+{pull.additions} -{pull.deletions}</span>
    </div>
  </section>;
}
