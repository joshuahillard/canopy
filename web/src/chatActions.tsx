import { useEffect, useRef, useState } from 'react';
import { Check, Copy, FileText, Link, Network, Quote, RotateCcw } from 'lucide-react';
import { useReducedMotionLive } from './ui/motion';
import { markdownToPlainText } from './markdown';

export const isAutomaticContinuation = (text: string) => /^Continuing[.!…]*$/i.test(text.trim());

export function ChatActions({ text, mine, onQuote, onRetry, onOpenTree, link }: {
  text: string; mine?: boolean; onQuote?: (text: string) => void; onRetry?: () => void; onOpenTree?: () => void; link?: string;
}) {
  const reduced = useReducedMotionLive();
  const [copied, setCopied] = useState<'markdown' | 'plain' | 'link' | null>(null);
  const [error, setError] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async (format: 'markdown' | 'plain' | 'link') => {
    try {
      await navigator.clipboard.writeText(format === 'link' ? link! : format === 'plain' ? markdownToPlainText(text) : text);
      clearTimeout(timer.current);
      setCopied(format); setError(false);
      timer.current = setTimeout(() => setCopied(null), 1500);
    } catch { setError(true); }
  };
  const actions = [
    { label: copied === 'markdown' ? 'Copied' : 'Copy', icon: copied === 'markdown' ? Check : Copy, run: () => void copy('markdown') },
    ...(mine ? [] : [{ label: copied === 'plain' ? 'Copied' : 'Copy as plain text', icon: copied === 'plain' ? Check : FileText, run: () => void copy('plain') }]),
    ...(link ? [{ label: copied === 'link' ? 'Link copied' : 'Copy link to this reply', icon: copied === 'link' ? Check : Link, run: () => void copy('link') }] : []),
    ...(onQuote ? [{ label: 'Quote in reply', icon: Quote, run: () => onQuote(text) }] : []),
    ...(onRetry ? [{ label: mine ? 'Rerun' : 'Retry', icon: RotateCcw, run: onRetry }] : []),
    ...(onOpenTree ? [{ label: 'Show agents', icon: Network, run: onOpenTree }] : []),
  ];
  return <div className={mine ? 'mt-1.5 -mr-1.5' : 'mt-1.5 -ml-1.5'}>
    <div role="group" aria-label={mine ? 'Message actions' : 'Reply actions'} data-reduced-motion={reduced || undefined} className={`canopy-reply-actions [@media(hover:none)]:opacity-100 flex items-center gap-1 text-text-2${mine ? ' justify-end' : ''}`}>
      {actions.map(({ label, icon: Icon, run }, i) => <button key={i} type="button" title={label} aria-label={label} onClick={run}
        className="inline-flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-[var(--radius-s)] text-text-2 hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text">
        <Icon size={16} aria-hidden />
      </button>)}
    </div>
    <span role="status" className="sr-only">{copied ? 'Copied' : ''}</span>
    {error && <p role="status" className="mt-1 text-xs text-stale">Copy failed. Select the reply text to copy it.</p>}
  </div>;
}
