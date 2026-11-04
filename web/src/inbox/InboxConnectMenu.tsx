import { Plus } from 'lucide-react';
import { Button } from '../ui';

/** Sources connect in Settings > Inbox, so this is a button, not a menu. */
export function InboxConnectMenu() {
  return <Button variant="ghost" icon={Plus} onClick={() => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'inbox' }))}>Add connector</Button>;
}
