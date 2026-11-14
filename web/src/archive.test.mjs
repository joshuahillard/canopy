import { register } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

// archive.ts pulls in .tsx and network modules; the test swaps them for small stubs that read from globalThis.
const stub = (code) => 'data:text/javascript,' + encodeURIComponent(code);
const stubs = {
  react: stub('export const useEffect = () => {}; export const useMemo = (f) => f(); export const useSyncExternalStore = (s, get) => get();'),
  './api': stub('export const archiveSession = (id) => globalThis.__api("archive", id); export const unarchiveSession = (id) => globalThis.__api("unarchive", id); export const deleteChatForever = async () => {};'),
  './sidebarRows': stub(`export const ARCHIVED_KEY = 'canopy.archived'; export const DELETED_KEY = 'canopy.deleted'; export const mergeLive = () => [];
    export const readJson = (k, f) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') ?? f; } catch { return f; } };`),
  './useSession': stub('export const useLiveSessions = () => ({ sessions: [], refresh() {} }); export const useTitles = () => ({}); export const dropQueue = () => {};'),
  './chatOrder': stub('export const byLast = (r) => r;'),
};
register(stub(`
const stubs = ${JSON.stringify(stubs)};
export async function resolve(s, c, next) {
  if (stubs[s]) return { url: stubs[s], shortCircuit: true };
  return next(s, c);
}`));

const storage = new Map();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => { storage.set(k, String(v)); },
} });
const calls = [];
let answer = () => Promise.resolve();
globalThis.__api = (kind, id) => { calls.push(`${kind}:${id}`); return answer(); };

const { setRowArchived, useArchivedKeys } = await import('./archive.ts');
const settle = () => new Promise((r) => setTimeout(r, 0));
const row = (archivedOnServer, key = 'MAIN-PC:s1', id = 'L1') => ({ key, live: { id, archived: archivedOnServer } });

test('a local unarchive wins over a stale server archived flag until sync', async () => {
  const { mergeArchived } = await import('./archive.ts');
  calls.length = 0;
  answer = () => new Promise(() => {});
  setRowArchived(row(true, 'MAIN-PC:p1', 'Lp1'), false, () => {});
  assert.equal(mergeArchived('MAIN-PC:p1', true, useArchivedKeys()), false);
});

test('a stale local unarchive does not hide a chat archived on another device', async () => {
  const { markArchived, mergeArchived, reconcileArchived } = await import('./archive.ts');
  markArchived('MAIN-PC:s1', false);
  reconcileArchived('MAIN-PC:s1', true);
  assert.equal(mergeArchived('MAIN-PC:s1', true, useArchivedKeys()), true);
});

test('reconcile drops a matching override outside render', async () => {
  const { markArchived, reconcileArchived } = await import('./archive.ts');
  markArchived('MAIN-PC:z', true);
  reconcileArchived('MAIN-PC:z', true);
  assert.equal(useArchivedKeys()['MAIN-PC:z'], undefined);
});

test('a successful unarchive keeps the local override until the server row matches', async () => {
  const { markArchived, mergeArchived, reconcileArchived } = await import('./archive.ts');
  calls.length = 0;
  answer = () => Promise.resolve();
  await setRowArchived(row(true, 'MAIN-PC:keep', 'Lkeep'), false, () => {});
  await settle();
  assert.equal(mergeArchived('MAIN-PC:keep', true, useArchivedKeys()), false);
  reconcileArchived('MAIN-PC:keep', false);
  assert.equal(useArchivedKeys()['MAIN-PC:keep'], undefined);
});

test('Undo after archive unarchives on the server even though the row was read before the archive', async () => {
  calls.length = 0;
  answer = () => Promise.resolve();
  const before = row(false);
  setRowArchived(before, true, () => {});
  setRowArchived(before, false, () => {});
  await settle();
  assert.deepEqual(calls, ['archive:L1', 'unarchive:L1']);
  const { reconcileArchived } = await import('./archive.ts');
  reconcileArchived('MAIN-PC:s1', false);
  assert.equal(useArchivedKeys()['MAIN-PC:s1'], undefined);
});

test('a failed archive puts the chat back and reports the error', async () => {
  calls.length = 0;
  answer = () => Promise.reject(new Error('offline'));
  const errors = [];
  let refreshed = 0;
  setRowArchived(row(false), true, () => { refreshed++; }, (e) => errors.push(e.message));
  assert.equal(useArchivedKeys()['MAIN-PC:s1'], true);
  await settle();
  assert.equal(useArchivedKeys()['MAIN-PC:s1'], undefined);
  assert.deepEqual(errors, ['offline']);
  assert.equal(refreshed, 1);
});

test('a chat with no Canopy session is archived in this browser only', async () => {
  calls.length = 0;
  setRowArchived({ key: 'STREAM-PC:s2' }, true, () => {});
  await settle();
  assert.deepEqual(calls, []);
  assert.equal(useArchivedKeys()['STREAM-PC:s2'], true);
});

test('archive then Undo with both calls failing leaves the chat as the server has it', async () => {
  calls.length = 0;
  const errors = [];
  const pending = [];
  answer = () => new Promise((_, reject) => pending.push(reject));
  const before = row(false);
  setRowArchived(before, true, () => {}, (e) => errors.push(e.message));
  setRowArchived(before, false, () => {}, (e) => errors.push(e.message));
  pending[0](new Error('archive failed'));
  await settle();
  pending[1](new Error('undo failed'));
  await settle();
  assert.equal(useArchivedKeys()['MAIN-PC:s1'], undefined);
  assert.deepEqual(errors, ['archive failed', 'undo failed']);
});

test('archive accepted, then a failed Undo keeps the chat archived', async () => {
  const pending = [];
  answer = () => new Promise((resolve, reject) => pending.push({ resolve, reject }));
  const before = row(false);
  setRowArchived(before, true, () => {}, () => {});
  setRowArchived(before, false, () => {}, () => {});
  pending[0].resolve();
  await settle();
  pending[1].reject(new Error('undo failed'));
  await settle();
  assert.equal(useArchivedKeys()['MAIN-PC:s1'], true);
  setRowArchived(before, false, () => {}, () => {});
  pending[2].resolve();
  await settle();
});

test('an archive that Undo replaced reports false, so the caller does not close the tab', async () => {
  const pending = [];
  answer = () => new Promise((resolve) => pending.push(resolve));
  const before = row(false);
  const archived = setRowArchived(before, true, () => {}, () => {});
  const undone = setRowArchived(before, false, () => {}, () => {});
  pending[0]();
  pending[1]();
  assert.deepEqual([await archived, await undone], [false, true]);
});
