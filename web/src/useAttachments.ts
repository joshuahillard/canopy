import { useCallback, useEffect, useState } from 'react';
import { deleteAttachment, uploadAttachment, type AttachmentMeta } from './api';
import { canTextPreview } from './attachmentDisplay';
import { formatBytes, isJunkName, MAX_FILE_BYTES, MAX_FILES, MAX_MSG_BYTES, type StagedAttachment } from './attachmentTypes';

type Store = { items: StagedAttachment[]; alert: string };
const stores = new Map<string, Store>();
const listeners = new Map<string, Set<() => void>>();

const storeOf = (key: string): Store => {
  let s = stores.get(key);
  if (!s) { s = { items: [], alert: '' }; stores.set(key, s); }
  return s;
};

const notify = (key: string) => { listeners.get(key)?.forEach((f) => f()); };

const kindOf = (mime: string, name: string): 'image' | 'file' => {
  const m = mime.toLowerCase();
  if (m.startsWith('image/')) return 'image';
  return /\.(png|jpe?g|gif|webp)$/i.test(name) ? 'image' : 'file';
};

const nextKey = () => `loc-${Math.random().toString(36).slice(2, 10)}`;

async function fileList(files: FileList | File[]): Promise<File[]> {
  const list = [...files];
  if (!list.length) return [];
  const anyDir = list.some((f) => (f as File & { webkitRelativePath?: string }).webkitRelativePath?.includes('/'));
  if (anyDir) throw new Error('Folders cannot be attached. Pick individual files.');
  return list.filter((f) => f.name && !isJunkName(f.name));
}

function limitMessage(name: string, rule: string) {
  return `${name} ${rule}`;
}

export function useAttachments(chatKey: string) {
  const key = chatKey || '_draft';
  const [, bump] = useState(0);
  useEffect(() => {
    const set = new Set<() => void>();
    const sub = () => { bump((n) => n + 1); };
    set.add(sub);
    listeners.set(key, set);
    return () => { set.delete(sub); if (!set.size) listeners.delete(key); };
  }, [key]);

  const st = storeOf(key);
  const items = st.items;
  const alert = st.alert;

  const setAlert = (msg: string) => { st.alert = msg; notify(key); };

  // Uploads update items in place, so derive from the store on every render instead of memoizing on the array.
  const totalBytes = items.reduce((n, i) => n + i.size, 0);

  const readyMeta: AttachmentMeta[] = items
    .filter((i) => i.state === 'ready' && i.id)
    .map((i) => ({ id: i.id!, name: i.name, mime: i.mime, size: i.size, kind: i.kind }));

  const readyIds = () => storeOf(key).items.filter((i) => i.state === 'ready' && i.id).map((i) => i.id!);

  const canSend = items.length > 0 && items.every((i) => i.state === 'ready') && items.length <= MAX_FILES && totalBytes <= MAX_MSG_BYTES;

  const busy = items.some((i) => i.state === 'uploading');
  const hasError = items.some((i) => i.state === 'error');

  const uploadOne = async (file: File) => {
    const token = nextKey();
    const mime = file.type || 'application/octet-stream';
    let textPreview: string | undefined;
    if (canTextPreview(file.name, mime, file.size)) {
      try {
        const raw = await file.slice(0, 8000).text();
        textPreview = raw.split('\n').slice(0, 4).join('\n').slice(0, 140);
      } catch { /* skip */ }
    }
    const local: StagedAttachment = {
      key: nextKey(), name: file.name, mime, size: file.size, kind: kindOf(mime, file.name),
      state: 'uploading', file, progress: 0, textPreview, uploadToken: token,
      preview: mime.startsWith('image/') ? URL.createObjectURL(file) : undefined,
    };
  st.items = [...st.items, local];
  notify(key);
    if (file.size > MAX_FILE_BYTES) {
      local.state = 'error';
      local.error = 'is over 20 MB';
      setAlert(limitMessage(file.name, 'is over 20 MB'));
      notify(key);
      return;
    }
    if (st.items.length > MAX_FILES) {
      st.items = st.items.filter((i) => i.key !== local.key);
      setAlert(`No more than ${MAX_FILES} files per message.`);
      notify(key);
      return;
    }
    const nextTotal = st.items.reduce((n, i) => n + i.size, 0);
    if (nextTotal > MAX_MSG_BYTES) {
      st.items = st.items.filter((i) => i.key !== local.key);
      setAlert('Attachments exceed 50 MB per message.');
      notify(key);
      return;
    }
    try {
      const cid = chatKey && !chatKey.startsWith('_') ? chatKey : '';
      const info = await uploadAttachment(file, cid, (pct) => {
        local.progress = pct;
        notify(key);
      });
      if (st.items.find((i) => i.key === local.key)?.uploadToken !== token) return;
      local.progress = 100;
      local.id = info.id;
      local.state = 'ready';
      local.mime = info.mime;
      local.size = info.size;
      local.kind = info.kind;
      local.name = info.name;
      notify(key);
    } catch (e) {
      if (st.items.find((i) => i.key === local.key)?.uploadToken !== token) return;
      local.state = 'error';
      local.error = e instanceof Error ? e.message : String(e);
      notify(key);
    }
  };

  const addFiles = useCallback(async (raw: FileList | File[]) => {
    st.alert = '';
    try {
      const files = await fileList(raw);
      await Promise.all(files.map((file) => uploadOne(file)));
    } catch (e) {
      setAlert(e instanceof Error ? e.message : String(e));
    }
  }, [key, chatKey]);

  const onPaste = useCallback((e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items?.length) return;
    const files: File[] = [];
    let hasFile = false;
    for (const item of items) {
      if (item.kind === 'file') {
        hasFile = true;
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (!hasFile) return;
    e.preventDefault();
    void addFiles(files);
  }, [addFiles]);

  const remove = useCallback((chip: StagedAttachment) => {
    if (chip.preview) URL.revokeObjectURL(chip.preview);
    st.items = st.items.filter((i) => i.key !== chip.key);
    if (chip.id) void deleteAttachment(chip.id, chatKey && !chatKey.startsWith('_') ? chatKey : '').catch(() => {});
    notify(key);
  }, [key, chatKey]);

  const retry = useCallback((chip: StagedAttachment) => {
    if (!chip.file) return;
    st.items = st.items.filter((i) => i.key !== chip.key);
    void addFiles([chip.file]);
  }, [addFiles]);

  const clearReady = useCallback(() => {
    for (const i of st.items) { if (i.preview) URL.revokeObjectURL(i.preview); }
    st.items = [];
    st.alert = '';
    notify(key);
  }, [key]);

  const restoreMeta = useCallback((meta: AttachmentMeta[]) => {
    for (const i of st.items) { if (i.preview) URL.revokeObjectURL(i.preview); }
    st.items = meta.map((m) => ({
      key: nextKey(), id: m.id, name: m.name, mime: m.mime, size: m.size, kind: m.kind, state: 'ready' as const,
    }));
    st.alert = '';
    notify(key);
  }, [key]);

  return {
    items,
    alert,
    setAlert,
    addFiles,
    onPaste,
    remove,
    retry,
    clearReady,
    restoreMeta,
    readyIds,
    readyMeta,
    canSend,
    busy,
    hasError,
    totalBytes,
    formatBytes,
  };
}
