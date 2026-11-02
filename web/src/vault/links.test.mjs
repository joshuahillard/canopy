import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkVault, isObsidianHref } from './links.ts';

const v = { name: 'Library Nook', path: String.raw`C:\Users\joshb\Documents\Library Nook` };
const u = (f) => `obsidian://open?vault=Library%20Nook&file=${encodeURIComponent(f)}`;

test('wikilinks', () => {
  assert.equal(linkVault('see [[Home Setup]]', v), `see [Home Setup](${u('Home Setup')})`);
  assert.equal(linkVault('[[Home Setup|here]]', v), `[here](${u('Home Setup')})`);
  assert.equal(linkVault('[[Home Setup#Notes to recover|Source]]', v), `[Source](${u('Home Setup')}${encodeURIComponent('#Notes to recover')})`);
});

test('absolute paths, both slash styles and drive case', () => {
  assert.equal(linkVault(String.raw`at C:\Users\joshb\Documents\Library Nook\10 Hub\A B.md now`, v), `at [10 Hub/A B](${u('10 Hub/A B')}) now`);
  assert.equal(linkVault('c:/Users/joshb/Documents/Library Nook/x.md.', v), `[x](${u('x')}).`);
  assert.equal(linkVault('C:/Other/x.md', v), 'C:/Other/x.md');
  assert.equal(linkVault('C:/Users/joshb/Documents/Library Nook/x.mdx', v), 'C:/Users/joshb/Documents/Library Nook/x.mdx');
});

test('skips code', () => {
  const s = '```\n[[A]]\n```\nand `[[B]]` but [[C]]';
  assert.equal(linkVault(s, v), `\`\`\`\n[[A]]\n\`\`\`\nand \`[[B]]\` but [C](${u('C')})`);
});

test('no vault leaves input unchanged', () => {
  assert.equal(linkVault('[[A]]', { name: null, path: null }), '[[A]]');
  assert.ok(isObsidianHref('obsidian://open?x'));
  assert.ok(!isObsidianHref('https://x'));
});
