// Whether an agent CLI is installed: Canopy's connector for it says so, or an engine probe found it on some PC.
// null while neither has loaded. Only the binary is checked, never the login.
import type { Connector } from '../../connectors/api';
import type { FoundEngine } from '../../ModelPicker';

export function isInstalled(id: string, connectors: Connector[] | null, engines: FoundEngine[]): boolean | null {
  const c = connectors?.find((x) => x.id === id);
  const e = engines.some((x) => x.id === id && Object.keys(x.versions).length > 0);
  if (c?.status.installed || e) return true;
  return connectors ? false : null;
}
