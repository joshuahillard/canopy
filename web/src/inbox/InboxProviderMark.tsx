import { ConnectorIcon } from '../connectors/ConnectorIcon';
import type { InboxProvider } from '../connectors/inboxModel';

export const PROVIDER_NAMES: Record<string, string> = { github: 'GitHub', linear: 'Linear' };

export const InboxProviderMark = ({ provider, size = 14 }: { provider: InboxProvider; size?: number }) => <ConnectorIcon id={provider} icon="" size={size} />;
