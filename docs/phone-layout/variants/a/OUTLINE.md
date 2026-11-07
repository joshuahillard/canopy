# Variant A, Tabs: coverage outline

Five-tab glass bar at the bottom (Needs you, Chats, Board, Inbox, More). Each tab is a full-height page with a glass header showing the title and MAIN-PC. A chat pushes a full-screen page with a back button. Screens are 440 x 956, built by build.mjs, styled by phone.css.

| Desktop view or control | Where it lives in Variant A |
|---|---|
| Home dashboard | 13-home-stats.html (tokens, commits, chats, PRs), reached from More |
| Nav sidebar | Replaced by the bottom tab bar on every tab screen (01, 02, 07, 08, 14) |
| Projects tree | 02-chats.html, chats grouped under project headers; 06-new-chat.html project picker |
| Chat list search | 02-chats.html search field; 11-search.html for full search |
| Pinned and unread | 02-chats.html Pinned section, unread badges, Unread filter; badge on the Needs you and Inbox tabs |
| Tabs bar (open chat tabs) | skipped: the Chats list and the back button replace open tabs on a phone |
| Chat messages | 03-chat.html |
| Tool steps | 03-chat.html collapsed step rows |
| Composer | 04-composer.html (focused, keyboard block, attach, voice, send) |
| Model picker | 04-composer.html popover; 06-new-chat.html segmented picker |
| Context meter | 03-chat.html header pill with percent |
| Queue and Steer | 04-composer.html segmented control |
| Approvals | 01-needs-you.html cards; 05-approval.html bottom sheet in a chat |
| Working tray | 03-chat.html tray above the composer with Stop |
| New chat | 06-new-chat.html |
| Board | 07-board.html one column at a time with a segmented switcher |
| Inbox (GitHub, Linear) | 08-inbox.html |
| Automations | 09-automations.html |
| Breeze | 09-automations.html Breeze section |
| Agent tree and Flow panel | 10-agent-tree.html |
| Right panel files and PR strip | skipped: no room beside a chat; PR status shows on Inbox rows and board card branches |
| Search palette | 11-search.html |
| Terminal | 12-terminal.html with a key row (Esc, Tab, Ctrl, arrows, Paste) |
| Status strip usage | skipped as a strip; token totals live in 13-home-stats.html, context in the chat header |
| Toasts | 02-chats.html (update toast under the header) |
| Updates | 02-chats.html toast; 14-more-settings.html Updates row |
| Settings | 14-more-settings.html (PC name, Lock now, Sign out, Settings entry) |
| Archive | 15-archive-health.html |
| Health | 15-archive-health.html |

Pros: the tab model is familiar on iOS, every destination is one tap away, and approvals have two homes (the tab and the in-chat sheet).
Cons: five tabs push the less used pages (Automations, Terminal, Stats) two taps deep under More, and the tab bar takes 76 px of height outside chats.
Gotchas: the tab bar hides inside a chat so the composer owns the bottom edge; the keyboard covers 336 px, so the composer and model picker must stay above it; the Needs you badge has to count approvals and questions together.
