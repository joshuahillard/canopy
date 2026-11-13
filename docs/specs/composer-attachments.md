# Composer attachments

Status: draft spec. Behavior learned from MonoCode (read only, nothing copied). Look comes from DESIGN.md.

Facts checked in code: server/claudeAdapter.mjs `userMessage(text)` sends one text block; `buildCodexArgs` and `buildCursorArgs` take the prompt on stdin; `sessions.mjs` `sendTurn`, `runTurn`, `send(id, text, {steer})` and the queue (`s.queue`, an array of strings) carry text only; `readBody` in server/http.mjs caps a JSON body at 1,000,000 bytes; web `sendMessage(id, text, steer)` posts `{text, steer}` to `/api/sessions/:id/send`; the client queue (`writeQueue` in web/src/useSession.ts) stores strings. Canopy has no attachment code today.
Not verified: whether the installed Cursor CLI reads images, and the exact image flag of the installed Codex build (check `codex exec --help` before building).

## 1. What the user can do

- Paste an image (screenshot or copied image) into the message box: it becomes a chip.
- Paste files copied from the file manager: one chip per file. Pasted text still pastes as text.
- Drop one or more files on the composer. While files are dragged over it, the composer shows a glass drop target with "Drop files to attach". A drop anywhere else in the chat does nothing.
- A paperclip IconButton (32 px, 16 px icon, label "Attach files") opens the native file picker, multiple selection allowed.
- Chips sit in a row above the textarea: thumbnail (images) or file icon, name, size, and an X IconButton labelled "Remove <name>". Removing before send deletes the staged upload.
- Limits: 20 files per message, 20 MB per file, 50 MB per message. Any file type is accepted. Folders are rejected with a message. Hidden OS junk files (.DS_Store, Thumbs.db, desktop.ini) are skipped silently.
- Errors show as a role="alert" line under the chips, in the style of the composer's existing error line, naming the file and the rule ("report.zip is over 20 MB"). A failed upload leaves a chip in an error state with Retry and Remove; Send is disabled while any chip is uploading or failed.
- Send is enabled with text, attachments, or both. With attachments and no text, the transcript shows only the attachments, and the model gets a short neutral instruction saying the files came without a message and to use the conversation to decide what to do.
- Transcript: the user bubble shows the text, then an attachment strip: image thumbnails (click opens a larger view in a GlassOverlay) and file chips (name, size). After reload and on other devices the strip comes from the stored message record, so thumbnails load from the download route below. If a file was cleaned up, the chip stays and shows "File no longer available".
- Draft: staged chips survive switching chats in the same session (like the text draft), not a page reload. Unsent uploads are deleted after 24 h.

## 2. Where files go and how engines receive them

Disk: `<CANOPY_DATA_ROOT>/attachments/<chatId>/<attId>/<safeName>` once a chat exists. Before a chat exists (NewSession), uploads go to `<CANOPY_DATA_ROOT>/attachments/_staging/<attId>/<safeName>` and move into the chat folder when the chat is created. `<attId>` is a random UUID. Paths use `path.join`, never string slashes, so Windows and macOS both work; the stored absolute path is what engines see. Cleanup: deleting or ending a chat removes its folder; a startup sweep removes `_staging` entries older than 24 h. Files are not stored in the project folder, so git status stays clean.

Message record: the `user` event gains `attachments: [{id, name, mime, size, kind: "image"|"file"}]`. No absolute path goes to the browser.

Delivery per engine (one helper takes `{text, attachments}` and returns what each adapter needs):

- Claude (stream-json on stdin): images up to 5 MB go as base64 image content blocks in the same user message, after the text block. Change `userMessage(text)` in server/claudeAdapter.mjs to `userMessage(text, images = [])`; `sendTurn` and the steer branch of `send` in server/sessions.mjs pass them. Non-image files, and images over 5 MB, are listed in the text block as absolute paths so Claude reads them with its file tools. Images and files both supported.
- Codex: images go through the CLI's image flag (add an `images` option to `buildCodexArgs` in server/codexAdapter.mjs, one flag per file, before the prompt). Other files go as absolute paths in the stdin prompt. Images and files supported, subject to the flag check above.
- Cursor: no image input is verified. Every attachment goes as an absolute path in the stdin prompt (`runTurn` in server/sessions.mjs builds it). Treat images as files only until a manual check shows the agent reads them; an image chip on a Cursor chat shows "Cursor may not see images".
- Path lines use one fixed plain format (a short "Attached files:" list) added only to the wire prompt. The transcript keeps the user's own text unchanged.
- Functions to change: `userMessage` (claudeAdapter), `buildCodexArgs` (codexAdapter), `sendTurn`, `runTurn`, `send` and queue handling in `createSessionManager` (sessions.mjs), the session create path that takes `prompt`, `sendMessage` and `createSession` in web/src/api.ts, `send`, `steer`, `unqueue`, `writeQueue` in web/src/useSession.ts, and the `user` item type (add `attachments`).

