import fs from 'node:fs';
import path from 'node:path';

export default () => {
  fs.rmSync(process.env.CANOPY_E2E_HOME, { recursive: true, force: true });
  // Each spec removes its own folder; only an empty parent goes, so a parallel run keeps its fixtures.
  try { fs.rmdirSync(path.join(import.meta.dirname, '..', '.e2e-scratch')); } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTEMPTY') throw e; }
};
