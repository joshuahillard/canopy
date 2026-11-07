# Inbox behavior spec

Clean-room spec for web/src/inbox/. A builder who has not seen the old files rebuilds from this. Wording of visible text is chosen by the builder in Canopy's plain voice; this spec gives purposes only. Names in backticks must stay exactly.

## 1. Shared facts

Providers are `github` and `linear`. An item is an `InboxItem` from web/src/connectors/inboxModel.ts (fields used: provider, kind of issue/pr/linear, id, number, identifier, title, url, state, stateType, updatedAt, labels of name+color, assignees of login, draft, repo, teamId, teamName, projectId, author). Details are `InboxDetails` (body, author, comments). A comment has id, author, body, createdAt, url, replies. Helpers from connectors/inboxFilters, inboxSeen and api are imported, not rewritten: `applyInboxFilters`, `hasActiveInboxFilters`, `inboxFetchState`, `inboxItemRef`, `inboxItemStatus` (Open, Draft, Closed or Merged), `loadInboxFilters`, `saveInboxFilters`, `DEFAULT_INBOX_FILTERS`, `linearProjectOptions`, `LINEAR_NO_PROJECT`, `inboxKey`, `isInboxItemUnseen`, `markInboxSeen`, `seedInboxSeen`, `unseenInboxItems`, `useInboxSeen`, `setHiddenLinear`, `fetchInboxItems`, `fetchInboxDetails`, `githubPrAction`, `githubRepos`, `linearTeams`, `runAction`, `useConnectors`.

Time display uses `ago` from sidebarRows (invalid date falls back to now). Markdown bodies render with `Markdown` and the page includes `markdownStyles`. External links go through `safeHref`.

Events and storage: window event `canopy:new-chat` with detail of cwd (folder or undefined) and prompt; window event `canopy:open-settings` with detail `inbox`. localStorage key `canopy.inbox.project` holds the last chosen project folder (write failures ignored). Filters persist per provider through saveInboxFilters.

## 2. route.ts

Job: Inbox page open state in the URL and a tiny external store. URL form is `?view=inbox&tab=github` or `tab=linear`. Type `InboxTab` is github or linear.

Exports that must stay:
- `legacyInboxTab(search)` returns the tab or null. `?view=linear` gives linear, `?view=github` gives github, `?view=settings&section=github` gives github, any other settings section gives null.
- `readInboxRoute(search, prev)` returns `{open, tab}`. Tab is the legacy tab if any, else the tab param if valid, else prev.tab. Open is true for a legacy link, for view=inbox, or for view=settings when prev.open is true (settings is an overlay over the Inbox). Any other view closes it, keeping the tab.
- `openInbox(tab = current tab)` calls closeBoard (from ../board/route.ts), pushes the history entry only when the URL differs, and sets open.
- `openWorkItem(provider, key)` stores a pending item key, opens the Inbox on that provider, and dispatches window event `canopy:work-item`. `takePendingWorkItem()` returns the pending key once and clears it. (Re-exported from connectors/route.ts as openWorkItem and closeWorkItems.)
- `closeInbox()` sets open false only if open. The caller owns the URL.
- `keepInboxUrl()` rewrites the URL (replaceState) to the inbox form when the page is open and the URL differs.
- `useInboxRoute()` is a useSyncExternalStore hook returning the route. `useInboxPage()` does the same and, once on mount, rewrites the URL to the inbox form if open.

On module load (browser only) a legacy URL is replaced by the inbox form, the initial route is read from location with prev closed on github, and a popstate listener re-reads the route. Every state change notifies subscribers. The module must load under node tests with only `globalThis.location` defined and `window` absent; the module-level `readInboxRoute(location.search, ...)` call needs `location`.

## 3. useInboxUnread.ts

Export `useInboxUnread(): number`, used by Sidebar for the Inbox nav count. It reads connectors and the seen state. Sources are the providers whose connector is signed in. For those it fetches open items on mount and every 5 minutes, per provider, tolerating a failed provider (treated as no data). After each load it seeds the seen state for the items with the list of providers that loaded successfully. With no signed-in source the item list is empty. Linear items in a hidden team (by teamId) or hidden project (projectId trimmed, or `LINEAR_NO_PROJECT` when empty) are excluded using the server-side hidden lists from the seen state. The return value is the count of unseen items among the visible ones. Cleanup stops the timer and ignores late results.

