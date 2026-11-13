/** Node-test mirror of attachmentDisplay.ts (keep in sync). */
import { formatBytes } from './attachmentTypes.ts';

const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|json|css|html|py|rs|go|java|rb|sh|yaml|yml|xml|sql|md|txt)$/i;

export const attachmentDisplayOf = (v) => (v === 'cards' ? 'cards' : 'chips');

export const fileTypeBadge = (name, mime) => {
  const dot = name.lastIndexOf('.');
  if (dot > 0) return name.slice(dot + 1).slice(0, 8).toUpperCase();
  if (mime.startsWith('image/')) return (mime.split('/')[1] || 'img').slice(0, 4).toUpperCase();
  return 'FILE';
};

export const canTextPreview = (name, mime, size) =>
  size <= 200_000 && (mime.startsWith('text/') || CODE_EXT.test(name));

export const chipMeta = (chip) => {
  if (chip.state === 'uploading') return `${chip.progress ?? 0}%`;
  if (chip.state === 'error') return chip.error || 'Upload failed';
  return formatBytes(chip.size);
};
