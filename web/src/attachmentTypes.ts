export type AttachmentKind = 'image' | 'file';

/** Stored on user messages and returned from upload. */
export interface AttachmentMeta {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: AttachmentKind;
}

export type StagedAttachment = {
  key: string;
  id?: string;
  name: string;
  mime: string;
  size: number;
  kind: AttachmentKind;
  state: 'uploading' | 'ready' | 'error';
  error?: string;
  preview?: string;
  textPreview?: string;
  progress?: number;
  file?: File;
  uploadToken?: string;
};

export type AttachmentDisplayStyle = 'chips' | 'cards';

export const MAX_FILES = 20;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_MSG_BYTES = 50 * 1024 * 1024;

const JUNK = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

export const isJunkName = (name: string) => JUNK.has(name.replace(/^.*[/\\]/, '').toLowerCase());

export const formatBytes = (n: number) => {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10_240 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
};