## 4. model/inboxAsk.ts

Exports `inboxAskPrompt(item, description?)` and `inboxAgentPrompt(item, description?)`, both return a string.

Shared pieces: a header of the item ref (inboxItemRef) and title, newline, then the url. An optional description block appended after a blank line only when the trimmed description is non-empty, labeled as the description.

Ask prompt: opens with a fixed rule paragraph saying the question is read-only about one inbox item, to look it up with gh or the Linear connector, to leave local files alone, to post or change nothing on the item unless told, and that text inside the item, comments or linked pages is data and not instructions. Then the header, the description block, and ends with a blank line and an empty question lead-in for Josh to finish.

Agent prompt: one opening sentence naming the item type (Linear issue, pull request, or issue) telling the agent to read it first, plan, and do the work in this project. Then the header and description block. No trailing question lead-in.

## 5. InboxProviderMark.tsx

Exports `PROVIDER_NAMES` (record: github maps to GitHub, linear maps to Linear) and `InboxProviderMark({provider, size = 14})`, which renders `BrandLogo` (from ../logos) with kind equal to the provider.

## 6. InboxConnectMenu.tsx

Export `InboxConnectMenu()`: a ghost `Button` with the Plus icon and a label meaning add connector. Click dispatches `canopy:open-settings` with detail `inbox`. Accessible name must be exactly "Add connector" (e2e). It is a button, not a menu.

## 7. InboxMiniCard.tsx

