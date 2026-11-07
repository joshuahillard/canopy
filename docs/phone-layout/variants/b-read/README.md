# Variant B, readable

Josh, 2026-11-07: "We can do better, we want to make sure that it's easy to read. Look at other harness ui."

## What other harness phone apps do

Read from source, for behavior only. No code was copied.

| App | Source read | What it does for readability |
|---|---|---|
| MonoCode mobile (Josh's reference) | `~/Documents/Personal/monocode-ref/mobile` (`TranscriptTurn.tsx`, `SessionCard.tsx`, `LiveSessions.tsx`, `QuestionCard.tsx`, `ui/theme.ts`) | One line per session; a spinner takes the session icon's place while it works. Each turn folds its work behind one status line, the answer is full width at 16 on a 24 line. Working sessions rest above the composer in a now-playing pill, like the Music app. Questions sit over the composer one at a time. Neutral near-black base, card radius 22, row radius 12. |
| Happy | `slopus/happy`, Android port (`home/FlatSessionRow.kt`, `chat/ToolView.kt`, `chat/PermissionFooter.kt`) | Session title 17/22, project 15/20, meta 13/18. Compact tool rows 28 tall. Approval is a footer under the chat, capped at 35 percent of the screen. |
| Clawket | `p697/clawket` (`theme/tokens.ts`, `tool-activity-model.ts`, `WorkDock.tsx`, `ApprovalCard.tsx`) | Body 17/24, secondary 15/20, caption 13/18. A run of tool calls becomes one line such as "Read 3 files, ran 2 commands". A work dock above the composer reads "Waiting for your approval" when blocked. Approval commands preview 3 lines, then Show more. |
| Claude app Code tab, Codex in ChatGPT, Cursor web | Docs and articles only (code.claude.com/docs/en/mobile, Codex mobile write-ups, eesel.ai on Cursor) | Session list with needs-input and ready-for-review states, push notifications, approvals and diffs inside the session. No layout detail published. |

## What changed from the live prototype

- Text sits on calm solid surfaces. Glass is kept for the floating chrome: bars, the now-playing pill, sheets, the approval.
- iOS reading sizes: titles 17/22, secondary 15/20, meta 13, large title 34. Answers 17 on a 26 line.
- One line per chat, with a second line only for what a working chat is doing now.
- Each turn shows its work as one summary line ("Found 6 notes, read 1, edited 1, 4 s") that opens to the steps.
- The approval docks on the composer, so it never scrolls away, with Deny, Allow and "Always allow" in plain words.
- One moving thing per row (a spinner) and one now-playing pill, in place of the drifting field, sweep lines and breathing pill.
- Answers confirm in plain words: "Allowed. Sonnet is moving the note."

Open on the phone: https://main-pc.tail9a27c7.ts.net/phone-read.html (needs the scratch server on 8791 and Face ID).
