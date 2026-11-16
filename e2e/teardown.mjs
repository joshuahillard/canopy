import fs from 'node:fs';
import path from 'node:path';

export default () => {
  fs.rmSync(process.env.CANOPY_E2E_HOME, { recursive: true, force: true });
  fs.rmSync(path.join(import.meta.dirname, '..', '.e2e-scratch'), { recursive: true, force: true });
};
