import type { Connector } from '../connectors/api';
import type { FoundEngine } from '../ModelPicker';

/** Only the binary counts, never the login. null while nothing has loaded. */
export function isInstalled(id: string, connectors: Connector[] | null, engines: FoundEngine[]): boolean | null {
  if (connectors?.find((c) => c.id === id)?.status.installed) return true;
  if (engines.some((e) => e.id === id && Object.keys(e.versions).length > 0)) return true;
  return connectors ? false : null;
}
