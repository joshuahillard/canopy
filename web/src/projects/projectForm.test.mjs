import test from 'node:test';
import assert from 'node:assert/strict';
import { nameKeywords, newProjectBody } from './projectForm.ts';

test('keywords default to the name words', () => {
  assert.deepEqual(nameKeywords('Zendesk Self-Service'), ['zendesk', 'self', 'service']);
  assert.deepEqual(nameKeywords('QA of QA'), []);
});

test('the form sends a topic and no folder when the folder is blank', () => {
  assert.deepEqual(newProjectBody({ name: ' Zendesk Self-Service ', host: 'MAIN-PC', folder: '  ', color: null, chatsAbout: 'zendesk, , macros ' }),
    { name: 'Zendesk Self-Service', host: 'MAIN-PC', color: null, topic: { keywords: ['zendesk', 'macros'] } });
});

test('a folder project with no keywords sends neither a blank folder nor a topic', () => {
  assert.deepEqual(newProjectBody({ name: 'Canopy', host: 'MAIN-PC', folder: ' /Users/j/canopy ', color: 'teal', chatsAbout: '' }),
    { name: 'Canopy', host: 'MAIN-PC', color: 'teal', folder: '/Users/j/canopy' });
});