## 3. Server API

- `POST /api/attachments?name=<urlencoded>&chat=<id or empty>`: raw bytes as the body (no multipart, no base64), `Content-Type` is the file's type. Response `{id, name, mime, size, kind}`. 413 over 20 MB, 400 for a bad name, 404 for an unknown chat. This needs its own streaming reader because `readBody` caps at 1,000,000 bytes; leave `readBody` unchanged.
- `DELETE /api/attachments/:id`: removes a staged upload that has not been sent.
- `GET /api/sessions/:id/attachments/:attId`: returns the file. `Content-Disposition: inline` for images and `attachment` for the rest, `X-Content-Type-Options: nosniff`. Only png, jpeg, gif and webp are served with an image type; everything else is `application/octet-stream`.
- `POST /api/sessions/:id/send` and `POST /api/sessions` accept `attachments: [attId, ...]`. The server resolves each id to its own stored file; the client never supplies a path. Unknown or already-used ids return 400. Text may be empty when attachments exist (today `send` throws 400 on empty text; change that check).
- Auth and origin: same as the other `/api/sessions` routes (`crossSite` check plus the existing token or loopback rules for phones and other PCs). An upload from another device lands on the machine that runs the chat.
- Path safety: `attId` must match a UUID pattern. The display name is reduced to its last path segment, stripped of control characters and `\ / : * ? " < > |`, leading dots and trailing dots or spaces, limited to 120 characters, and Windows reserved names (CON, NUL, COM1 and so on) get a prefix. The resolved write path must start with the resolved attachment folder. Never follow symlinks on read. Write to a temp name and rename when the byte count matches.
- Windows and macOS: use `fs` calls only to move and delete files, no shell. Test the name rules for both.

## 4. Where it appears

- Open chat: `web/src/Composer.tsx` owns chips, paste, drop and picker. `submit` passes `{text, attachments}` to `handle.send` or `handle.steer`. The `text.trim()` guards (early return in `submit`, and `disabled` on Send, Queue and Steer) change to "text or ready attachments". The `sentText` duplicate guard also covers attachment ids.
- NewSession: `web/src/NewSession.tsx` gets the same chip row, paste, drop and paperclip. Build the hook and chip row once and share them (a `useAttachments` hook and an `AttachmentChips` component in web/src/), not two copies. `canStart` allows attachments with an empty prompt. `start` uploads to staging first (no chat yet), then calls `createSession` with the ids.
- Queued: a message sent while the chat is busy keeps its attachments. The client queue and `s.queue` change from strings to `{text, attachments}`; old string entries read as `{text, attachments: []}`. The "Queued:" row shows the text and a paperclip count. "Steer now" and the ArrowUp take-back restore the chips with the text. Uploaded files are held until the queued message sends or is removed (removing it deletes them).
- Steered: Claude receives images and paths mid-turn through the stdin branch of `send`. Codex and Cursor steer by queueing, as today, and the attachments ride along.
- Other: transfer and the handoff brief list attachment names and carry the files into the new chat folder. Read-only chats ("Started outside Canopy") keep the composer disabled, so no attach control shows.

## 5. Test plan

Server (node --test): name sanitizing (`..\x`, `../x`, drive letters, reserved names, long and empty names); upload cap and 413; unknown chat 404; UUID check; client path ignored; GET headers and image allowlist; cleanup on chat delete and the staging sweep; `userMessage` with images gives text then image blocks; `buildCodexArgs` image flags; `runTurn` prompt text for Cursor; `send` accepts empty text with attachments and rejects both empty; Claude steer carries images; queue entries migrate from strings; folder check under both `path.win32` and `path.posix`.

Web (vitest): `useAttachments` adds from paste, drop and picker, enforces count and size, skips junk files, rejects folders, retry and remove; Send disabled while uploading; Composer enables Send with attachments only; queue row keeps attachments; user bubble renders thumbnails and the "no longer available" state.

E2E: one spec, `e2e/attachments.spec.mjs`, on a dev server at port 8792 with a scratch data root and the mock engine, run headless in WSL. Start a chat from NewSession with a pasted PNG and a dropped text file, confirm the chips, send, see the thumbnail and file chip in the transcript, reload and see both again. Then in the open chat attach through the picker while busy and confirm the "Queued:" row shows the count. Screenshot the chip row and the transcript strip.

## 6. Decisions

Defaults set on 2026-11-13. Josh can change any of them.

1. Limits: 20 files, 20 MB per file, 50 MB per message.
2. Cursor: the attach control shows on Cursor chats, and every attachment goes as an absolute path in the prompt. `cursor-agent --help` lists no image flag.
3. Attachments are deleted with their chat.

Verified flags: `codex exec -i, --image <FILE>...` attaches images to the prompt. `claude --input-format stream-json` takes image content blocks.
