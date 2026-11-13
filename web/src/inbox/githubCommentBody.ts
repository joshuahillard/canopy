import { safeHref } from '../safeHref.ts';

export type GithubCommentSegment =
  | { kind: 'text'; text: string }
  | { kind: 'details'; summary: string; body: string };

const UNSAFE = /<\/?(?:script|iframe|object|embed|form|input|button|textarea|select|option|link|meta|style|base)[^>]*>/gi;
const EVENTS = /\s+on\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;
const COMMENT = /<!--[\s\S]*?-->/g;
const REL_TIME = /<relative-time\b([^>]*)>([\s\S]*?)<\/relative-time>/gi;
const DETAILS = /<details\b[^>]*>([\s\S]*?)<\/details>/gi;
const SUMMARY = /<summary\b[^>]*>([\s\S]*?)<\/summary>/i;

export function stripGithubHtmlComments(text: string): string {
  return text.replace(COMMENT, '');
}

export function githubRelativeTimes(text: string): string {
  return text.replace(REL_TIME, (_, attrs: string, inner: string) => {
    const t = inner.replace(/<[^>]+>/g, '').trim();
    if (t) return t;
    const m = /datetime="([^"]+)"/i.exec(attrs);
    if (!m) return '';
    const d = Date.parse(m[1]);
    return Number.isFinite(d) ? new Date(d).toISOString().slice(0, 10) : m[1];
  });
}

/** Turn safe GitHub HTML fragments into markdown for the shared Markdown renderer. */
export function githubHtmlToMarkdown(html: string): string {
  let s = githubRelativeTimes(stripGithubHtmlComments(html));
  s = s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  s = s.replace(UNSAFE, '').replace(EVENTS, '');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/p>\s*<p>/gi, '\n\n').replace(/<p>/gi, '').replace(/<\/p>/gi, '\n');
  s = s.replace(/<a\s+[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, label: string) => {
    const text = label.replace(/<[^>]+>/g, '').trim() || href;
    const h = safeHref(href);
    return h ? `[${text}](${h})` : text;
  });
  s = s.replace(/<[^>]+>/g, '');
  return s.trim();
}

export function parseGithubCommentBody(raw: string): GithubCommentSegment[] {
  let s = stripGithubHtmlComments(raw);
  const segments: GithubCommentSegment[] = [];
  let last = 0;
  for (const m of s.matchAll(DETAILS)) {
    const idx = m.index ?? 0;
    if (idx > last) segments.push({ kind: 'text', text: githubHtmlToMarkdown(s.slice(last, idx)) });
    const inner = m[1];
    const sum = SUMMARY.exec(inner);
    const summary = sum ? githubHtmlToMarkdown(sum[1]) : 'Details';
    const body = githubHtmlToMarkdown(sum ? inner.replace(sum[0], '') : inner);
    segments.push({ kind: 'details', summary: summary || 'Details', body });
    last = idx + m[0].length;
  }
  if (last < s.length) segments.push({ kind: 'text', text: githubHtmlToMarkdown(s.slice(last)) });
  if (!segments.length) segments.push({ kind: 'text', text: githubHtmlToMarkdown(raw) });
  return segments.filter((seg) => seg.kind !== 'text' || seg.text.length > 0);
}
