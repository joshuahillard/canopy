import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('a finished send clears the composer only when it still holds the sent text', () => {
  const v = src('./CanopyView.tsx');
  assert.match(v, /const sent = text;[\s\S]*sendCanopyMessage\(canopy\.id, sent\)[\s\S]*setText\(\(now\) => \(now === sent \? '' : now\)\);/);
  assert.doesNotMatch(v, /setText\(''\)/);
});

test('each Canopy keeps its own draft', () => {
  assert.match(src('./CanopyView.tsx'), /<ChatPane key=\{canopy\.id\} /);
});

test('Enter that confirms an input method candidate does not send, including the WebKit keyCode 229 Enter', async () => {
  const v = src('./CanopyView.tsx');
  assert.match(v, /e\.key === 'Enter' && !e\.shiftKey && !composing\(e\.nativeEvent\)/);
  assert.match(v, /import \{ composing \} from '\.\.\/shortcuts';/);
  const { composing } = await import('../shortcuts.ts');
  assert.equal(composing({ isComposing: false, keyCode: 229 }), true);
  assert.equal(composing({ isComposing: false, keyCode: 13 }), false);
});

test('a Branches card opens the live chat key of its session', () => {
  assert.match(src('./CanopyDetails.tsx'), /\?chat=\$\{encodeURIComponent\(liveKey\(r\.sessionId\)\)\}/);
});

test('the Canopy model setting offers only Claude models, since its runner is the Claude CLI', () => {
  const s = src('./CanopySettings.tsx');
  assert.doesNotMatch(s, /ModelPicker/);
  assert.match(s, /const CLAUDE_MODELS = MODELS\.filter\(\(m\) => m\.engine === 'claude'\);/);
  assert.match(s, /CLAUDE_MODELS\.map\(\(m\) => <option key=\{m\.id\} value=\{m\.id\}>/);
});

test('automations in a Canopy: the mode switch swaps the chat for the lazy page scoped to this Canopy', () => {
  const v = src('./CanopyView.tsx');
  assert.match(v, /lazy\(\(\) => import\('\.\.\/automations\/AutomationsPage'\)/);
  assert.match(v, /<AutomationsPage canopy=\{canopy\.id\} /);
  assert.match(src('./api.ts'), /ownerOf\(h, owner\.current\.canopies \?\? \[\], folderOf\) === id/);
});

test('the Roots file is called Roots on screen and on the /roots route', () => {
  assert.match(src('./api.ts'), /\/roots`/);
  assert.doesNotMatch(src('./CanopyFiles.tsx') + src('./CanopySettings.tsx') + src('./CanopyDetails.tsx'), /SOUL|Soul|soul/);
});
