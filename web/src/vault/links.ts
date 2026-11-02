import { useCallback } from 'react';
import { useVault } from './store.ts';

/** Rewrites Obsidian wikilinks and absolute vault paths in markdown to obsidian:// links. */
export function isObsidianHref(href: string | null | undefined): boolean {
  return !!href && /^obsidian:\/\//i.test(href);
}

const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
const url = (vault: string, file: string) =>
  `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(file.replace(/\.md$/i, ''))}`;
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function pathPattern(root: string): RegExp {
  const drive = /^[a-z]:/i.test(root) ? `[${root[0].toLowerCase()}${root[0].toUpperCase()}]${escRe(root.slice(1))}` : escRe(root);
  const body = drive.split('/').join('[\\\\/]');
  // Optional "](" prefix marks a path already used as a link target, which is left alone.
  return new RegExp(`(\\]\\()?(${body}[\\\\/][^\\n()\\[\\]<>"'\`]*?\\.md)(?![\\w-]|\\.\\w)`, 'g');
}

function rewrite(text: string, name: string, root: string | null): string {
  let out = text.replace(/\[\[([^\]|#\n]+)(#[^\]|\n]*)?(?:\|([^\]\n]+))?\]\]/g, (_m, target: string, heading: string | undefined, label: string | undefined) => {
    const t = target.trim();
    const shown = (label ?? (heading ? `${t}${heading}` : t)).trim();
    return `[${shown}](${url(name, t)}${heading ? encodeURIComponent(heading) : ''})`;
  });
  if (root) {
    out = out.replace(pathPattern(root), (m, inLink: string | undefined, full: string) => {
      if (inLink) return m;
      const rel = norm(full).slice(root.length + 1);
      return `[${rel.replace(/\.md$/i, '')}](${url(name, rel)})`;
    });
  }
  return out;
}

export function linkVault(markdown: string, vault: { name: string | null; path: string | null }): string {
  const name = vault.name;
  if (!name) return markdown;
  const root = vault.path ? norm(vault.path) : null;
  // Odd parts are fenced blocks; inside prose, odd parts are inline code spans. Both stay as written.
  return markdown.split(/(^(?:```|~~~)[^\n]*\n[\s\S]*?(?:^(?:```|~~~)[^\n]*$|(?![\s\S])))/m).map((part, i) =>
    i % 2 ? part : part.split(/(`+[^`\n]*`+)/).map((s, j) => (j % 2 ? s : rewrite(s, name, root))).join(''),
  ).join('');
}

/** linkVault bound to the linked vault, stable until the vault changes. */
export function useLinkVault(): (markdown: string) => string {
  const { name, path } = useVault();
  return useCallback((markdown: string) => linkVault(markdown, { name, path }), [name, path]);
}
