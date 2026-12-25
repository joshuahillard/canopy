import { test } from 'node:test';
import assert from 'node:assert/strict';

test('Windows is never shown a curl | sh install line, since PowerShell cannot run it', async () => {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, configurable: true });
  const { CLIS } = await import('./providerModels.ts?windows');
  for (const c of CLIS) assert.doesNotMatch(c.install ?? '', /\|\s*(ba)?sh\b/, c.id);
  assert.match(CLIS.find((c) => c.id === 'devin').install, /iex$/);
});

test('macOS still gets the shell install lines', async () => {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0)' }, configurable: true });
  const { CLIS } = await import('./providerModels.ts?mac');
  assert.equal(CLIS.find((c) => c.id === 'grok').install, 'curl -fsSL https://x.ai/cli/install.sh | bash');
});

test('antigravity has its own logo and a Gemini Neon fallback model', async () => {
  const { CLIS } = await import('./providerModels.ts?mac');
  const a = CLIS.find((c) => c.id === 'antigravity');
  assert.equal(a.logo, 'antigravity');
  assert.deepEqual(a.models, [{ id: 'gemini-4-neon-high', name: 'Gemini Neon (High)' }]);
});
