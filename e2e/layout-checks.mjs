// Reusable layout checks (rule C-8). Each returns a list of violation strings; empty means pass.
// They run in the page, so they read computed styles and boxes at the project's viewport.

export const noHorizontalScroll = (page, selectors = ['main', 'aside', 'nav', '[role="main"]', 'section[aria-label]']) => page.evaluate((sels) => {
  const bad = [];
  const desc = (e) => e.tagName.toLowerCase() + (e.getAttribute('aria-label') ? `[${e.getAttribute('aria-label')}]` : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.split(' ')[0] : '');
  const de = document.documentElement;
  if (de.scrollWidth > de.clientWidth + 1) bad.push(`document scrollWidth ${de.scrollWidth} > clientWidth ${de.clientWidth}`);
  for (const el of document.querySelectorAll(sels.join(','))) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const ox = getComputedStyle(el).overflowX;
    if (ox === 'auto' || ox === 'scroll' || el.scrollWidth <= el.clientWidth + 1) continue;
    // Decorative, aria-hidden layers (the duck stage) widen scrollWidth without showing anything; measure what a person can see.
    let right = r.left;
    for (const c of el.querySelectorAll('*')) {
      if (c.closest('[aria-hidden]')) continue;
      const cr = c.getBoundingClientRect();
      if (cr.width && cr.height) right = Math.max(right, cr.right);
    }
    if (right > r.right + 1) bad.push(`${desc(el)} content reaches ${Math.round(right)} past right edge ${Math.round(r.right)}`);
  }
  return bad;
}, selectors);

/** Text elements inside `scope` whose box extends past the nearest clipping ancestor or the scope itself. */
export const noClipping = (page, scope) => page.evaluate((sel) => {
  const bad = [];
  const desc = (e) => e.tagName.toLowerCase() + (e.getAttribute('aria-label') ? `[${e.getAttribute('aria-label')}]` : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.split(' ')[0] : '');
  for (const root of document.querySelectorAll(sel)) {
    const rr = root.getBoundingClientRect();
    if (!rr.width) continue;
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || el.classList.contains('sr-only')) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === 'hidden') continue;
      let box = rr;
      let hiddenY = false;
      for (let a = el.parentElement; a; a = a.parentElement) {
        const ac = getComputedStyle(a);
        if (ac.overflowX !== 'visible' || ac.overflowY !== 'visible') { box = a.getBoundingClientRect(); hiddenY = ac.overflowY === 'hidden' || ac.overflowY === 'clip'; break; }
      }
      const over = Math.max(box.left - r.left, r.right - box.right, rr.left - r.left, r.right - rr.right);
      const overY = hiddenY ? Math.max(box.top - r.top, r.bottom - box.bottom) : 0;
      const sw = el.scrollWidth - el.clientWidth;
      if (over > 1 || overY > 1 || (sw > 1 && cs.textOverflow !== 'ellipsis' && cs.overflowX !== 'visible')) {
        bad.push(`${desc(el)} "${el.textContent.trim().slice(0, 30)}" out by x ${over.toFixed(1)} y ${overY.toFixed(1)} scroll ${sw}`);
      }
    }
  }
  return bad.slice(0, 8);
}, scope);

/** Visible boxes matching `a` must not intersect visible boxes matching `b`. */
export const noOverlap = (page, a, b) => page.evaluate(([sa, sb]) => {
  // What shows: a rect is cut to every scrolling or hidden ancestor, so a row scrolled out of its list overlaps nothing.
  const shown = (e) => {
    let { left, right, top, bottom } = e.getBoundingClientRect();
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = getComputedStyle(p);
      if (o.overflowY === 'visible' && o.overflowX === 'visible') continue;
      const r = p.getBoundingClientRect();
      left = Math.max(left, r.left); right = Math.min(right, r.right); top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom);
    }
    return { left, right, top, bottom, width: right - left, height: bottom - top };
  };
  const vis = (s) => [...document.querySelectorAll(s)].map((e) => [e, shown(e)]).filter(([, r]) => r.width > 0 && r.height > 0);
  const name = (e) => (e.getAttribute('aria-label') || e.getAttribute('data-chat') || e.className || e.tagName).toString().slice(0, 40);
  const bad = [];
  for (const [ea, ra] of vis(sa)) for (const [eb, rb] of vis(sb)) {
    if (ea === eb || ea.contains(eb) || eb.contains(ea)) continue;
    const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
    const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
    if (w > 1 && h > 1) bad.push(`${name(ea)} overlaps ${name(eb)} by ${w.toFixed(0)}x${h.toFixed(0)}`);
  }
  return bad.slice(0, 5);
}, [a, b]);

export const tabWidths = (page, selector = '.aw-tabbar button.aw-tab[role="tab"]', min = 120, max = 200) => page.evaluate(([s, lo, hi]) =>
  [...document.querySelectorAll(s)].map((e) => [e, e.getBoundingClientRect().width]).filter(([, w]) => w > 0 && (w < lo - 0.5 || w > hi + 0.5))
    .map(([e, w]) => `tab "${e.textContent.trim().slice(0, 25)}" is ${w.toFixed(1)} px (want ${lo} to ${hi})`), [selector, min, max]);

/** Every `inner` inside an `outer` stays within the outer box. */
export const fitsInside = (page, inner, outer) => page.evaluate(([i, o]) => {
  const bad = [];
  for (const out of document.querySelectorAll(o)) {
    const ro = out.getBoundingClientRect();
    if (!ro.width) continue;
    for (const el of out.querySelectorAll(i)) {
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      const d = Math.max(ro.left - r.left, r.right - ro.right, ro.top - r.top, r.bottom - ro.bottom);
      if (d > 1) bad.push(`${i} escapes ${o} by ${d.toFixed(1)} px`);
    }
  }
  return bad.slice(0, 5);
}, [inner, outer]);

export const minFontSize = (page, min = 11.5) => page.evaluate((lo) => {
  const bad = new Map();
  for (const el of document.body.querySelectorAll('*')) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (!r.width || !r.height || cs.visibility === 'hidden' || ['SCRIPT', 'STYLE'].includes(el.tagName)) continue;
    const fs = parseFloat(cs.fontSize);
    if (fs < lo - 0.01) {
      const k = `${el.tagName.toLowerCase()}.${(typeof el.className === 'string' ? el.className : '').split(' ')[0]} ${fs}px`;
      if (!bad.has(k)) bad.set(k, el.textContent.trim().slice(0, 25));
    }
  }
  return [...bad].map(([k, t]) => `${k} "${t}"`).slice(0, 10);
}, min);

/** Primary text must be at least as light as #e0e0e0 in dark theme. */
export const primaryTextColor = (page, selectors = ['body', '[data-chat] .line-clamp-2']) => page.evaluate((sels) => {
  const lum = (r, g, b) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const l0 = lum(0xe0, 0xe0, 0xe0);
  const bad = [];
  for (const s of sels) {
    const el = [...document.querySelectorAll(s)].find((e) => e.getBoundingClientRect().width > 0 && (s === 'body' || e.textContent.trim()));
    if (!el) { if (s === 'body') bad.push(`${s}: no visible element`); continue; }
    const m = getComputedStyle(el).color.match(/[\d.]+/g).map(Number);
    if (lum(m[0], m[1], m[2]) < l0 - 1e-4) bad.push(`${s} color rgb(${m.slice(0, 3).join(',')}) is dimmer than #e0e0e0`);
  }
  return bad;
}, selectors);
