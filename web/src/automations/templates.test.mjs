import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUTOMATION_TEMPLATE_CATEGORIES, AUTOMATION_TEMPLATES, templatesForCategory } from './templates.ts';
import { TRIGGER_EVENTS, TRIGGER_KINDS, draftFromTemplate, validate } from './model.ts';

test('popular examples keep their real category too', () => {
  assert.deepEqual(templatesForCategory('popular').map((t) => t.id), ['hunt-regressions', 'second-look-prs', 'plan-new-issues', 'morning-brief']);
  assert.ok(templatesForCategory('quality').some((t) => t.popular));
  assert.ok(templatesForCategory('intake').some((t) => t.popular));
});
test('every category has examples and every template is complete', () => {
  assert.equal(AUTOMATION_TEMPLATES.length, 13);
  for (const c of AUTOMATION_TEMPLATE_CATEGORIES) assert.ok(templatesForCategory(c.id).length > 0, c.id);
  assert.equal(new Set(AUTOMATION_TEMPLATES.map((t) => t.id)).size, 13);
  for (const t of AUTOMATION_TEMPLATES) assert.ok(t.prompt.trim() && t.name && t.description && t.icon && t.triggerLabel, t.id);
});
test('templates only use supported trigger kinds and known events, and make valid drafts', () => {
  const supported = TRIGGER_KINDS.filter((k) => k.supported).map((k) => k.id);
  for (const t of AUTOMATION_TEMPLATES) {
    assert.ok(supported.includes(t.trigger.kind), t.id);
    assert.ok(TRIGGER_EVENTS[t.trigger.kind].some((e) => e.id === t.trigger.event), t.id);
    assert.equal(validate(draftFromTemplate(t, '/r')), null, t.id);
  }
});
