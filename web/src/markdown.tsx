import { Fragment, memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { marked, type Token } from 'marked';
import { Check, Copy } from 'lucide-react';
import { motion } from 'motion/react';
import { leafFade, useReducedMotionLive } from './ui/motion';
import { useLinkVault } from './vault/links'; // board lane
import { openTerminal, termLink } from './terminal/requests';
import { fileHref, fileTitle, openFileLink, safeHref } from './safeHref';

export function markdownToPlainText(text: string): string {
  const plain = (tokens: Token[]): string => tokens.map(token => {
    const children = 'tokens' in token && token.tokens ? plain(token.tokens) : 'text' in token ? token.text : '';
    switch (token.type) {
      case 'space': return '';
      case 'br': return '\n';
      case 'hr': return '\n';
      case 'heading': case 'paragraph': case 'blockquote': return `${children}\n\n`;
      case 'code': return `${token.text}\n\n`;
      case 'list': return '\n' + token.items.map((item: { task?: boolean; checked?: boolean; tokens: Token[] }, i: number) => {
        const prefix = item.task ? (item.checked ? '[x] ' : '[ ] ') : token.ordered ? `${Number(token.start) + i}. ` : '• ';
        return prefix + plain(item.tokens).trim().replace(/\n/g, '\n  ');
      }).join('\n') + '\n\n';
      case 'table': return [token.header, ...token.rows].map(row => row.map((cell: { tokens: Token[] }) => plain(cell.tokens)).join('\t')).join('\n') + '\n\n';
      default: return children;
    }
  }).join('');
  // The lexer keeps text as written, and the chat shows it that way, so entities such as &amp; stay as typed.
  return plain(marked.lexer(text)).trim();
}

function StreamingText({ text, streaming }: { text: string; streaming: boolean }) {
  const reduced = useReducedMotionLive();
  const [previous, setPrevious] = useState(text);
  const [chunks, setChunks] = useState([text]);
  if (text !== previous) {
    setPrevious(text);
    setChunks(text.startsWith(previous) ? [...chunks, text.slice(previous.length)] : [text]);
  }
  if (!streaming || reduced) return text;
  return chunks.map((chunk, index) => <motion.span key={index} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={leafFade}>{chunk}</motion.span>);
}

function CodeBlock({ text, language, streaming }: { text: string; language?: string; streaming: boolean }) {
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const copied = copiedText === text;
  const [error, setError] = useState(false);
  const pre = useRef<HTMLPreElement>(null);
  // A fade on the right edge says more code lies past the card edge; it goes once the block is scrolled to its end.
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = pre.current;
    if (!el) return;
    const update = () => setMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 1);
    update();
    const sizes = new ResizeObserver(update);
    sizes.observe(el);
    el.addEventListener('scroll', update, { passive: true });
    return () => { sizes.disconnect(); el.removeEventListener('scroll', update); };
  }, [text]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopiedText(text); setError(false); }
    catch { setError(true); }
  };
  return <div className="my-3 min-w-0 max-w-full overflow-hidden rounded-[var(--radius-s)] border border-border bg-bg">
    <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-1 text-[length:var(--fs-meta)] text-text-2">
      <span>{language?.split(/\s/)[0] || 'Code'}</span>
      <button type="button" aria-label="Copy code" onClick={() => void copy()} className="flex min-h-8 items-center gap-1 rounded px-2 hover:bg-hover">
        {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}{copied ? 'Copied' : 'Copy'}
      </button>
    </div>
    <div className="relative">
      <pre ref={pre} tabIndex={0} aria-label="Code, scroll horizontally for long lines" className="canopy-code max-w-full overflow-x-auto p-3"><code><StreamingText text={text} streaming={streaming} /></code></pre>
      {more && <span aria-hidden className="canopy-code-more" />}
    </div>
    {error && <p role="status" className="px-3 pb-2 text-xs text-stale">Copy failed. Select the code to copy it.</p>}
  </div>;
}

