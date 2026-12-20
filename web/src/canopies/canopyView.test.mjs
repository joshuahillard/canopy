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
  assert.match(src('./api.ts'), /ownerOf\(h, canopies, folderOf\) === id/);
});

test('the Roots file is called Roots on screen and on the /roots route', () => {
  assert.match(src('./api.ts'), /\/roots`/);
  assert.doesNotMatch(src('./CanopyFiles.tsx') + src('./CanopySettings.tsx') + src('./CanopyDetails.tsx'), /SOUL|Soul|soul/);
});

test('the Seasons tab is read only: no prompt editor, remove or create form, and no run now', () => {
  const h = src('./Habits.tsx');
  assert.doesNotMatch(h, /setHabitPrompt|createHabit|removeHabit|runHabit|<textarea|Run now/);
  assert.doesNotMatch(src('./api.ts'), /setHabitPrompt|createHabit|removeHabit/);
  assert.doesNotMatch(src('./CanopyDetails.tsx'), /NewHabitPage|HabitPage/);
});

test('a season sits in one bucket: Paused first, then a due time, and the rest are watching', () => {
  const h = src('./Habits.tsx');
  assert.match(h, /const bucketOf = [^\n]*!h\.enabled \? 'paused' : h\.nextDue \? 'upcoming' : 'watching'/);
  assert.match(h, /habits\.filter\(\(h\) => bucketOf\(h\) === b\)/);
  assert.match(h, /nextLine\(h\)/);
  assert.doesNotMatch(h, /No upcoming run/);
});

test('a season row opens the Seasons page on that season, and its run link comes from runLink', () => {
  const h = src('./Habits.tsx');
  assert.match(h, /new URLSearchParams\(\{ view: 'automations' \}\)/);
  assert.match(h, /q\.set\('canopy', canopy\);[\s\S]*q\.set\('id', id\);/);
  assert.match(h, /new PopStateEvent\('popstate'\)/);
  assert.match(h, /onClick=\{\(\) => openSeasons\(canopy, h\.id\)\}/);
  assert.match(h, /runLink\(last\)/);
  assert.match(h, /statusWord\(last\)/);
  assert.match(h, /Manage in Seasons/);
});

test('the Overview lists the server run cards and says "No runs yet." only when there are none', () => {
  const d = src('./CanopyDetails.tsx');
  assert.match(d, /\{!chat\?\.runs\.length && <p className="cn-meta">No runs yet\.<\/p>\}/);
  assert.match(d, /chat\?\.runs\.slice\(0, 5\)\.map/);
});

test('season runs stay out of the Canopy chat feed; they show in Overview and the Seasons tab', () => {
  assert.match(src('./CanopyView.tsx'), /chat\.runs\.filter\(\(r\) => r\.kind !== 'season'\)/);
});
