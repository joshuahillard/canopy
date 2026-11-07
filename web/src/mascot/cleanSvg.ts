// @ts-expect-error the .mjs contract has no web declaration; its types live in shared/svgAllow.d.ts
import * as impl from '../../../shared/svgAllow.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ELEMENTS = impl.SVG_ELEMENTS as ReadonlySet<string>;
const attrError = impl.svgAttrError as (name: string, value: string) => string | null;

/** Drops every element, attribute and node outside the allowlist, in place. */
function clean(el: Element): void {
  for (const a of Array.from(el.attributes)) if (attrError(a.name, a.value)) el.removeAttribute(a.name);
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) continue;
    const c = child as Element;
    if (child.nodeType === Node.ELEMENT_NODE && c.namespaceURI === SVG_NS && ELEMENTS.has(c.localName)) clean(c);
    else el.removeChild(child);
  }
}

/** Parses a theme's mascot.svg as XML (never as HTML) and returns the cleaned root, or null when it is not a valid SVG. */
export function parseMascot(text: string): SVGSVGElement | null {
  const src = /<svg\b[^>]*\sxmlns\s*=/.test(text) ? text : text.replace(/<svg\b/, `<svg xmlns="${SVG_NS}"`);
  const doc = new DOMParser().parseFromString(src, 'image/svg+xml');
  const root = doc.documentElement;
  if (doc.getElementsByTagName('parsererror').length || root.localName !== 'svg' || root.namespaceURI !== SVG_NS) return null;
  clean(root);
  return root as unknown as SVGSVGElement;
}

/** Copies of the mascot's children for one Duck, with `{id}` in attribute values made unique. */
export function stampMascot(root: SVGSVGElement, id: string): Node[] {
  return Array.from(root.childNodes, (n) => {
    const copy = document.importNode(n, true);
    if (copy.nodeType === Node.ELEMENT_NODE) for (const el of [copy as Element, ...Array.from((copy as Element).querySelectorAll('*'))]) {
      for (const a of Array.from(el.attributes)) if (a.value.includes('{id}')) el.setAttribute(a.name, a.value.replaceAll('{id}', id));
    }
    return copy;
  });
}
