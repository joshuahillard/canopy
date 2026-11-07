// The one SVG allowlist for theme packs. The server checks installed files with it and the app checks the mascot with it again before drawing.
export const SVG_ELEMENTS = new Set(["svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon", "defs", "linearGradient", "radialGradient", "stop", "clipPath", "mask", "use", "title", "desc", "symbol"]);

export const SVG_ATTRS = new Set([
  "id", "class", "style", "viewBox", "xmlns", "xmlns:xlink", "preserveAspectRatio", "version", "transform",
  "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "fr", "width", "height", "d", "points", "pathLength",
  "fill", "fill-opacity", "fill-rule", "clip-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin",
  "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "opacity", "color", "display", "visibility", "vector-effect", "paint-order",
  "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform", "spreadMethod", "clip-path", "mask", "clipPathUnits",
  "maskUnits", "maskContentUnits", "href", "xlink:href",
]);

/** Why an attribute may not stay, or null. Names are case-sensitive, as in XML. */
export function svgAttrError(name, value) {
  const v = String(value);
  if (!SVG_ATTRS.has(name)) return `attribute ${name} is not allowed`;
  if ((name === "href" || name === "xlink:href") && !v.startsWith("#")) return "a link must start with #";
  if (/url\s*\(\s*(?!["']?#)/i.test(v)) return "a url( must start with #";
  if (/javascript:|@import|expression\s*\(|[\\]/i.test(v)) return `attribute ${name} has a banned value`;
  return null;
}
