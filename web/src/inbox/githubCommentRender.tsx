import { useMemo } from 'react';
import { Markdown } from '../markdown';
import { parseGithubCommentBody } from './githubCommentBody';

/** GitHub issue and PR comments mix markdown with a few HTML widgets; normalize before Markdown. */
export function GithubCommentBody({ text }: { text: string }) {
  const segments = useMemo(() => parseGithubCommentBody(text), [text]);
  return (
    <div className="flex flex-col gap-2">
      {segments.map((seg, i) => (seg.kind === 'details' ? (
        <details key={i} className="rounded-[var(--radius-s)] border border-[var(--border)] px-3 py-2">
          <summary className="cursor-pointer text-[length:var(--fs-body)] font-medium text-text">{seg.summary}</summary>
          <div className="mt-2"><Markdown text={seg.body} /></div>
        </details>
      ) : (
        <Markdown key={i} text={seg.text} />
      )))}
    </div>
  );
}
