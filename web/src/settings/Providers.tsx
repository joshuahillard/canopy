// Settings > Providers. The page itself is settings/mc/ProvidersPage.tsx; GitHub and Linear live in Settings > Inbox.
import type { AppSettings } from '../Settings';
import { ProvidersPage } from './mc/ProvidersPage';

type P = { settings: AppSettings; onChange: (p: Partial<AppSettings>) => void; /** Old deep links; GitHub moved to Settings > Inbox. */ expandGithub?: boolean };

export const ProvidersSection = ({ settings, onChange }: P) => <ProvidersPage settings={settings} onChange={onChange} />;
