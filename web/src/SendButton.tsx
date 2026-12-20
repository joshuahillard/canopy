import { ArrowUp } from 'lucide-react';
import { IconButton, type IconButtonProps } from './ui';

/** The one Send control: a round 32 px accent button with an up arrow, on New chat and in a chat. */
export function SendButton({ label = 'Send', className = '', ...rest }: Omit<IconButtonProps, 'icon' | 'label'> & { label?: string }) {
  return <IconButton icon={ArrowUp} label={label} className={`aw-send ${className}`} {...rest} />;
}
