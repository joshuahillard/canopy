import fs from 'node:fs';

export default () => fs.rmSync(process.env.CANOPY_E2E_HOME, { recursive: true, force: true });
