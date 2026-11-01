import { Fragment, memo, useState, type ReactNode } from 'react';
import { marked, type Token } from 'marked';
import { Check, Copy } from 'lucide-react';

function safeHref(href: string): string | undefined {
  try {
    const url = new URL(href, window.location.href);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : undefined;
  } catch { return undefined; }
}

function CodeBlock({ text, language }: { text: string; language?: string }) {
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const copied = copiedText === text;
  const [error, setError] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopiedText(text); setError(false); }
    catch { setError(true); }
  };
  return <div className="my-3 overflow-hidden rounded-[var(--radius-s)] border border-border bg-bg">
    <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-1 text-xs text-text-2">
      <span>{language?.split(/\s/)[0] || 'Code'}</span>
      <button type="button" aria-label="Copy code" onClick={() => void copy()} className="flex min-h-8 items-center gap-1 rounded px-2 hover:bg-hover">
        {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}{copied ? 'Copied' : 'Copy'}
      </button>
    </div>
    <pre className="overflow-x-auto p-3"><code>{text}</code></pre>
    {error && <p role="status" className="px-3 pb-2 text-xs text-stale">Copy failed. Select the code to copy it.</p>}
  </div>;
}

function renderTokens(tokens: Token[]): ReactNode[] {
  return tokens.map((token, key) => {
    const children = 'tokens' in token && token.tokens ? renderTokens(token.tokens) : 'text' in token ? token.text : '';
    switch (token.type) {
      case 'space': return null;
      case 'html': return <Fragment key={key}>{token.raw}</Fragment>;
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
      case 'codespan': return <code key={key}>{token.text}</code>;
      case 'code': return <CodeBlock key={key} text={token.text} language={token.lang} />;
      case 'blockquote': return <blockquote key={key}>{children}</blockquote>;
      case 'link': {
        const href = safeHref(token.href);
        return href ? <a key={key} href={href} title={token.title || undefined} target="_blank" rel="noopener noreferrer">{children}</a> : <span key={key}>{children}</span>;
      }
      case 'image': return <span key={key}>{token.text}</span>;
      case 'list': {
        const items = token.items.map((item: { tokens: Token[]; task?: boolean; checked?: boolean }, i: number) =>
          <li key={i}>{item.task && <input type="checkbox" checked={!!item.checked} disabled aria-label={item.checked ? 'Completed task' : 'Incomplete task'} />}{renderTokens(item.tokens)}</li>);
        return token.ordered ? <ol key={key} start={Number(token.start) || 1}>{items}</ol> : <ul key={key}>{items}</ul>;
      }
      case 'table': return <div key={key} className="overflow-x-auto"><table>
        <thead><tr>{token.header.map((cell: { tokens: Token[] }, i: number) => <th key={i} scope="col">{renderTokens(cell.tokens)}</th>)}</tr></thead>
        <tbody>{token.rows.map((row: { tokens: Token[] }[], i: number) => <tr key={i}>{row.map((cell, j) => <td key={j}>{renderTokens(cell.tokens)}</td>)}</tr>)}</tbody>
      </table></div>;
      default: return <span key={key}>{token.raw}</span>;
    }
  });
}

export const markdownStyles = `
      .canopy-markdown { line-height: 1.65; overflow-wrap: anywhere; }
      .canopy-markdown p { margin: var(--space-3) 0; }
      .canopy-markdown > :first-child { margin-top: 0; }
      .canopy-markdown > :last-child { margin-bottom: 0; }
      .canopy-markdown h1,.canopy-markdown h2,.canopy-markdown h3,.canopy-markdown h4,.canopy-markdown h5,.canopy-markdown h6 { font-weight: 600; line-height: 1.3; margin: var(--space-5) 0 var(--space-2); }
      .canopy-markdown h1 { font-size: 1.5em; } .canopy-markdown h2 { font-size: 1.3em; } .canopy-markdown h3 { font-size: 1.15em; }
      .canopy-markdown ul,.canopy-markdown ol { padding-left: var(--space-5); margin: var(--space-3) 0; }
      .canopy-markdown ul { list-style: disc; } .canopy-markdown ol { list-style: decimal; }
      .canopy-markdown li { margin: var(--space-1) 0; } .canopy-markdown li p { margin: 0; }
      .canopy-markdown li input { margin-right: var(--space-2); }
      .canopy-markdown a { color: var(--accent-text); text-decoration: underline; text-underline-offset: 3px; }
      .canopy-markdown code,.canopy-markdown pre { font-family: ui-monospace, monospace; font-size: .9em; }
      .canopy-markdown :not(pre) > code { background: var(--raised); border-radius: var(--radius-s); padding: 2px var(--space-1); }
      .canopy-markdown pre { margin: 0; white-space: pre; overflow-wrap: normal; } .canopy-markdown pre code { font-size: inherit; }
      .canopy-markdown blockquote { border-left: 1px solid var(--border); padding-left: var(--space-4); color: var(--text-2); }
      .canopy-markdown th,.canopy-markdown td { border-bottom: 1px solid var(--border); padding: var(--space-2) var(--space-3); text-align: left; }
      .canopy-markdown hr { border: 0; border-top: 1px solid var(--border); margin: var(--space-5) 0; }
    `;

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return <div className="canopy-markdown min-w-0 break-words">
    {renderTokens(marked.lexer(text))}
  </div>;
});
