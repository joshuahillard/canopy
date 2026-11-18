import { Plus } from 'lucide-react';
import { Button } from '../ui';

export const openInboxSettings = () => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'inbox' }));

export const InboxConnectMenu = () => (
  <Button variant="ghost" icon={Plus} onClick={openInboxSettings}>Add connector</Button>
);
