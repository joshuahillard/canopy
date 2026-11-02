/** Scroll to the previous or next message Josh sent, relative to the top of the visible conversation. */
export function stepTurn(scroller: HTMLElement | null, dir: 1 | -1, reduced: boolean) {
  if (!scroller) return;
  const view = scroller.getBoundingClientRect();
  const mine = [...scroller.querySelectorAll<HTMLElement>('[data-mine]')];
  // A message we just scrolled to sits 16 px below the top; the bands on either side skip past it.
  const target = dir > 0
    ? mine.find((el) => el.getBoundingClientRect().top > view.top + 28)
    : [...mine].reverse().find((el) => el.getBoundingClientRect().top < view.top + 8);
  if (!target) return;
  scroller.scrollBy({ top: target.getBoundingClientRect().top - view.top - 16, behavior: reduced ? 'auto' : 'smooth' });
  target.classList.remove('aw-jump-flash');
  void target.offsetWidth;
  target.classList.add('aw-jump-flash');
}
