import { Plus } from 'lucide-react';
import { Button } from '../ui';

export const InboxConnectMenu = () => (
  <Button variant="ghost" icon={Plus} onClick={() => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'inbox' }))}>Add connector</Button>
);
