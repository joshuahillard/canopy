import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

const bundle = await build({
  stdin: {
    contents: "export { newChatChoices, folderModel } from './NewSession.tsx'; export { readSettings, forgetChangedDefaults, REMEMBERED } from './Settings.tsx'; export { onHost, projectPrefs, hiddenEngines } from './ModelPicker.tsx';",
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
  },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { newChatChoices, folderModel, readSettings, forgetChangedDefaults, REMEMBERED, onHost, projectPrefs, hiddenEngines } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const defaults = { model: 'claude-opus-5-5', permissionMode: 'acceptEdits', cwd: 'C:/Users/j/proj' };
const loadFrom = (saved) => (key) => saved[key] ?? '';

test('a Full access default in Settings applies to a new chat; a remembered Full access does not', () => {
  assert.equal(newChatChoices(loadFrom({}), { ...defaults, permissionMode: 'bypassPermissions' }).mode, 'bypassPermissions');
  assert.equal(newChatChoices(loadFrom({ [REMEMBERED.permissionMode]: 'bypassPermissions' }), defaults).mode, 'acceptEdits');
  assert.equal(newChatChoices(loadFrom({ [REMEMBERED.permissionMode]: 'plan' }), defaults).mode, 'plan');
});

test('a model from the installed CLI list survives as the remembered and the default model', () => {
  assert.equal(newChatChoices(loadFrom({ [REMEMBERED.model]: 'gpt-6.1-sol-mini' }), defaults).model, 'gpt-6.1-sol-mini');
  assert.equal(newChatChoices(loadFrom({}), { ...defaults, model: 'composer-3' }).model, 'composer-3');
  assert.equal(newChatChoices(loadFrom({ [REMEMBERED.model]: 'claude-retired-1' }), defaults).model, 'claude-opus-5-5');
  store.set('canopy.settings', JSON.stringify({ sessions: { model: 'gpt-6.1-sol-mini' } }));
  assert.equal(readSettings().sessions.model, 'gpt-6.1-sol-mini');
  store.set('canopy.settings', JSON.stringify({ sessions: { model: 'claude-retired-1' } }));
  assert.equal(readSettings().sessions.model, 'claude-opus-5-5');
  store.clear();
});

test('changing a new chat default in Settings forgets the last chat choice for that default only', () => {
  const removed = [];
  forgetChangedDefaults(defaults, { ...defaults, model: 'claude-sonnet-5-5', cwd: 'D:/other' }, (k) => removed.push(k));
  assert.deepEqual(removed.sort(), [REMEMBERED.cwd, REMEMBERED.model].sort());
  const saved = { [REMEMBERED.cwd]: 'C:/last', [REMEMBERED.model]: 'claude-haiku-5-5' };
  for (const k of removed) delete saved[k];
  assert.deepEqual(newChatChoices(loadFrom(saved), { ...defaults, model: 'claude-sonnet-5-5', cwd: 'D:/other' }), { cwd: 'D:/other', model: 'claude-sonnet-5-5', mode: 'acceptEdits' });
});

test('the model picker marks models only another PC has as not usable here', () => {
  assert.equal(onHost({ hosts: ['STREAM-PC'] }, 'MAIN-PC'), false);
  assert.equal(onHost({ hosts: ['STREAM-PC', 'MAIN-PC'] }, 'MAIN-PC'), true);
  assert.equal(onHost({ hosts: [] }, 'MAIN-PC'), true, 'before the first probe');
});

test('per-project provider choices apply to chats in that project folder', () => {
  const providers = { hidden: ['grok'], projects: { 'C:/code/app': { hidden: ['cursor'], model: { codex: 'gpt-6-luna' } }, 'C:/code/app/web': { model: { claude: 'claude-haiku-5-5' } } } };
  assert.deepEqual(projectPrefs(providers, 'C:\\code\\app\\src'), providers.projects['C:/code/app']);
  assert.deepEqual(projectPrefs(providers, 'C:/code/app/web/src'), providers.projects['C:/code/app/web']);
  assert.equal(projectPrefs(providers, 'C:/code/other'), undefined);
  assert.deepEqual(hiddenEngines(providers, 'C:/code/app'), ['grok', 'cursor']);
  assert.deepEqual(hiddenEngines(providers, 'C:/code/other'), ['grok']);
});

test('the new chat page and the composer pass the chat PC and folder to the model picker', () => {
  const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(src('./NewSession.tsx'), /<ModelPicker value=\{model\} disabled=\{disabled\} host=\{host\} cwd=\{cwd\}/);
  assert.match(src('./NewSession.tsx'), /host=\{host\} cwd=\{cwd\.trim\(\)\}/);
  assert.match(src('./Composer.tsx'), /host=\{info\?\.host\} cwd=\{info\?\.cwd \?\? cwd\}/);
  assert.match(src('./NewSession.tsx'), /folderModel\(readSettings\(\)\.providers, cwd\.trim\(\), chosen\.current\)/);
});

test('leaving a project with its own model returns the new chat to the model chosen before it', () => {
  const providers = { projects: { 'C:/code/a': { model: { claude: 'claude-haiku-5-5' } }, 'C:/code/b': {} } };
  assert.equal(folderModel(providers, 'C:/code/a', 'claude-opus-5-5'), 'claude-haiku-5-5');
  assert.equal(folderModel(providers, 'C:/code/b', 'claude-opus-5-5'), 'claude-opus-5-5');
  assert.equal(folderModel(providers, 'C:/code/a', 'gpt-6-luna'), 'gpt-6-luna', 'the override is for another engine');
});
