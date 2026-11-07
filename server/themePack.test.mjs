import test from "node:test";
import assert from "node:assert/strict";
import { validatePack, artUrlError, MAX_CSS, MAX_SVG } from "./themePack.mjs";

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8z"/></svg>';
const PNG = "data:image/png;base64,iVBORw0KGgo=";
const ok = (pack) => { const r = validatePack(pack); assert.equal(r.ok, true, r.errors?.join("; ")); return r.pack; };
const bad = (pack, re) => {
  const r = validatePack(pack);
  assert.equal(r.ok, false, JSON.stringify(pack).slice(0, 80));
  if (re) assert.match(r.errors.join("; "), re);
};

test("a valid pack passes and defaults files and art", () => {
  const p = ok({ css: ".a { background: url(art/c.jpg) } .b { fill: url(#g) } .c { mask: url(\"drift/h.svg\") }", files: { "drift/h.svg": SVG, "art/head-0-20.png": PNG }, art: { "art/c.jpg": "https://example.com/c.jpg" } });
  assert.deepEqual(Object.keys(p.files), ["drift/h.svg", "art/head-0-20.png"]);
  assert.deepEqual(ok({ css: "a{color:red}" }).files, {});
  ok({});
});

test("pack shape errors", () => {
  bad(null, /object/);
  bad([], /object/);
  bad({ other: 1 }, /not allowed/);
  bad({ css: 5 }, /text/);
  bad({ files: [] }, /object/);
  bad({ art: "x" }, /object/);
});

test("file names are limited to one folder and image extensions", () => {
  for (const name of ["a.txt", "../a.svg", "a/b/c.svg", "A.svg", "/a.svg", "a b.svg", "theme.css", "a.svg.js", "a\\b.svg"]) bad({ files: { [name]: SVG } }, /not allowed/);
  ok({ files: { "mascot.svg": SVG, "a-b/c_d.webp": "data:image/webp;base64,AAAA", "x.jpg": "data:image/jpeg;base64,AAAA", "y.gif": "data:image/gif;base64,AAAA" } });
});

test("image files must be base64 data URLs", () => {
  bad({ files: { "a.png": "https://example.com/a.png" } }, /data:image/);
  bad({ files: { "a.png": "data:text/html;base64,AAAA" } }, /data:image/);
  bad({ files: { "a.png": "data:image/svg+xml;base64,AAAA" } }, /data:image/);
  bad({ files: { "a.png": 5 } }, /text/);
});

test("CSS rejections", () => {
  const css = (c) => ({ css: c, files: { "a.svg": SVG } });
  for (const c of ["@import url(a.svg);", "@IMPORT 'x';", "a{width:expression(1)}", "a{background:url(javascript:alert(1))}", "a{behavior:url(x)}", "a{-moz-binding:x}", "a{content:\"\\41\"}", "a{b:image-set(\"a.svg\" 1x)}"]) bad(css(c));
  bad(css(".a { background: url(https://evil.example/x.png) }"), /not a file/);
  bad(css(".a { background: url(//evil.example/x.png) }"), /not a file/);
  bad(css(".a { background: url(missing.svg) }"), /not a file/);
  bad(css(".a { background: url(/theme/x/a.svg) }"), /not a file/);
  bad(css(".a { background: url(data:image/png;base64,AAAA) }"), /not a file/);
  bad(css(".a { background: url(a.svg }"), /plain file name/);
  ok(css(".a { background: url('a.svg') } .b { background: url( \"a.svg\" ) } .c { fill: url(#x) }"));
  bad({ css: "a{}".padEnd(MAX_CSS + 1, " ") }, /96 KB/);
  ok({ css: "a{}".padEnd(MAX_CSS, " ") });
});

