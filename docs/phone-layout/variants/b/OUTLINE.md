# Phone layout, Variant B "Stack"

No tab bar. One scrolling Home leads with a Needs you strip, then working chats, then the projects tree. A glass top bar holds menu, MAIN-PC, search and new chat. The menu opens the desktop nav as a left drawer. A chat pushes full screen with a back button, and agents and files pull up as a bottom sheet.

| Desktop view or control | Where it lives in Variant B |
|---|---|
| Home dashboard | 01-home-needs-you.html (Needs you, Working now, Projects) and 13-home-stats.html (stats view) |
| Nav sidebar | 02-drawer.html (left glass drawer, ten entries plus Lock now) |
| Projects tree | 01-home-needs-you.html (project groups with chat rows under each) |
| Chat list search | 11-search.html (the top bar search button opens it) |
| Pinned and unread | skipped: unread shows as the amber dot on a row and in Needs you; pinning needs a long press menu not drawn here |
| Tabs bar | skipped: a phone has one chat open at a time, and Back returns to Home |
| Chat messages | 03-chat.html |
| Tool steps | 03-chat.html (one-line step rows with a check) |
| Composer | 04-composer.html |
| Model picker | 04-composer.html (list above the composer) |
| Context meter | 04-composer.html and 03-chat.html (small meter with a percent) |
| Approvals | 05-approval.html (inline, Allow and Deny) and 01-home-needs-you.html (same items in Needs you) |
| Working tray | 01-home-needs-you.html (Working now card) |
| Queue and Steer | 04-composer.html |
| Attach and voice | 04-composer.html (buttons in the tool row) |
| New chat | 06-new-chat.html |
| Board | 07-board.html (one column at a time, segmented switcher, swipe dots) |
| Inbox | 08-inbox.html (GitHub and Linear) |
| Automations | 09-automations.html |
| Breeze | 09-automations.html (second segment, shown below the list) |
| Agent tree and Flow panel | 10-agent-tree.html (Agents segment; Open Flow button for the full graph, which is not drawn) |
| Right panel files and PR strip | 10-agent-tree.html (Files and Changes segments) and 03-chat.html (PR strip under the bar) |
| Search palette | 11-search.html |
| Terminal | 12-terminal.html (with a key row for Esc, Tab, Ctrl and arrows) |
| Status strip usage | 13-home-stats.html (Usage tile) |
| Toasts | skipped: a glass toast slot exists in phone.css (.toast) but no screen shows one |
| Updates | 14-settings.html (version row); the update card itself is skipped |
| Settings | 14-settings.html (PC name, connection, Face ID, notifications, Lock now, sign out); full desktop settings stay on the desktop |
| Archive | 15-archive-health.html |
| Health | 15-archive-health.html |

Pros: one page to learn, Needs you is the first thing seen, and the drawer keeps every desktop destination one tap away.
Cons: the Home scroll gets long with many projects, and switching between two chats means going back to Home each time.
Gotchas: the drawer swipe from the left edge can clash with the iOS back swipe; the keyboard hides the model list unless it opens above the composer as drawn; Flow graph and pinning are not drawn.
