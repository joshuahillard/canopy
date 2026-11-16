import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { attachmentDisplayOf, chipMeta, fileTypeBadge, canTextPreview } from './attachmentDisplay.logic.mjs';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('attachmentDisplay defaults to chips', () => {
  assert.equal(attachmentDisplayOf(undefined), 'chips');
  assert.equal(attachmentDisplayOf('chips'), 'chips');
  assert.equal(attachmentDisplayOf('cards'), 'cards');
  assert.equal(attachmentDisplayOf('other'), 'chips');
});

test('Settings readSettings coerces attachment display', () => {
  assert.match(src('./Settings.tsx'), /attachmentDisplay: attachmentDisplayOf\(p\.attachmentDisplay\)/);
});

test('chipMeta covers ready, uploading and error', () => {
  assert.match(chipMeta({ state: 'ready', size: 2048 }), /KB/);
  assert.equal(chipMeta({ state: 'uploading', size: 1, progress: 62 }), '62%');
  assert.equal(chipMeta({ state: 'error', size: 1, error: 'Over 20 MB' }), 'Over 20 MB');
});

test('fileTypeBadge uses extension', () => {
  assert.equal(fileTypeBadge('screenshot.png', 'image/png'), 'PNG');
  assert.equal(fileTypeBadge('Composer.ts', 'text/typescript'), 'TS');
});

test('canTextPreview allows small code files', () => {
  assert.equal(canTextPreview('a.ts', 'text/plain', 100), true);
  assert.equal(canTextPreview('big.zip', 'application/zip', 100), false);
});

test('Appearance exposes Attachments segmented control', () => {
  assert.match(src('./Settings.tsx'), /label="Attachments"/);
  assert.match(src('./Settings.tsx'), /attachmentDisplay/);
  assert.match(src('./Settings.tsx'), /attachmentDisplay: attachmentDisplayOf/);
});

test('ComposerAttachments switches renderers live from settings', () => {
  const c = src('./ComposerAttachments.tsx');
  assert.match(c, /useSettings/);
  assert.match(c, /AttachmentCards/);
  assert.match(c, /AttachmentChips/);
  assert.match(c, /placement === 'outside'/);
});

test('chips renderer marks error and height token', () => {
  const c = src('./AttachmentChips.tsx');
  assert.match(c, /aw-att-chip-err/);
  assert.match(c, /var\(--att-chip-h\)/);
  assert.match(c, /chipMeta/);
});

test('cards renderer covers upload bar and error edge', () => {
  const c = src('./AttachmentCards.tsx');
  assert.match(c, /aw-att-card-err/);
  assert.match(c, /aw-att-progress/);
  assert.match(c, /Uploading/);
  assert.match(c, /textPreview/);
});