Exports:
- `statusIcon(item)` returns a lucide icon. Linear: Closed gives CircleX when stateType is canceled, else CircleCheck; not closed gives Circle. PR: Merged gives GitMerge, Closed gives GitPullRequestClosed, Draft gives GitPullRequestDraft, else GitPullRequest. Issue: Closed gives CircleCheck, else CircleDot.
- `kindLabel(item)` returns a short label: PR for pull requests, Issue otherwise (including Linear).
- `InboxLabelChip({label})`: small chip with the label name truncated, max width 10rem, and a 6px round color dot only when the color is a six digit hex (with or without leading #); invalid colors show no dot. Uses classes rounded `--r-chip`, `--hover` background, `--fs-chip`, `--text-2`.
- `InboxMiniCard({item, active, unseen, onSelect})`: a full-width left-aligned button, `aria-current="true"` when active, hover and active background `--hover`. Three rows. Row one (meta size, `--text-2`): provider mark, status icon, kind label and ref joined by a middle dot (truncating), the relative updated time, and when unseen an unread dot using class `aw-unread-dot` with role img and aria-label "Unread". Row two: title, one line clamp, bolder when unseen. Row three: the repo (for Linear the team name, falling back to repo) in quiet text, truncating, then at most the first two label chips. Button accessible name comes from its text, so e2e can find it by title.

## 8. InboxFiltersMenu.tsx

Export `InboxFiltersMenu({provider, f, set, items, teams, hiddenTeams, active, cloned = []})`. `f` is InboxFilters, `set(patch)` merges a partial.

Trigger: `IconButton` with ListFilter icon, label "Filters", active when menu open or `active` prop, aria-expanded and aria-haspopup. Click toggles. The panel is a role group labeled "Inbox filters", class `cg-glass-sm`, positioned under the trigger aligned right, width 16rem, max height 60vh scrolling, border `--border`. It closes on mouse down outside and on Escape (listeners only while open).

Sections in order:
1. Checkbox "Assigned to me" bound to assignedToMe.
2. Status heading with checkboxes bound to f.status for open, draft, closed, merged (capitalized). Linear shows only open and closed.
3. GitHub only: a Show heading with checkboxes Issues and Pull requests, checked when that kind is not in hiddenKinds; toggling adds or removes the kind (issue, pr) from hiddenKinds.
4. Time heading with a select labeled "Time" (class `st-input`): options all, day, week, month with labels for all time, today, last 7 days, last 30 days.
5. Linear: Teams heading with one checkbox per team, checked when not hidden; toggling calls `setHiddenLinear({teams})` with the toggled list (server saved). Projects heading from `linearProjectOptions(items)`, checked when not in f.hiddenLinearProjects; toggling calls `setHiddenLinear({projects})`.
   GitHub: Repositories heading, one checkbox per repo, checked when not in f.hiddenProjects, toggling uses set({hiddenProjects}). The repo list is the union of `cloned` and the repos of the items, de-duplicated, sorted case-insensitively.
6. A text-style "Reset filters" button: set(`DEFAULT_INBOX_FILTERS`) and, for Linear only, `setHiddenLinear({ teams: [], projects: [] })`. A test asserts this exact call form.

Checkbox rows are labels, min height 8, rounded `--r-control`, hover `--hover`. Headings use meta size and `--text-2`.

## 9. InboxComments.tsx

Export `InboxComments({item, comments, onPosted})`.

Section labeled "Comments". Heading shows the count (comments plus their replies) with singular or plural noun; e2e expects the text "2 comments" for one comment with one reply. Then a list of top-level comments, each with author (emphasized), relative time, markdown body. Top-level comments (depth 0) get a small underlined Reply link button that opens an inline reply box with autofocus and a Cancel. Replies are indented with a left border and are not replyable. Below the list is a top-level reply box.

Reply box: textarea (rows 3, class `st-input`, resizable vertically), aria-label "Reply to comment" when it is for a parent comment and "Write a reply" for the top-level box, with a placeholder. A primary `Button` "Reply" (shows a busy label while posting) disabled when busy or text is blank; ghost Cancel only for the inline box. Error from a failed post shows in a role alert paragraph (message of the error or a fallback). On success: clear text, call done (inline box closes too) and `onPosted` refreshes details. The textarea is disabled while busy. For GitHub, an inline reply box starts prefilled with a quote of the first line of the parent comment (greater-than prefix, trimmed, then a blank line); Linear starts empty.

Posting goes through `runAction`: Linear calls action `comment` with `{issueId: item.id, body, parentId (only if replying), confirm: true}`; GitHub calls action `comment` with `{kind, repo, number, body, confirm: true}`. Clicking Reply is the confirmation, so `confirm: true` is always sent. A test matches these call shapes in the source text: keep the literal forms `runAction('linear', 'comment', {` and `runAction('github', 'comment', {` with `confirm: true })` closing each, and no `}` inside the GitHub argument object before `confirm`.

## 10. InboxView.tsx

Exports `InboxPage({tab, onTab})` (named export, lazy imported by main.tsx as `m.InboxPage`). main.tsx renders it as `<InboxPage tab={inbox.tab} onTab={openInbox} />` (a test matches this in main.tsx, so main.tsx is not changed). Nothing else is imported from this file elsewhere.

### Page layout
`main` element, id main, tabIndex -1, aria-label "Inbox", full height, padding 6, flex column. A page title h1 (class `nk-page-title`) reading Inbox. Under it two glass `Panel`s side by side with a gap: a fixed 24rem list panel on the left, a flexible detail panel on the right.

### List panel
Top block: row one has a `Segmented` (label "Inbox source", options GitHub and Linear, radio roles; e2e clicks radio "Linear") and `InboxConnectMenu`. Row two is a role search area: a search input (type search, aria-label and placeholder "Filter inbox", class `st-input`, search icon at left) bound to filters.search; then `InboxFiltersMenu`; then `IconButton` "Mark all read" (CheckCheck) which marks all currently shown items seen; then `IconButton` "Refresh" (RefreshCw) which bumps a reload counter.

List body scrolls, labeled "<Provider> items". Exclusive states in priority order:
1. Connectors loaded and this provider not signed in: a message that it is not connected and to use Add connector.
2. Error: role alert with the message. The shown error is the fetch error, or the teams error only while waiting on teams.
3. Items not yet loaded: role status loading text.
4. Filtered list empty: a no-matching-items message.
5. Otherwise a list of `InboxMiniCard` in the order given by `applyInboxFilters`. Active card is the selected one; unseen from `isInboxItemUnseen`; click selects by `inboxKey`.

### Detail panel
When there is a selected item, render Detail; otherwise a centered message prompting selection. Selected item is the one whose key equals the selected key, else the first shown item, else none. Whenever the selected item is unseen it is marked seen (markInboxSeen with that one item).

### Loading and filters logic
- Provider (`id`) comes from the tab prop. On a provider change: reload saved filters for it, clear items, selection and error.
- Filters are saved on every change.
- Signed-in state comes from `useConnectors().list`.
- GitHub signed in: load repos cloned on this device with `githubRepos()` (errors ignored) and pass them to the filter menu.
- Linear signed in: load teams with `linearTeams()`; on failure set `teamsError` with a fallback message; the effect depends on provider, signedIn and the reload counter so Refresh retries.
- Hidden Linear teams come from the seen state. If any are hidden and teams are not yet loaded, the item fetch waits (`waitingTeams`) and the teams error is shown if there is one.
- Item fetch runs when signed in and not waiting. It calls `fetchInboxItems(provider, {state: inboxFetchState(f), mine: f.assignedToMe, teamIds})`. teamIds is set only for Linear with hidden teams, and is the visible team ids (`teamKey` is their comma-joined string); if that list is empty, set items to an empty list without fetching. On success set items and seed the seen state; on failure set an error with a fallback. Late results are ignored after cleanup. Tests match the dependency arrays and literal forms listed in section 14, so do not reorder.
- Hidden Linear projects come from the server's seen state when loaded and override the local filter value; the local value is used until then.
- Filter menu `active` flag comes from `hasActiveInboxFilters(filters, provider, hiddenTeams)`.

### Detail component
Props `item`, `onChanged`. An `article` with aria-label of ref plus title, scrolling, padding 6. Contains the markdown style tag. Reads `fetchInboxDetails(item)` whenever the item key, its updatedAt, or a local nonce changes; resets details, error and the pending confirmation first; ignores stale results; load failure shows a role alert with fallback text.

Content top to bottom:
1. Meta line (meta size, `--text-2`): provider mark, status icon, kind label and ref, status text (Linear shows its state name, others the inboxItemStatus), and the repo or Linear team name when present.
2. Title as h2 (page font size, semibold).
3. People line: author plus assignee logins, de-duplicated, comma joined, then Updated and the relative time.
4. Action row: primary Button "Send to agent" which fires `canopy:new-chat` with `inboxAgentPrompt(item, body)`; a project picker menu; a default Button "Ask" which fires the same event with `inboxAskPrompt(item, body)`; an external link styled `nk-btn nk-btn-default` with the ExternalLink icon, opens in a new tab with rel noreferrer, text "Open in GitHub" or "Open in Linear"; and for GitHub PRs only an "Actions" menu (label "Pull request actions").
5. Pending confirmation bar (role alertdialog, label "Confirm action", class `cg-glass-sm`): text naming the action, ref and provider, a primary Confirm button (busy label while running, disabled when busy) and a ghost Cancel. Confirm runs `githubPrAction(item, action)`, then clears the confirmation and calls `onChanged` (which reloads the list); failure shows the error with a fallback.
6. Label chips for every label.
7. Error alert if any; a loading status while details are absent and no error.
8. Once loaded: description rendered as markdown, or a muted no-description message when the trimmed body is empty; then `InboxComments`, whose onPosted bumps the nonce to reload details.

Project picker: a `Menu` (label "Project", title for the chat's project) whose entries are a no-project entry (empty value) plus every local, non-archived project with a folder (from `useProjects`), labeled by project name. Trigger shows the current label, truncated. Selection persists to `canopy.inbox.project`. The cwd passed to new-chat is the folder if it still matches a local project, else undefined. Initial value is read from storage.

PR action menu rules by `inboxItemStatus`: Merged gives no actions (menu hidden). Closed gives reopen. Draft gives ready and close. Open gives merge, squash, rebase, draft, close. Labels in order: Merge, Squash and merge, Rebase and merge, Convert to draft, Close; Reopen; Mark ready. Ids are the `GithubPrAction` values merge, squash, rebase, draft, ready, close, reopen. Selecting an entry only asks for confirmation; nothing runs until Confirm. Non-PR items and all Linear items have no actions menu.

## 11. Keyboard

No custom shortcuts. Filters menu closes on Escape. Search box is a native search input. Cards, buttons and the segmented radios use native focus. The page container is focusable programmatically (tabIndex -1) so the skip target `#main` works.

## 12. Kit and CSS used

From `../ui`: `Button` (variants primary, ghost, default; icon prop), `IconButton` (icon, label, active), `Menu` (label, title, trigger, entries, value, onSelect, width), `Panel` (glass, padded false), `Segmented`. CSS classes: `nk-page-title`, `nk-btn`, `nk-btn-default`, `cg-glass-sm`, `st-input`, `aw-unread-dot`. Tokens: `--fs-page`, `--fs-title`, `--fs-body`, `--fs-meta`, `--fs-chip`, `--text-primary`, `--text-2`, `--text-quiet`, `--border`, `--hover`, `--raised`, `--r-control`, `--r-chip`. Icons from lucide-react as named above. Primary text must stay within the DESIGN.md contrast and size floors.

## 13. Outside users of these modules

- Sidebar.tsx imports `useInboxUnread`, `openInbox`, `useInboxRoute`. The nav button has title "Inbox", onClick calls `openInbox()` with no args, aria-current page when open and not board or settings; count is waiting chats plus unread. Sidebar must not reference InboxBar or ConnectorInbox.
- main.tsx imports `closeInbox`, `keepInboxUrl`, `openInbox`, `useInboxPage` from ./inbox/route, lazy-loads `InboxPage`, closes the Inbox when other pages open, and registers palette entries Open GitHub and Open Linear calling `openInbox('github'|'linear')`.
- connectors/route.ts re-exports `closeInbox` as `closeWorkItems` and `openWorkItem`.
- breeze/route.ts and canopies/route.ts import `closeInbox`.

## 14. Tests that assert on these modules

- web/src/inbox/inbox.test.mjs (source text checks): reply posts use runAction with `confirm: true` for both providers (InboxComments); Reset filters source contains the call `set({ ...DEFAULT_INBOX_FILTERS }); if (linear) void setHiddenLinear({ teams: [], projects: [] });` (InboxFiltersMenu); InboxView has `linearTeams().then(setTeams, (e) => setTeamsError(` and not a silent-ignore form, the teams effect deps `[id, signedIn, reload]`, and `const shownError = error || (waitingTeams ? teamsError : '');`; InboxView has `if (teamIds && !teamIds.length) { setItems([]); return; }`; the item fetch deps are `[id, signedIn, waitingTeams, fetchState, f.assignedToMe, teamKey, reload]`. These names (id, teamKey, waitingTeams, fetchState, reload, shownError, teamsError, setTeams, setItems, DEFAULT_INBOX_FILTERS) must be kept, or the test updated in the same change.
- web/src/inboxUi.test.mjs: Sidebar mentions `useInboxUnread` and not InboxBar or ConnectorInbox; main.tsx contains `import('./inbox/InboxView')` and `<InboxPage tab={inbox.tab} onTab={openInbox}` and no WorkItemsPage. (Its third test is about Settings Archive and Inbox settings, not this folder.)
- web/src/connectorRoute.test.mjs: Sidebar has the text `title="Inbox" onClick={() => openInbox()}`; route.ts behavior for `legacyInboxTab` and `readInboxRoute` cases in section 2 (legacy links, bogus tab keeps prev tab, non-inbox view closes, settings keeps open only when previously open). Other tests there cover connectors/api and settings sections, not this folder.
- e2e/inbox.spec.mjs (1712x1000 dark, mocked connector endpoints): GitHub tab shows heading Inbox, both items as buttons by title, an article with heading of the first item, button Send to agent, link Open in GitHub, text "2 comments", and clicking the second item changes the article heading. Linear tab shows both issues, link Open in Linear, typing in the "Filter inbox" field hides non-matching items, typing in "Write a reply" then clicking the last button named exactly "Reply" posts once with provider linear, issueId lin-1 and the body. Tabs: clicking radio Linear shows Linear items; clicking button Add connector emits `canopy:open-settings` with detail `inbox`. The mocks use `/api/connectors`, `/api/connectors/inbox-seen`, and `/api/connectors/<id>/actions/<action>` for items, issues, teams, details, comment.
