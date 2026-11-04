import { BrandLogo } from '../logos';
import type { InboxProvider } from '../connectors/inboxModel';

export const PROVIDER_NAMES: Record<InboxProvider, string> = { github: 'GitHub', linear: 'Linear' };

export function InboxProviderMark({ provider, size = 14 }: { provider: InboxProvider; size?: number }) {
  return <BrandLogo kind={provider} size={size} />;
}
