import { attachmentDisplayOf } from './attachmentDisplay';
import { useSettings } from './Settings';
import { AttachmentCards } from './AttachmentCards';
import { AttachmentChips } from './AttachmentChips';
import type { StagedAttachment } from './attachmentTypes';

type Props = {
  placement: 'inside' | 'outside';
  items: StagedAttachment[];
  alert: string;
  onRemove: (chip: StagedAttachment) => void;
  onRetry: (chip: StagedAttachment) => void;
  cursorImageWarning?: boolean;
};

export function ComposerAttachments(props: Props) {
  const [settings] = useSettings();
  const style = attachmentDisplayOf(settings.attachmentDisplay);
  const showOutside = style === 'cards' && props.placement === 'outside';
  const showInside = style === 'chips' && props.placement === 'inside';
  if (!showOutside && !showInside) return null;
  if (style === 'cards') return <AttachmentCards {...props} />;
  return <AttachmentChips {...props} />;
}

export function useAttachmentDisplay() {
  return attachmentDisplayOf(useSettings()[0].attachmentDisplay);
}
