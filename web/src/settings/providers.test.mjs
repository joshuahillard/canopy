import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLIS, inPicker, scopePrefs, unavailableHint, withScopePrefs } from './providerModels.ts';
import { limitsStatus, meterWindows, percentText, shownPercent, usageMeterRows } from './accountUsage.ts';
import { isInstalled } from './providerAvailability.ts';

test('the catalog lists every harness once, with install hints that name the CLI', () => {
  const ids = CLIS.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ['claude', 'codex', 'cursor', 'grok', 'opencode', 'pi', 'antigravity', 'devin']) assert.ok(ids.includes(id), id);
  const pi = CLIS.find((c) => c.id === 'pi');
  assert.match(unavailableHint(pi), /^Pi CLI not found \(`npm i -g @earendil-works\/pi-coding-agent`\)\. Install it, or restart Canopy if it is already installed\.$/);
  assert.equal(unavailableHint(CLIS.find((c) => c.id === 'opencode')), 'OpenCode CLI not found. Install it, or restart Canopy if it is already installed.');
});

test('Global edits hidden and model, a project edits projects[folder] and leaves Global alone', () => {
  const g = withScopePrefs({ maskEmails: true }, null, { hidden: ['codex'] });
  assert.deepEqual(g, { maskEmails: true, hidden: ['codex'] });
  const p = withScopePrefs(g, 'C:/work/app', { model: { claude: 'claude-sonnet-5-5' } });
  assert.deepEqual(p.hidden, ['codex']);
  assert.deepEqual(p.projects, { 'C:/work/app': { model: { claude: 'claude-sonnet-5-5' } } });
  const q = withScopePrefs(p, 'C:/work/app', { hidden: ['grok'] });
  assert.deepEqual(q.projects['C:/work/app'], { model: { claude: 'claude-sonnet-5-5' }, hidden: ['grok'] });
  assert.deepEqual(scopePrefs(q, 'C:/work/app').hidden, ['grok']);
  assert.deepEqual(scopePrefs(q, null).hidden, ['codex']);
  assert.deepEqual(scopePrefs(undefined, '/x'), {});
});

test('hidden globally keeps a provider out of every project picker', () => {
  const p = { hidden: ['codex'], projects: { '/a': { hidden: ['grok'] } } };
  assert.equal(inPicker(p, null, 'codex'), false);
  assert.equal(inPicker(p, '/a', 'codex'), false);
  assert.equal(inPicker(p, '/a', 'grok'), false);
  assert.equal(inPicker(p, null, 'grok'), true);
  assert.equal(inPicker(p, '/b', 'grok'), true);
  assert.equal(inPicker(undefined, '/a', 'claude'), true);
});

test('usage meters fill with what is left, or what is used', () => {
  const w = { usedPercent: 22.4, resetsAt: 0 };
  assert.equal(shownPercent(w, true), 78);
  assert.equal(shownPercent(w, false), 22);
  assert.equal(percentText(w, true), '78% left');
  assert.equal(percentText({ usedPercent: 140, resetsAt: 0 }, true), '0% left');
  assert.deepEqual(meterWindows({ session: null, weekly: w }).map((m) => m.name), ['Weekly']);
  assert.deepEqual(usageMeterRows({ session: null, weekly: w }).map((m) => m.name), ['5h', 'Weekly']);
  assert.deepEqual(meterWindows(null), []);
});

test('installed comes from the connector or an engine probe, and is unknown until one loads', () => {
  const conn = (id, installed) => ({ id, status: { installed } });
  const eng = (id, versions) => ({ id, versions });
  assert.equal(isInstalled('claude', null, []), null);
  assert.equal(isInstalled('claude', [conn('claude', true)], []), true);
  assert.equal(isInstalled('codex', [conn('claude', true)], [eng('codex', { PC: '1' })]), true);
  assert.equal(isInstalled('codex', [conn('codex', false)], [eng('codex', {})]), false);
  assert.equal(isInstalled('devin', [conn('claude', true)], []), false);
});

test('the status line names the auth method when the server reports one', () => {
  const base = { plan: null, account: null, session: null, weekly: null, updatedAt: null };
  assert.equal(limitsStatus({ ...base, status: 'ok', auth: 'ChatGPT' }), 'Signed in with ChatGPT');
  assert.equal(limitsStatus({ ...base, status: 'ok' }), 'Ready');
  assert.equal(limitsStatus({ ...base, status: 'expired' }), 'Sign-in expired');
});

test('meters list the 5 hour window before the weekly one', () => {
  const w = { usedPercent: 40, resetsAt: 0 };
  const base = { plan: null, account: null, updatedAt: null, status: 'ok' };
  assert.deepEqual(meterWindows({ ...base, session: w, weekly: w }).map((m) => m.name), ['5h', 'Weekly']);
  assert.equal(percentText(w, true), '60% left');
});