export function renderTokens(tokens: Token[], streaming: boolean): ReactNode[] {
  return tokens.map((token, key) => {
    const children = 'tokens' in token && token.tokens ? renderTokens(token.tokens, streaming) : 'text' in token ? <StreamingText text={token.text} streaming={streaming} /> : '';
    switch (token.type) {
      case 'space': return null;
      case 'html': return <StreamingText key={key} text={token.raw} streaming={streaming} />;
      case 'heading': {
        const Tag = `h${token.depth}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
        return <Tag key={key}>{children}</Tag>;
      }
      case 'paragraph': return <p key={key}>{children}</p>;
      case 'text': case 'escape': return <Fragment key={key}>{children}</Fragment>;
      case 'strong': return <strong key={key}>{children}</strong>;
      case 'em': return <em key={key}>{children}</em>;
      case 'del': return <del key={key}>{children}</del>;
      case 'br': return <br key={key} />;
      case 'hr': return <hr key={key} />;
      // A short chip such as `codex exec` stays on one line; a long one breaks at its spaces.
      case 'codespan': return <code key={key} className={token.text.length <= 32 ? 'canopy-chip' : undefined}><StreamingText text={token.text} streaming={streaming} /></code>;
      case 'code': return <CodeBlock key={key} text={token.text} language={token.lang} streaming={streaming} />;
      case 'blockquote': return <blockquote key={key}>{children}</blockquote>;
      case 'link': {
        const term = termLink(token.href);
        if (term) return <a key={key} href="#terminal" title={token.title || 'Open in the terminal'} onClick={(e) => { e.preventDefault(); openTerminal(term); }}>{children}</a>;
        const file = fileHref(token.href);
        if (file) return <a key={key} href={file} title={token.title || fileTitle(file)} onClick={(e) => { e.preventDefault(); void openFileLink(file).then((err) => { if (err) window.dispatchEvent(new CustomEvent('canopy:toast', { detail: err })); }); }}>{children}</a>;
        const href = safeHref(token.href);
        return href ? <a key={key} href={href} title={token.title || undefined} {...(href.startsWith('obsidian:') ? {} : { target: '_blank', rel: 'noopener noreferrer' })}>{children}</a> : <span key={key}>{children}</span>;
      }
      case 'image': return <span key={key}>{token.text}</span>;
      case 'list': {
        const items = token.items.map((item: { tokens: Token[]; task?: boolean; checked?: boolean }, i: number) =>
          <li key={i}>{item.task && <input type="checkbox" checked={!!item.checked} disabled aria-label={item.checked ? 'Completed task' : 'Incomplete task'} />}{renderTokens(item.tokens, streaming)}</li>);
        return token.ordered ? <ol key={key} start={Number(token.start)}>{items}</ol> : <ul key={key}>{items}</ul>;
      }
      case 'table': return <div key={key} tabIndex={0} role="region" aria-label="Table, scroll horizontally for more columns" className="my-[0.75em] max-w-full overflow-x-auto [scrollbar-color:var(--text-2)_var(--bg)]"><table className="[overflow-wrap:normal] [word-break:normal]">
        <thead><tr>{token.header.map((cell: { tokens: Token[] }, i: number) => <th key={i} scope="col" className="min-w-[10ch] max-w-[40ch]">{renderTokens(cell.tokens, streaming)}</th>)}</tr></thead>
        <tbody>{token.rows.map((row: { tokens: Token[] }[], i: number) => <tr key={i}>{row.map((cell, j) => <td key={j} className="min-w-[10ch] max-w-[40ch]">{renderTokens(cell.tokens, streaming)}</td>)}</tr>)}</tbody>
      </table></div>;
      default: return <span key={key}>{token.raw}</span>;
    }
  });
}

export const markdownStyles = `
      .canopy-reply-actions { opacity: 1; }
      @media (hover: hover) and (pointer: fine) {
        .canopy-reply-actions { opacity: 0; transform: translateY(4px); transition: opacity 180ms var(--ease-out), transform 180ms var(--ease-out); }
        .group\\/reply:hover .canopy-reply-actions,.group\\/reply:focus-within .canopy-reply-actions { opacity: 1; transform: translateY(0); }
      }
      .canopy-reply-actions[data-reduced-motion] { transform: none; transition: none; }
      @media (prefers-reduced-motion: reduce) { .canopy-reply-actions { transform: none; transition: none; } }
      .canopy-markdown { line-height: var(--leading-body, 1.65); overflow-wrap: anywhere; font-optical-sizing: auto; }
      .canopy-markdown p { margin: .8em 0; }
      .canopy-markdown > :first-child { margin-top: 0; }
      .canopy-markdown > :last-child { margin-bottom: 0; }
      .canopy-markdown h1,.canopy-markdown h2,.canopy-markdown h3,.canopy-markdown h4,.canopy-markdown h5,.canopy-markdown h6 { font-weight: var(--weight-heading, 500); line-height: 1.3; letter-spacing: -0.01em; margin: 1.6em 0 .5em; }
      .canopy-markdown h1 { font-size: 1.35em; } .canopy-markdown h2 { font-size: 1.2em; } .canopy-markdown h3 { font-size: 1.08em; }
      .canopy-markdown strong { font-weight: var(--fw-medium); color: var(--text); }
      .canopy-markdown ul,.canopy-markdown ol { list-style-position: outside; padding-left: 1.25em; margin: .75em 0; }
      .canopy-markdown ul { list-style: disc; } .canopy-markdown ol { list-style: decimal; }
      .canopy-markdown li { padding-left: .125em; margin: .25em 0; }
      .canopy-markdown li p { margin: .75em 0; }
      .canopy-markdown li > :first-child { margin-top: 0; }
      .canopy-markdown li > :last-child { margin-bottom: 0; }
      .canopy-markdown li > ul,.canopy-markdown li > ol { padding-left: 1.25em; margin: .25em 0; }
      .canopy-markdown li input { margin-right: var(--space-2); }
      .canopy-markdown a { color: var(--accent-text); text-decoration: underline; text-underline-offset: 3px; }
      .canopy-markdown code,.canopy-markdown pre { font-family: ui-monospace, monospace; font-size: max(.88em, var(--fs-floor)); }
      .canopy-markdown pre { line-height: 1.55; }
      .canopy-markdown :not(pre) > code { background: var(--raised); border-radius: var(--radius-s); padding: 2px var(--space-1); }
      .canopy-markdown code.canopy-chip { white-space: nowrap; }
      .canopy-markdown pre { margin: 0; white-space: pre; overflow-wrap: normal; }
      .canopy-markdown .canopy-code { scrollbar-width: thin; scrollbar-color: var(--text-2) var(--bg); }
      .canopy-markdown .canopy-code::-webkit-scrollbar { height: 8px; }
      .canopy-markdown .canopy-code::-webkit-scrollbar-thumb { background: var(--text-2); border-radius: 4px; }
      .canopy-markdown .canopy-code-more { position: absolute; top: 0; right: 0; bottom: 12px; width: 48px; pointer-events: none; background: linear-gradient(to right, transparent, var(--bg) 70%); }
      .canopy-markdown pre code { font-size: inherit; background: none; border: 0; border-radius: 0; padding: 0; }
      .canopy-markdown blockquote { margin: .75em 0; border-left: 1px solid var(--border); padding-left: var(--space-4); color: var(--text); }
      .canopy-markdown table { width: 100%; border-collapse: collapse; }
      .canopy-markdown th,.canopy-markdown td { border-bottom: 1px solid var(--border); padding: var(--space-2) var(--space-3); text-align: left; }
      .canopy-markdown hr { border: 0; border-top: 1px solid var(--border); margin: var(--space-5) 0; }
    `;

export const Markdown = memo(function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const linkVault = useLinkVault();
  return <div className="canopy-markdown min-w-0 break-words">
    {renderTokens(marked.lexer(linkVault(text)), streaming)}
  </div>;
});
