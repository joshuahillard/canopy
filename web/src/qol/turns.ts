/** Scroll to the previous or next message Josh sent, relative to the top of the visible conversation. */
/** Returns false when no message of yours lies that way among the turns on screen. */
export function stepTurn(scroller: HTMLElement | null, dir: 1 | -1): boolean {
  if (!scroller) return false;
  const view = scroller.getBoundingClientRect();
  const mine = [...scroller.querySelectorAll<HTMLElement>('[data-mine]')];
  // A message we just scrolled to sits 16 px below the top; the bands on either side skip past it.
  const target = dir > 0
    ? mine.find((el) => el.getBoundingClientRect().top > view.top + 28)
    : [...mine].reverse().find((el) => el.getBoundingClientRect().top < view.top + 8);
  if (!target) return false;
  // Jump at once: a smooth scroll still running would make a quick second press find the same message.
  scroller.scrollBy({ top: target.getBoundingClientRect().top - view.top - 16, behavior: 'auto' });
  target.classList.remove('aw-jump-flash');
  void target.offsetWidth;
  target.classList.add('aw-jump-flash');
  return true;
}
