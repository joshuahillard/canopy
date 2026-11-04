export type PickIssue = { id: string; identifier: string; title: string; url: string };
export type Picked<T extends PickIssue> = { issue: T; source: 'linked' | 'branch' | 'chat' | 'title' };

/** Linear keys like ENG-123, uppercased, unique, in order of appearance. */
export function issueKeys(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?<![A-Za-z0-9])([A-Za-z][A-Za-z0-9]{1,9})-(\d{1,6})(?![A-Za-z0-9])/g)) {
    const key = `${m[1]}-${m[2]}`.toUpperCase();
    if (!out.includes(key)) out.push(key);
  }
  return out;
}

const COMMON = new Set(['this', 'that', 'with', 'from', 'into', 'have', 'will', 'your', 'about', 'chat', 'fix', 'add', 'update', 'issue', 'when', 'then', 'what', 'make']);
const words = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]{3,}/g)?.filter((w) => !COMMON.has(w)) ?? []);

/** Best word-overlap match of the chat title against issue titles; needs 2 shared words and half of the issue's words. */
export function titleMatch<T extends { title: string }>(title: string, issues: T[]): T | null {
  const mine = words(title);
  let best: T | null = null, bestScore = 0;
  for (const issue of issues) {
    const theirs = words(issue.title);
    const shared = [...theirs].filter((w) => mine.has(w)).length;
    if (shared < 2 || shared / theirs.size < 0.5) continue;
    const score = shared + shared / theirs.size;
    if (score > bestScore) { best = issue; bestScore = score; }
  }
  return best;
}

export async function pickIssue<T extends PickIssue>({ linked, branch, texts = [], title, lookup, assigned }: {
  linked?: T | null; branch?: string; texts?: string[]; title?: string;
  lookup: (key: string) => Promise<T | null>; assigned: () => Promise<T[]>;
}): Promise<Picked<T> | null> {
  if (linked) return { issue: linked, source: 'linked' };
  const tried = new Set<string>();
  const resolve = async (keys: string[]) => {
    for (const key of keys) {
      if (tried.has(key)) continue;
      tried.add(key);
      const issue = await lookup(key);
      if (issue) return issue;
    }
    return null;
  };
  const fromBranch = await resolve(issueKeys(branch ?? ''));
  if (fromBranch) return { issue: fromBranch, source: 'branch' };
  for (const text of texts) {
    const found = await resolve(issueKeys(text));
    if (found) return { issue: found, source: 'chat' };
  }
  const byTitle = title ? titleMatch(title, await assigned()) : null;
  return byTitle ? { issue: byTitle, source: 'title' } : null;
}