test("SVG rejections", () => {
  const svg = (s) => ({ files: { "a.svg": s } });
  const evil = [
    "<svg><script>alert(1)</script></svg>", "<svg><SCRIPT/></svg>", "<svg><foreignObject/></svg>", "<svg><iframe/></svg>", "<svg><embed/></svg>", "<svg><object/></svg>",
    "<!DOCTYPE svg><svg/>", "<!ENTITY x 'y'><svg/>", '<svg onload="x()"/>', "<svg ONCLICK = 'x'/>", '<svg><a href="javascript:x()"/></svg>',
    '<svg><use href="https://evil.example/a.svg#x"/></svg>', '<svg><use xlink:href="a.svg#x"/></svg>', "<svg><image href='data:image/png;base64,AAAA'/></svg>",
    '<svg><rect fill="url(https://evil.example/x)"/></svg>', '<svg><style>@import "x";</style></svg>', '<svg><rect style="fill:url(x.svg)"/></svg>',
  ];
  for (const s of evil) bad(svg(s));
  ok(svg('<svg><defs><linearGradient id="g"/></defs><use href="#g"/><use xlink:href="#g"/><rect fill="url(#g)" style="fill:url(\'#g\')"/></svg>'));
  bad(svg("<svg>" + "x".repeat(MAX_SVG) + "</svg>"), /64 KB/);
});

test("art URLs need an https named host", () => {
  for (const u of ["http://example.com/a.png", "https://127.0.0.1/a.png", "https://10.0.0.5/a.png", "https://[::1]/a.png", "https://localhost/a.png", "https://printer.local/a.png", "https://intranet/a.png", "https://u:p@example.com/a.png", "https://example.com:8443/a.png", "ftp://example.com/a.png", "nope", "https://2130706433/a.png"]) {
    assert.ok(artUrlError(u), u);
    bad({ art: { "art/a.png": u } });
  }
  assert.equal(artUrlError("https://upload.wikimedia.org/a.png"), null);
  bad({ art: { "art/a.png": 5 } }, /URL string/);
  bad({ art: { "art/a.svg": "https://example.com/a.svg" } }, /not allowed/);
  bad({ art: { "../a.png": "https://example.com/a.png" } }, /not allowed/);
  bad({ files: { "a.png": PNG }, art: { "a.png": "https://example.com/a.png" } }, /both/);
});

test("art URLs strip a trailing dot before the localhost check", () => {
  for (const u of ["https://localhost./a.png", "https://foo.localhost./a.png", "https://printer.local./a.png", "https://LOCALHOST/a.png"]) assert.ok(artUrlError(u), u);
  assert.equal(artUrlError("https://example.com./a.png"), null);
});

test("SVG allowlist: only listed elements and attributes pass", () => {
  const svg = (s) => ({ files: { "a.svg": s } });
  const evil = [
    "<svg><style>a{fill:red}</style></svg>", "<svg><image href='#a'/></svg>", "<svg><a href='#a'/></svg>", "<svg><animate/></svg>", "<svg><set/></svg>", "<svg><filter/></svg>", "<svg><text>x</text></svg>",
    '<svg><rect filter="url(#f)"/></svg>', '<svg><rect data-x="1"/></svg>', '<svg><rect onclick="x()"/></svg>', '<svg><rect fill="red" fill="blue"/></svg>',
    "<svg>&lt;&bogus;</svg>", "<svg>&#106;</svg>", '<svg><rect id="&#106;avascript:"/></svg>', "<svg><title>&xxe;</title></svg>",
    "<svg><![CDATA[x]]></svg>", "<svg><?php x ?></svg>", "<svg><g></svg>", "<svg></g></svg>", "<svg/><svg/>", "<g/>", "text<svg/>", "<svg><svg:g/></svg>",
    '<svg><use href="#a" xlink:href="http://x"/></svg>', '<svg><rect style="fill:url(//x)"/></svg>', '<svg><rect style="fill:red\\41"/></svg>',
  ];
  for (const s of evil) bad(svg(s));
  ok(svg('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 8 8"><!-- c --><title>a &amp; b</title><desc/><defs><radialGradient id="r"><stop offset="0" stop-color="red"/></radialGradient><clipPath id="c"><rect width="4" height="4"/></clipPath><mask id="m"/></defs><symbol id="s"/><g clip-path="url(#c)" transform="rotate(4)"><ellipse cx="1" cy="1" rx="1" ry="1"/><line x1="0" y1="0" x2="1" y2="1" stroke="red"/><polyline points="0,0 1,1"/><polygon points="0,0 1,1 2,0"/><use href="#s"/></g></svg>'));
});
