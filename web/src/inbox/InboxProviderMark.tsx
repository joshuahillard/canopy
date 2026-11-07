import { BrandLogo } from '../logos';
import type { InboxProvider } from '../connectors/inboxModel';

export const PROVIDER_NAMES: Record<InboxProvider, string> = { github: 'GitHub', linear: 'Linear' };

export const InboxProviderMark = ({ provider, size = 14 }: { provider: InboxProvider; size?: number }) => <BrandLogo kind={provider} size={size} />;
