import { test } from 'node:test';
import assert from 'node:assert/strict';
import { githubHtmlToMarkdown, githubRelativeTimes, parseGithubCommentBody, stripGithubHtmlComments } from './githubCommentBody.ts';

test('strip HTML comments and relative-time', () => {
  assert.equal(stripGithubHtmlComments('a<!-- hidden -->b'), 'ab');
  assert.equal(githubRelativeTimes('<relative-time datetime="2020-01-01T00:00:00Z"></relative-time>'), '2020-01-01');
  assert.equal(githubRelativeTimes('<relative-time datetime="2020-01-01T00:00:00Z">yesterday</relative-time>'), 'yesterday');
});

test('details become segments; script tags are dropped', () => {
  const raw = 'intro<!-- x --><details><summary>Log</summary><pre>line</pre></details><script>alert(1)</script>';
  const segs = parseGithubCommentBody(raw);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].kind, 'text');
  assert.equal(segs[0].text, 'intro');
  assert.equal(segs[1].kind, 'details');
  assert.equal(segs[1].summary, 'Log');
  assert.match(segs[1].body, /line/);
  assert.doesNotMatch(githubHtmlToMarkdown(raw), /script|alert/);
});
