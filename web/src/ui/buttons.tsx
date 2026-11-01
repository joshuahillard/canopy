import type { ButtonHTMLAttributes } from 'react';
import type { LucideIcon } from 'lucide-react';

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'ghost'; icon?: LucideIcon };

export function Button({ variant = 'default', icon: Icon, className = '', children, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} className={`nk-btn nk-btn-${variant} ${className}`} {...rest}>
      {Icon && <Icon size={16} />}
      {children}
    </button>
  );
}

export type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; active?: boolean };

export function IconButton({ icon: Icon, label, active, className = '', type = 'button', ...rest }: IconButtonProps) {
  return (
    <button type={type} aria-label={label} title={label} aria-pressed={active} className={`nk-icon-btn ${active ? 'is-active' : ''} ${className}`} {...rest}>
      <Icon size={16} />
    </button>
  );
}
