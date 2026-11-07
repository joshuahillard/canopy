# Automations behavior spec

Clean-room spec for the Automations feature in Canopy. A builder who has not seen the old files should be able to rebuild every module from this. Template catalog (`web/src/automations/templates.ts`, `templates.test.mjs`) is out of scope and stays as is. Its exports used here: `AUTOMATION_TEMPLATES`, `AUTOMATION_TEMPLATE_CATEGORIES`, `templatesForCategory(categoryId)`, type `TemplateIcon`. Each template has `id`, `name`, `description`, `icon`, `trigger` (a partial trigger with at least `kind` and `event`), and `triggerLabel` (display string). The first category id is `popular`.

Words in this spec about visible text describe purpose only. Do not reuse old wording. Quoted values are API paths, field names, event names, constants, test ids or aria roles.

Contents: 1 Data shapes and constants. 2 model.ts. 3 api.ts. 4 AutomationsPage. 5 AutomationList. 6 AutomationEditor. 7 TriggerEditor. 8 RunHistory. 9 TemplateGallery. 10 CloudAgents. 11 ProjectAutomations and sidebar integration. 12 automationsRoute. 13 Other consumers. 14 Server module. 15 Shared kit and CSS. 16 Tests that assert on these modules.

---

## 1. Data shapes and constants (client, must stay)

Schedule kinds: `hourly`, `daily`, `weekdays`, `weekly`. Trigger kinds: `time`, `github`, `linear`, `jira`, `gitlab`, `azuredevops`. Only `time`, `github`, `linear` are supported; the other three are listed but refused.

Trigger fields: `id`, `kind`, `event`, `scheduleKind`, `minute` (0 to 59, used by hourly), `time` (HH:MM 24 hour, used by daily, weekdays, weekly), `dayOfWeek` (0 Sunday to 6), `repo`, `branch`, `actor` (strings, empty means any). A time trigger has `event` equal to `schedule`.

Workspace: `mode` is `current`, `worktree` or `existing`; `path` only for `existing`.

Run: `id`, `automationId`, `status` (`pending`, `running`, `waiting`, `done`, `failed`, `cancelled`), `sessionId` or null, `startedAt`, `endedAt` or null, `error`, `summary`, `posted`, `needsInput`, `source` (`{title,url}` or null), `trigger` (`scheduled`, `manual`, `event`), `event`, optional `skipped`, `url`, `account`. The view status adds `succeeded` and `skipped` in place of `done`: `pending, running, waiting, succeeded, failed, skipped, cancelled`.

Permission modes, in this order, ids and meaning: `acceptEdits` (accept edits), `default` (ask each time), `plan` (plan only), `auto`, `bypassPermissions`. Default for new drafts is `acceptEdits`.

Automation: `id`, `name`, optional `description`, `prompt`, `cwd`, `model` or null, optional `agent` (cloud agent id), optional `canopy`, optional `mode`, `enabled`, `triggers[]`, `missedRunGraceMinutes`, `workspace`, `created`, `lastError`, `nextDue` (ISO or null), `lastRun` (Run or null).

Draft (editor state): `id?`, `name`, `description`, `prompt`, `cwd`, `canopy?`, `model` (empty string means default), `permissionMode`, `workspaceMode`, `workspacePath`, `triggers`, `missedRunGraceMinutes`, `enabled`.

Constants exported: `MAX_AUTOMATIONS` 20, `MAX_TRIGGERS` 8, `DEFAULT_GRACE_MINUTES` 120, `DAYS` (Sunday first, full English names).

Trigger kind table `TRIGGER_KINDS`: ordered Schedule (time), GitHub, Linear, Jira, GitLab, Azure DevOps. Each has `id`, `label`, `supported`, and unsupported ones carry a `note` saying there is no connector in Canopy. Exactly three are unsupported.

Event table `TRIGGER_EVENTS` per kind (event ids, with a lowercase phrase that completes "When ..."): time has `schedule`; github has `pull_request_opened`, `draft_opened`, `issue_opened`; linear has `issue_created`; jira has `issue_created`; gitlab has `merge_request_opened`; azuredevops has `pull_request_created`.

## 2. web/src/automations/model.ts

Job: pure types, constants and helpers shared by every UI file and by tests. No React, no network. Imported by name from `.ts` in node tests.

Exports that must stay (names and behavior):

- `newTrigger(kind = 'time')` returns a trigger with a unique id (time-based prefix plus counter, so two calls never collide), `event` set to the first event of that kind, `scheduleKind` daily, minute 0, time 09:00, dayOfWeek 1 (Monday), empty repo, branch and actor.
- `triggerLabel(trigger)` returns a sentence. Time: hourly reads "every hour at :MM" (minute zero padded); daily "every day at HH:MM"; weekdays "every weekday at HH:MM"; weekly "every <Day name> at HH:MM" (falls back to the word week if the day index is out of range). Event kinds: "When <event phrase>" then optional " in <repo>", " on <branch>", " by <actor>" in that order, each only when non-empty; an unknown event id prints the raw id. Test strings: "Every hour at :05", "Every day at 09:00", "Every weekday at 08:30", "Every Sunday at 10:30", "When a pull request is opened in o/r", "When an issue is created".
- `automationScheduleLabel({triggers})`: no triggers gives a short no-triggers phrase ("No triggers" is asserted); one trigger gives its label; more than one gives the first label followed by " +N" where N is the remaining count.
- `newDraft(cwd = '')`: empty name, description, prompt, model; `permissionMode` acceptEdits; workspace current with empty path; one new time trigger; grace 120; `enabled` false (new automations start paused, asserted).
- `draftFromTemplate(template, cwd = '')`: newDraft plus the template's name, description, prompt; triggers is a single trigger built as `newTrigger(template.trigger.kind)` overlaid with the template trigger's fields.
- `draftFromAutomation(automation)`: copy into a draft; model null becomes empty string; `mode` missing becomes acceptEdits; workspace path missing becomes empty; description missing becomes empty; triggers are copied (not shared); keeps `id` and `canopy`.
- `withServerEnabled(draft, base, enabled)` returns `[draft', base']`. `base'` always takes the server value. `draft'` takes it only when the draft's `enabled` equals the base's `enabled` (no unsaved enabled edit); otherwise the draft is untouched. Purpose: a pause from the list must not be undone by Save, yet an unsaved toggle must survive.
- `validate(draft)` returns the first error string or null. Order of checks: name blank, prompt blank, cwd blank, no triggers, more than `MAX_TRIGGERS`, per trigger (see below), grace not a non-negative integer, workspace `existing` with blank path. Per trigger: unsupported kind gives an error naming the kind and the no-connector note; non-time supported kinds pass; hourly requires an integer minute 0 to 59; any other schedule requires time matching `HH:MM` 00:00 to 23:59 (an hourly trigger's time field is not checked, asserted); weekly also requires an integer dayOfWeek 0 to 6. Tests match error text by these substrings: name error contains "Name"; prompt error contains "Prompt"; cwd error contains "project"; no triggers contains "trigger"; bad time contains "HH:MM"; bad minute contains "Minute"; bad weekday contains "weekday"; blank existing-worktree path contains "path"; unsupported kind contains "No connector".
- `toPayload(draft)`: trims name, description, prompt, cwd; `canopy` defaults to null; `model` empty becomes null; `mode` is the permission mode; `workspace` is `{mode:'existing', path: trimmed}` for existing, else `{mode}` only; passes triggers, grace and enabled through.
- `normalize(raw)`: accepts server records, including old ones with `trigger` and `schedule` and no `triggers`. If `triggers` is an array, each is merged over `newTrigger(kind)` defaults. Otherwise build one trigger: kind from `raw.trigger.kind` (default time); for time with a `schedule`, copy the schedule fields and map `schedule.kind` to `scheduleKind`; for others, use `raw.trigger.event` unless it equals the old value `pr`; github with no usable event gets `pull_request_opened`; linear gets `issue_created` through the default. Remove `trigger` and `schedule` from the result. Defaults: grace 120, workspace `{mode:'current'}`, `lastRun` null.
- `runStatus(run)`: `done` becomes `skipped` when `run.skipped` else `succeeded`; every other status passes through.
- `runChatShown(run)`: true only when `sessionId` is present and (`posted` or `needsInput`). Mirrors the server hiding quiet-run chats.
- `runTriggerLabel(run)`: manual gives "Manual"; event gives "Event: <source title>" or plain "Event" when no title; anything else "Scheduled".
- `formatRunAt(at)`: accepts ISO string or ms number; invalid, null or non-positive gives an em dash; else "D Mon, HH:MM" (day number unpadded, short month name in the browser locale, 24 hour padded time, local zone). Test: "4 <Mon>, 09:05".
- `formatRunDuration(run, now = Date.now())`: end is `endedAt`, or `now` when status is pending or running; invalid, missing end, or end before start gives em dash; under one minute "< 1m"; under an hour "Nm"; otherwise "Hh" or "Hh Mm" when minutes remain.
- `nextRunPreview(at)`: "Next run <short weekday> <day> <short month>, HH:MM <short zone name>" with commas removed from the date part; test matches `Next run ...4..., 09:05`.
- `ownerOf(automation, canopies, folderOf = () => undefined)`: returns the owning canopy id. Order: `automation.canopy` if it names a known canopy; else `automation.agent` if it names a known canopy; else the first canopy whose `cwd` equals the automation cwd or whose `projects` list contains a project id whose `folderOf` equals the automation cwd; else the first canopy; else null (no canopies).
- `TRIGGER_KINDS`, `TRIGGER_EVENTS`, `PERMISSION_MODES`, `MAX_AUTOMATIONS`, `MAX_TRIGGERS`, `DEFAULT_GRACE_MINUTES`, `DAYS`, and the types `ScheduleKind, TriggerKind, AutomationTrigger, Workspace, RunStatusView, Run, PermissionMode, Automation, Draft, TemplateLike`.

## 3. web/src/automations/api.ts

Job: thin fetch layer using `call(path, method?, body?)` from `web/src/settings/ui`, which returns `{ok, error?, data}`. Results keep that shape.

Exports (must stay):

- `listAutomations()` GET `api/automations`; data is `{automations, max, events?, timeZone?}` with each automation passed through `normalize`.
- `saveAutomation(draft)`: PATCH `api/automations/<id>` when the draft has an id, else POST `api/automations`; body is `toPayload(draft)`; data is the normalized record.
- `setEnabled(id, on)` PATCH `api/automations/<id>` with `{enabled}`.
- `deleteAutomation(id)` DELETE `api/automations/<id>`.
- `runNow(id)` POST `api/automations/<id>/run`.
- `listRuns(id)` GET `api/automations/<id>/runs`, data `{runs}`.
- `listAllRuns(limit = 50)` GET `api/automation-runs?limit=<n>`.
- `cancelRun(runId)` POST `api/automation-runs/<runId>/cancel`.
- Type `RemoteAgents`: `account {email, expected, configDir, ok, error}`, `environment`, `agents[] {id, name, cwd, model, effort, lastRun {account, startedAt, url} | null}`. `listRemoteAgents()` GET `api/remote-agents`; `startRemoteAgent(id)` POST `api/remote-agents/<id>/start` with an empty object body.
- `useAutomationList()` hook: state starts as an empty array; loads on mount and every 30 s; keeps the last list on failure; clears its timer on unmount; returns the array.

## 4. AutomationsPage.tsx

Export: `AutomationsPage({ onOpenChat(key), canopy? })`. Mounted lazily by `main.tsx` (the legacy full-page route, no canopy prop, `onOpenChat` opens a chat) and by `CanopyView` (Automations view of a canopy, with `canopy` set to the canopy id and `onOpenChat` dispatching the window event `canopy:open-chat` with the chat key as detail).

Layout: a flex row with 8 px gap and padding: a left list column (AutomationList, 280 px) and a right glass main pane. A decorative field backdrop (`dg-field-pin` with `dg-field`, absolutely positioned across the top, aria-hidden) sits behind both.

State: `list` (null while first load), `zone` (server time zone name), `error`, `toggleError`, `query`, `pane`, a ref `dirty`.

Pane kinds: gallery (optional `cwd`), runs (all runs), agents (cloud agents), new (a draft and a counter used as React key), edit (an automation id).

Data: loads with `listAutomations` on mount and every 15 s. Failure sets an error message and, if there was no list yet, an empty list so loading ends. Success clears the error and stores timeZone. Cloud agent names are fetched once from `listRemoteAgents` into a map id to name; lookup falls back to the id.

Project cwd for new drafts: the canopy's `cwd` when `canopy` is set and found, else the first local, non-archived project with a folder (from `useProjects`). `projectName(dir)`: the project name for a folder, else the last path segment, else the dir.

Which pane shows: the chosen pane; if none chosen, edit the first listed automation, or the gallery when the list is empty. An edit pane whose automation is not in the (loaded) list falls back to the gallery.

Visible list: filtered to automations whose `ownerOf` equals `canopy` when `canopy` is set; then by the query, case-insensitive substring over a haystack of name, cwd, project name, all trigger labels joined, and model label.

Toggle: `setEnabled`, then show the server error or clear it, then reload.

Navigation guard: `go(pane)` asks the user to confirm discarding when the editor reported unsaved changes; cancel keeps the current pane. Selecting the already-open automation does nothing.

Sidebar targets: on mount and on every window event `canopy:automation-target` it calls `takeAutomationTarget()`; a target with `id` opens that automation's edit pane; a target with `cwd` opens the gallery with that cwd. Re-subscribes when `canopy` changes.

Error banner: a role `alert` box at the top of the main pane shows `toggleError || error`.

Pane contents: gallery renders TemplateGallery; choosing blank or a template starts a `new` pane with `newDraft` or `draftFromTemplate` using the gallery's cwd or the default cwd and carrying `canopy`. Runs renders RunHistory (all automations) in a scrolling padded area. Agents renders CloudAgents with `projectName`. New renders AutomationEditor with `automation={null}`; on save it switches to edit for the new id and reloads; on delete it returns to the gallery. Edit renders AutomationEditor keyed by id with `draftFromAutomation(selected)`; on save it reloads; on delete it clears the pane and reloads. The editor receives `timeZone`, `onOpenChat`, and `onDirty` that writes the ref.

## 5. AutomationList.tsx

Export: `AutomationList(props)`. Props: `automations`, `loading`, `query`, `onQuery`, `activeId`, `projectName(cwd)`, `onSelect(id)`, `onToggle(automation, on)`, `onNew`, `onAllRuns`, `allRunsActive`, `onAgents`, `agentsActive`, `agentName(id)`.

Structure: an `aside` with aria-label naming it automations, glass, fixed 280 px, no shrink. Top bar: a filter text input (visually hidden label, placeholder describing filtering, no spellcheck or autocomplete) with a search icon inside at the left, and a new-automation icon button (Plus). Middle: scrolling list. Bottom: two ghost buttons, All runs and Cloud agents, left aligned, with `aria-pressed` reflecting `allRunsActive` and `agentsActive`.

Each row: a button with aria-label "Open <name>" (that is the accessible name tests and users rely on), `aria-current` true when active. Line 1, small and dim: a trigger icon for the first trigger kind (default time) plus the first trigger label with " +N" for extra triggers, or a no-trigger phrase when empty. Line 2: name, truncated, semibold. Line 3: project name, then a centered dot and the last run start time (`formatRunAt`) when a last run exists, and on the right the model label (cloud agent rows show the agent name followed by a cloud-agent phrase; otherwise the model label from `MODELS`, or a default-model phrase). The active row uses the raised fill; others hover-fill. At the top right of each row sits a Switch (from `settings/ui`) with label "Pause <name>" when on and "Enable <name>" when off; changing it calls `onToggle`.

States: loading shows a centered dim loading line; empty shows a no-matches line when a query is typed, else a no-automations-yet line.

Reuses `TriggerMark` exported from TemplateGallery (see section 9).

## 6. AutomationEditor.tsx

Export: `AutomationEditor({ initial: Draft, automation: Automation | null, timeZone?, onSaved(automation), onDeleted(), onOpenChat(key), onDirty(boolean) })`. A form.

State: `draft`, `base` (last saved draft), tab (`settings` or `history`), saving, running, error, confirming (delete confirmation). Dirty is true when draft differs from base (compare by serialized value). `onDirty` fires on each change and with false on unmount. When the passed automation's `enabled` changes (list switch), apply `withServerEnabled` to draft and base. The id is `automation.id` or `draft.id`; an automation without an id is a new one.

Header (max width 5xl, padded): a large borderless title input (aria-label for the automation name, placeholder meaning untitled, autofocus only when new). Right side: for saved automations a Run now button (Play icon, spinner icon while starting) that is disabled while starting or while the draft is dirty, with a tooltip explaining that saved changes run; and a primary submit button labelled Save for saved automations (disabled when not dirty or while saving) or Create for new ones (disabled only while saving).

Status line under the title (small, dim): a Switch bound to `draft.enabled` (label flips between pause and enable); an active or inactive word; the cwd, truncated, with the full path as title; the next run preview (`nextRunPreview(automation.nextDue)`) only when the automation is enabled and has a `nextDue`; the automation's `lastError` if any; and, for saved ones, an overflow Menu (MoreHorizontal icon, label meaning automation actions) with one entry, delete.

Delete confirmation: choosing delete shows a `role="alertdialog"` banner (small glass, stale-colored border) with a question that includes the name (or the untitled word) and warns run history is deleted too, plus Cancel and Delete buttons. Delete calls `deleteAutomation`; success calls `onDeleted`; failure shows the error and hides the dialog.

Error line (`role="alert"`): shows the latest validation or API error. Submit runs `validate`; on error shows it and does not call the server. Otherwise `saveAutomation`; a failed or empty result shows the server error or a generic save-failed text; success sets `base = draft`, clears the error, calls `onSaved(data)`. Run now calls `runNow(id)`; success clears the error and switches to the history tab; failure shows the error or a generic could-not-start text.

Tabs: only for saved automations, a Segmented control (aria-label names the automation view) with options settings (editor) and history (run history). New automations have just the settings view.

History view: a section titled run history containing `RunHistory` for that automation id.

Settings view has three sections with small dim headings:

1. Triggers: `TriggerEditor` with `draft.triggers` and `timeZone`.
2. Instructions: a textarea, 8 rows, aria-label "Instructions", placeholder asking what Claude should do on each run, bound to `prompt`.
3. Session: a glass card of `Row`s (from `settings/ui`, each with a label and a hint line):
   - Project: a Menu pick of local, non-archived project folders (first entry is a "choose a project" placeholder with empty value; shows the placeholder when the current cwd is not a known folder; choosing the placeholder does nothing) plus a free text input (aria-label "Folder path") bound to `cwd`.
   - Model: Menu with a default entry (empty value) and every entry of `MODELS` (`id`, `label`).
   - Workspace: Menu with three options (current folder, new git worktree, existing worktree). When existing, a text input (aria-label "Worktree path") appears bound to `workspacePath`.
   - Permission mode: Menu over `PERMISSION_MODES`.
   - Missed-run grace: Menu with values 0 (no catch up), 30, 120, 720, 1440 minutes, labeled as do-not-catch-up, 30 minutes, 2 hours, 12 hours, 24 hours. If the draft holds another number, that number is prepended as "N minutes".

Menu is called with `label`, `trigger` (the current label), `entries` (`{value,label}`), `value`, `onSelect`, `width` 220.

## 7. TriggerEditor.tsx

Exports: `TriggerEditor({ triggers, timeZone?, onChange(triggers) })`, `TriggerMark({ kind, size = 14, className })`, `zoneLabel(zone?, at = new Date())`.

`TriggerMark`: icon by kind: Clock for time, Github for github, CircleDot for linear, GitBranch for anything else; aria-hidden, no shrink, dim text color by default.

`zoneLabel`: the zone's current GMT offset in short form, such as "GMT-5". With a zone name it uses `Intl.DateTimeFormat` with `timeZoneName: 'shortOffset'`; if the zone is invalid or missing, it uses the browser offset formatted as `GMT`, a sign, hours, and `:MM` only when minutes are non-zero. Schedules run on the server clock, so this label tells the user which clock applies.

Editor box: glass card. Existing triggers listed with a bottom border, then the Add trigger control. Limit of 8 triggers (`MAX_TRIGGERS` literal here too): at the limit the Add control is disabled.

Trigger row (min height 40): a TriggerMark, a wrapping sentence of controls, and a remove IconButton (X, label meaning remove trigger).

Time sentence: leading words depend on schedule kind (every hour at; every day at; every weekday at; every week on). Weekly adds a Day Menu (all `DAYS`, value is the index as string) followed by the word at. Hourly shows a Minute Menu with options :00 :15 :30 :45; the others show a Time Menu with half-hour slots from 00:00 to 23:30. If the stored time is not on the half-hour grid it is prepended so it still displays. After the controls comes the zone label in dim text. Each Menu has width 180 and a label naming the control (Day, Minute, Time).

Event sentence: "When <event phrase>"; for github adds "in" and a repo text input (aria-label "Repository", placeholder meaning any repo as owner/name) and "on" and a branch input (aria-label "Branch", placeholder any branch); all event triggers end with "by" and an actor input (aria-label "Actor", placeholder anyone). The inputs use the settings `st-input` class, 9 rem wide.

Add trigger control: a ghost button with Plus icon, `aria-haspopup="menu"`, `aria-expanded` mirroring open state. Clicking toggles a popover (`role="menu"`, aria-label meaning choose automation trigger, glass, 18 rem wide, anchored below left). Closes on outside mousedown and on Escape (Escape stops propagation). Contents: a search field (autofocus, visually hidden label, placeholder meaning search triggers) that filters trigger kinds by label substring, case-insensitive; a scrolling list (max 20 rem) of kinds in the table order. A supported kind is a `menuitem` button with `aria-expanded`; clicking toggles its sublist and shows a chevron that rotates when expanded. An unsupported kind has `aria-disabled`, a dim style, a title holding its note, and a right-aligned no-connector label; clicking does nothing. The sublist: for time, four items (hourly, daily, weekdays, weekly; labels capitalized as Hourly, Daily, Weekdays, Weekly); for others, that kind's events with the first letter capitalized. Picking an item adds a new trigger: time kinds with `scheduleKind` set to the pick; event kinds with `event` set; then closes and resets query and expansion. No matches shows a centered dim line.

## 8. RunHistory.tsx

Export: `RunHistory({ automationId?, onOpenChat(key) })`. With an id it lists that automation's runs (`listRuns`); without, all runs (`listAllRuns`).

Loading: fetch on mount, again whenever `automationId` changes (resets to loading), and every 10 s. Failure shows the error text in a `role="alert"` line (generic could-not-load text if the server gave none). Before first data shows a dim loading line. Success with zero runs shows a centered glass empty card with one text for a single automation and another for all runs.

Table: glass card with a header row and a grid of four columns: trigger (flexible), started (9.5 rem), status (6.75 rem), duration (3.5 rem, right aligned, tabular numbers). Header labels: trigger, started, status, duration. At most the first 100 runs are rendered, in the order the server returns (newest first).

Row: line 1 is a mark icon (Hand for manual, Github when the run has a `source` but is not manual, otherwise Clock) and `runTriggerLabel`. Optional line 2, shown when any of these exist: a detail string (the run's `error`, else a nothing-to-report phrase when `skipped`, else its `summary`), truncated with the full text in title; an external link (when `run.url` is set) opening in a new tab with `rel="noreferrer"`, title `run.account`; an open-chat ghost button when `runChatShown`, which calls `onOpenChat(liveKey(sessionId))` (`liveKey` from `web/src/api`); a cancel ghost button when the view status is active (`pending`, `running`, `waiting`), which calls `cancelRun(run.id)` and on success reloads, on failure shows the error. Columns: `formatRunAt(startedAt)`, a status pill, `formatRunDuration(run)`.

Status pill: rounded border chip with a label per view status (pending, running, waiting, succeeded, failed, skipped, cancelled). Running gets a spinning LoaderCircle. Tone: pending, running, waiting use accent text and border; succeeded uses primary text with the strong border; failed uses the `--stale` color; skipped and cancelled use dim text with the normal border.

## 9. TemplateGallery.tsx

Exports: `TemplateGallery({ onBlank(), onPick(template) })` and `TriggerMark({ kind, size = 12 })` (a different, smaller mark than section 7: GitPullRequest for github, CircleDot for linear, Clock for anything else; stroke width 1.75; used by AutomationList and the gallery).

Page: scrolling, centered, max width 5xl. Heading: "New automation" (the e2e test finds this heading by role and name; keep the text). Subtitle invites picking an example or starting from scratch. A Segmented control (aria-label meaning template categories, wrapping allowed) over `AUTOMATION_TEMPLATE_CATEGORIES` (`id`, `label`); starts on `popular`. Below it a grid: one column, two columns from 780 px viewport width.

First card is always the dashed "Start from scratch" card (e2e finds it by button name matching "Start from scratch"): a round raised disc with a Plus icon, a title, and a one line description about writing own instructions and choosing a trigger. Clicking calls `onBlank`. Then one card per template in `templatesForCategory(category)`: disc with the template's icon (icon names map to lucide icons: Search, TriangleAlert, FileText, CircleCheck, Lock, GitPullRequest, Inbox, Gauge, Terminal, NotebookPen), name, description, and at the bottom a mark for the template's trigger kind plus `triggerLabel` text. Clicking calls `onPick(template)`. Cards use the `cg-glass-sm` glass class, min height 37 units, hover brightens.

## 10. CloudAgents.tsx

Export: `CloudAgents({ projectName(cwd) })`. Shows Remote Control cloud agents that run on one fixed login.

Loads with `listRemoteAgents` on mount and every 15 s. Before first data a dim line shows the error if any (as `role="alert"`) else a loading text. Error text from a failed load is generic if the server gave none.

Layout, two `pv-card` blocks with `pv-row` rows:

- Account card: label and email (or a not-signed-in phrase), with the config directory as title; right side a status: a "login checked" phrase when `account.ok`, else a stale-colored refusing-to-start phrase. When not ok, an extra alert row shows `account.error`. When ok and a start error exists, an alert row shows that error.
- Agents card: one row per agent: name (semibold, truncated), a dim line of project name (via `projectName(cwd)`), model label (from `MODELS` by id, else the id), effort followed by an effort word, and, if there was a last run, the last run's account and start time (`formatRunAt`). Right side: an open-on-claude.ai link when the last run has a `url` (new tab, `noreferrer`), and a Start button. Start is disabled when the account is not ok or that agent is starting; it shows a starting word while busy. Clicking calls `startRemoteAgent(id)`, shows the error on failure, and always reloads.

## 11. ProjectAutomations and sidebar integration

`web/src/projects/ProjectAutomations.tsx` exports `ProjectAutomations({ automations, folder, onOpenChat(key) })`. It is a list of the project's automations used in two places: the sidebar tree when the project's switch is on the automations option, and the Overview tab of the project page (under a small heading). (This file is not under `web/src/automations/` but it depends on the automation API and is in scope.)

Per automation row (wrapper has class `group`, relative): a main button (classes `aw-chat-btn aw-auto-row`) with a Workflow icon and two lines: the name (class `aw-chat-title`, dim when disabled) and a sub line (`aw-auto-sub`) with a status dot (`cn-dot`, colored by state) then "<first trigger label or no-trigger text> · <state label>". Clicking calls `openAutomation({ id })`.

State label and dot color: not enabled gives paused (`--idle`); last run `pending` or `running` gives running (`--working`); `waiting` gives needs input (`--waiting`); `failed` gives last-run-failed (`--stale`); `done` gives last-ran-fine (`--done`); no last run gives not-run-yet (`--idle`). The e2e test asserts the exact text combination "Every Friday at 09:00 · Paused" and, after enabling, text matching "Not run yet", after the run starts, matching "Running"; keep these three labels' wording exactly (paused, not run yet, running) because tests match them.

Hover actions (class `aw-chat-actions`, absolutely at top right, visible on hover or focus within, always visible while confirming): two icon buttons: Run now (Zap icon, label "Run now") and pause or enable (Pause icon with label "Pause" when enabled; Play icon with label "Enable" when disabled). Run now is a two step action: first click only sets the confirm state and sends nothing; the hover actions are replaced by one ghost button labelled "Confirm run" (autofocus). Blur or Escape cancels confirm. Clicking confirm calls `runNow(id)` and on success marks the row as running locally. Pause or enable calls `setEnabled(id, !enabled)` and on success flips the displayed enabled state locally. Local flips (`paused`, `started`) are cleared whenever the list signature (id, enabled, last run id, last run status per automation) changes, so the 30 s refresh from `useAutomationList` is the truth.

Last run chat line under the row, when a last run exists: if `runChatShown(last)` a button (classes `aw-chat-btn aw-auto-chat`) with message icon labelled "Last run chat" that calls `onOpenChat(liveKey(sessionId))`; else if the run has a session id, a dim non-button line saying the chat was removed ("Chat removed" is matched by the e2e test); otherwise nothing.

After the list, a dim button with Plus and a New automation label (name "New automation", matched by e2e) calls `openAutomation({ cwd: folder })`.

Sidebar (`web/src/Sidebar.tsx`) uses, not owned by this spec but must keep working: `useAutomationList()` gives the list refreshed every 30 s; each automation is attached to the project whose local folder is the deepest folder that contains the automation's `cwd` (e2e: an automation in a subfolder counts toward the project, one outside does not); the project section has a Segmented control with options "Chats N" and "Automations N" (radio roles; e2e uses names `Chats 1`, `Automations 2`, and a regex `^Automations`); a nav button titled "Automations" calls `openAutomations`, and is current (`aria-current=page`) when `useAutomationsRoute()` is true and no board or settings is open. The command palette entry id `automations` runs `openAutomations`. `pageData.ts` carries `automations: Automation[]` in `ProjectPageData`, included in its change signature. `ProjectPage.tsx` calls `listAllRuns` to collect run session ids (refreshed with the automation list) so chats that automation runs started are not shown as typed-in chats.

## 12. web/src/automationsRoute.ts

Not in the assigned read list as a module to rebuild, but required by the above. Exports: `openAutomations()`, `openAutomation({id?, cwd?})`, `takeAutomationTarget()`, `closeAutomations()`, `keepAutomationsUrl()`, `useAutomationsRoute()`.

Behavior: open state is a module level boolean mirrored to the URL `?view=automations`; `view=settings` keeps the page open if it already was. `openAutomations` first looks for the current canopy id, else the first canopy from `api/canopies`; when one exists it closes the page state and opens that canopy's automations view; otherwise it closes the board and work items and shows the legacy page (pushes the URL, sets open). On load, an existing `?view=automations` URL redirects the same way. `openAutomation(target)` stores the target, fires the window event `canopy:automation-target`, then calls `openAutomations`. `takeAutomationTarget()` returns and clears the stored target. `closeAutomations` sets closed if open. `keepAutomationsUrl` restores the URL after a settings only change while open. `useAutomationsRoute` subscribes to the state for React.

## 13. Other consumers of model.ts and api.ts

- `web/src/canopies/api.ts`: type `Habit` is `Automation`. Season (habit) calls: GET `api/automations/<id>/runs`, POST `.../run`, PATCH `{enabled}`, PATCH `{prompt}`, DELETE, POST `api/automations` for create. The owned habit list filters `api/automations` by `ownerOf(h, canopies, folderOf) === canopyId`.
- `web/src/canopies/Habits.tsx`: imports `DAYS`, `DEFAULT_GRACE_MINUTES`, `automationScheduleLabel`, `newTrigger`, types `Run`, `ScheduleKind`. Shows the schedule label when enabled, else a paused word.
- `web/src/canopies/CanopyView.tsx`: a Segmented View control with Chat and Automations; Automations lazily mounts `AutomationsPage` inside a `cn-auto` scrolling box with `canopy` set.
- `web/src/main.tsx`: lazy import of `AutomationsPage` for the legacy route; calls `closeAutomations()` when the board or inbox opens, when the active chat changes, and on new chat; `keepAutomationsUrl()` with the other keepers.

## 14. server/automations.mjs

Exports that must stay: `createAutomations(options)`, `nextDue(schedule, afterMs)`, `SENTINEL` (the string `NOTHING_TO_REPORT`), `EVENTS` (`{github: [pull_request_opened, draft_opened, issue_opened], linear: [issue_created]}`).

Job: stores automations and runs, fires time triggers, polls GitHub and Linear for event triggers, starts a Claude chat (or a cloud agent session) per run, tracks it to an end state, and serves the HTTP routes.

Options of `createAutomations`: `file` (JSON store path), `sessions` (chat manager with `create, subscribe, stop, list, remove`), `connectors` (with `action(name, op, args, device)`), `remote` (cloud agents, optional), `now`, `uid`, `git` (async `(args,cwd)` returning `{code, stdout, stderr}`), `setTimer`, `clearTimer` (injectable and must return handles the test can clear), `cfg {worktreesDir, device}`. Tests inject these.

Constants: max automations 20; max stored runs 200; seen keys kept 500 (most recent); gone Claude ids kept 1000; default grace 120 min; grace allowed 0 to 10080; triggers per automation 1 to 8; run budget 1 hour (time spent waiting for approval does not count); approval wait limit 12 hours; event poll every 5 minutes; cloud session poll every 30 s; tick timer never longer than 60 s; summary is first 500 characters of the report.

Schedule math `nextDue(schedule, afterMs)` returns the first due time strictly after `afterMs`, in server local time. Hourly: the next time that has the given minute. Daily, weekdays (no Saturday or Sunday), weekly (given `dayOfWeek`): looks at up to nine days starting with the day of `afterMs`, builds the local clock time, returns the first strictly after. A local time that does not exist (spring forward) moves forward; a repeated hour (fall back) fires once (hourly keeps moving forward through the fall back hour). Returns null if nothing found. Schedule input is `{kind, minute|time, dayOfWeek}` (tests use `schedule.kind`).

Stored file shape (`automations.json`, compatible with existing data): `{ automations: [...], runs: [...], gone: [...] }`. Automation record: `id, name, description, prompt, cwd, model, agent, canopy, mode, triggers[], missedRunGraceMinutes, trigger, schedule, workspace, enabled, device, gen, created, lastDue (ms), seen[], seeded[], polledAt?, lastError`. The legacy mirror fields `trigger` (github event as `pr`, linear, or time) and `schedule` (the first time trigger's schedule or null) are derived on every save and must stay. Run record: `id, automationId, status, reason, due, source, trigger, event, startedAt, endedAt, sessionId, claudeSessionId, cwd, repo, base, branch, posted, needsInput, summary, error`, plus `cloudId, account, url, kept` when applicable. Save is atomic (via `writeAtomic` from `vault.mjs`) and a failed save is logged, not thrown; a corrupt or missing file starts empty.

Load migration: record without `missedRunGraceMinutes` gets 120. A record with no `triggers` array is built from legacy `trigger` and `schedule`; legacy seen keys are re-keyed under the new event trigger's id as `<triggerId>|<key>`, trigger ids are `<automationId>-time` and `<automationId>-event`, and a legacy `polled` flag becomes `seeded` for the event trigger; if legacy data is invalid the triggers list is empty. Records with triggers get `seeded` defaulted to empty. Runs without `trigger` get `event` if they had a source else `scheduled`; runs without `event` get null. `gone` defaults to an empty list.

Validation (`clean`, HTTP 400 with an `error` message on failure): name 1 to 100 chars required; description up to 2000 optional; prompt up to 20000 required; cwd up to 1000 required; model, agent, canopy up to 100 optional; permission mode must be in `SESSION_MODES` from `claudeAdapter.mjs` (default acceptEdits); workspace mode one of current, worktree, existing, and existing requires a path up to 1000; grace an integer 0 to 10080; triggers list 1 to 8 with unique ids; `enabled` true unless explicitly false. Trigger validation: jira, gitlab, azuredevops are refused with an error naming the kind and no connector; any other unknown kind is "unknown trigger"; time triggers validate the schedule (hourly minute 0 to 59; daily, weekdays, weekly need HH:MM; weekly needs dayOfWeek 0 to 6; unknown kind gives an error); github and linear check the event against `EVENTS` (the old value `pr` maps to `pull_request_opened`; linear defaults to `issue_created`) and trim repo (200), branch (200), actor (100). Old-shape bodies with `trigger` and `schedule` and no `triggers` are accepted on create and update, keeping existing trigger ids by kind on update. A trigger without an id gets a generated one.

Event filter rules: each event carries certain fields only: `pull_request_opened` repo, branch, actor; `issue_opened` and `draft_opened` repo, actor; `issue_created` actor. A filter on a field the event never carries is ignored; a filter on a field it does carry fails when the item lacks the field. Compare case-insensitively; an item's actor may be a list of names.

Create: refuses at 20 automations (409). Assigns `lastDue = now` so nothing is caught up before creation. Stores device from the request. Update: merges patch over record, revalidates; if enabling a disabled automation or if the time triggers changed, `lastDue = now` (no catch up for time that passed while paused or reconfigured). For event triggers that changed or were removed, their seen keys and seeded markers are dropped, `lastError` clears and a generation counter increments so an in flight poll discards its result. Remove: cancels active runs ("automation deleted"), deletes the record and its runs, and deletes the chats of quiet runs.

View of an automation (list and responses): the record without `lastDue, seen, seeded, polledAt`, plus `nextDue` (ISO of the earliest next time over time triggers after `lastDue`, null if disabled or none) and `lastRun` (most recent run with `skipped:true` added when status is done and nothing was posted, else null).

Run states: `pending` (record created, being started), `running`, `waiting` (session asked for input), `done`, `failed`, `cancelled`. Active means pending, running or waiting. Only one active run per automation.

Run start: prompt is the automation prompt, then (for an event run) "Triggered by:" with the source title and url, then an instruction to reply with exactly the sentinel when there is nothing to report. If `agent` is set the run goes to a cloud agent via `remote.start(agent, {prompt, cwd, automationId})`; the automation's previous cloud session is stopped first; the run records `cloudId`, `account`, becomes running, and polls every 30 s for `url`, done (text is the report) or ended (run fails with a message that the session ended before answering). Otherwise the working folder is: `current` the automation cwd; `existing` the given path; `worktree` a new git worktree under the worktrees dir named by the run id on branch `canopy-auto/<first 8 of run id>`, after `git worktree prune` and recording HEAD as `base`; worktree failure fails the run with a message. Then `sessions.create({cwd, model, prompt, title: name, mode, device})`; the run becomes running with a 1 hour budget; if the new chat is already in an error status the run fails at once.

Run transitions driven by chat events: assistant text is appended (blocks joined by a blank line); text equal to the sentinel marks the run quiet; an error event remembers its message; an `end` event with a non-zero code fails the run; status `waiting` moves the run to waiting, sets `needsInput`, pauses the run timeout (deducting elapsed budget) and starts the 12 hour approval timer that cancels with an approval timeout message; status `running` resumes (clears approval timer, restarts timeout with the remaining budget); status `idle` ends done; `error` ends failed; `stopped` ends cancelled ("stopped"). Run timeout fails with a timed out message.

Run end: stops the chat (or cloud session when the run failed, was cancelled, or was quiet), clears timers, sets status, `error`, `endedAt`; `posted` is true when there is report text that is not quiet; `summary` is the first 500 characters of the text. A quiet run's chat is deleted when the run is trimmed or its automation removed; its Claude session id is remembered in `gone` so it stays hidden. `hiddenSessions()` returns `{ids, claudeIds}` for quiet runs (a run with a session that neither posted nor needed input). `runSessions()` returns the set of all run session ids. Worktree runs clean up after ending: remove the worktree; if removal fails (uncommitted or untracked files) the run is marked `kept` and the branch stays; if removed and the branch has zero commits since `base`, delete the branch.

Tick (time triggers): for each enabled automation, find the latest due time at or before now since `lastDue` (stepping through all due times across time triggers), set `lastDue` to it. If the lateness exceeds the grace (`max(grace minutes, 60 s)`, so grace 0 still allows one tick of delay) record a cancelled run with reason missed; else if a run is active record a cancelled run with a previous-run-still-going reason; else fire a scheduled run with `due`. Catch up runs at most once per tick regardless of how many due times passed. The next timer waits until the earliest next due time, capped at 60 s.

Poll (event triggers), every 5 minutes and once at start: for each enabled automation and each non-time trigger, fetch items and filter. GitHub `pull_request_opened`: open PRs from the connector's `prs` op for the automation folder (key url or number; repo from the url; branch is the PR base ref; actor the author login). GitHub `issue_opened` and `draft_opened`: connector `repoItems` op with kind issue or draft, scoped to the trigger repo else the folder; actor the author. Linear `issue_created`: connector `issues` op with `mine:false`, keeping only issues created at or after the last successful poll time (none are new on the first poll after upgrade); actor matches author or author name. First poll for a trigger only records existing items as seen ("seeded") and fires nothing. After that each unseen item fires one event run (source title and url, event name) and is marked seen; if the automation is busy the remaining items wait for the next poll. A fetch error is stored in `lastError` (cleared on a clean pass) and polling continues; the poll time only advances on a clean pass. Results are dropped when the automation was removed, disabled or its generation changed during the fetch.

Start/stop: `start()` marks any active run with no live handler as failed (restart message, `endedAt` set; a cloud session is stopped), saves, arms the poll timer, polls once, runs a tick (this is the startup catch-up). `stop()` stops timers, drops live handlers, cancels pending runs with a server-stopping message, and resolves after in flight starts and worktree cleanups. After stop no new run starts. `runNow` while stopping gives 503.

Public API object: `list(), create(body, device), update(id, patch), remove(id), runNow(id), cancel(runId), runs(id), allRuns(limit), tick(), poll(), start(), stop(), hiddenSessions(), runSessions(), handle(req,res,url,{json,readBody,device})`. `runs` and `allRuns` return newest first with the skipped flag. `cancel` of a non active run is 409. A run already in progress on `runNow` is 409. Unknown automation or run is 404.

Routes handled in `handle` (return false when no match): `GET /api/automations` gives `{automations, max: 20, events: EVENTS, timeZone}` (server IANA zone); `POST /api/automations` gives 201 with the view; `PATCH /api/automations/<id>` 200 view; `DELETE /api/automations/<id>` 200 `{ok:true}`; `POST /api/automations/<id>/run` 202 with the run; `GET /api/automations/<id>/runs` `{runs}`; `GET /api/automation-runs?limit=N` `{runs}` default 50, max 200, invalid limit uses 50; `POST /api/automation-runs/<runId>/cancel` 200 with the run. Errors reply with `{error}` and the error's status, default 500.

Server wiring (`server/server.mjs`): created with `file` at `<dataDir>/../automations.json`, the shared sessions, connectors and remote agents; routes under `/api/automation*` call `handle` with the request's device; `server.automations` is exposed and `start()` runs after listen; `stop()` runs at shutdown before sessions shut down. `automations.list()` is read by canopies (`server/canopies.mjs`) and for the season prompt heads in state; `runSessions()` and `hiddenSessions()` feed the chat list filters; `allRuns(200)` and `list()` feed `runSessions` in `autoBoards.mjs`. Other server files that touch the module (`monocodeImport.mjs`, headless tests) were not read in detail.

## 15. Shared UI kit and CSS used

From `web/src/ui`: `Button` (variants ghost and primary, `icon` prop, passes native button props), `IconButton` (`icon`, `label`, `onClick`), `Menu` (`label`, `trigger`, `entries`, `value`, `onSelect`, `width`, `className`), `Segmented` (`label`, `value`, `options`, `onChange`, `className`). From `web/src/settings/ui`: `Row` (label, hint, children), `Switch` (`on`, `label`, `onChange`), `call`. Other imports: `MODELS` from `web/src/models`, `liveKey` from `web/src/api`, `useProjects`, `useCanopies`, lucide-react icons.

Classes: `glass` (panels, cards, popovers), `cg-glass-sm` (template cards, delete confirm), `st-input` (all text inputs and the textarea), `pv-card` and `pv-row` (cloud agent cards), `dg-field-pin` and `dg-field` (page backdrop), `cn-auto` (canopy automations scroller), `cn-dot`, `cn-block`, `cn-label` (project page heading), sidebar classes `aw-chat-btn`, `aw-auto-row`, `aw-auto-icon`, `aw-auto-lines`, `aw-auto-sub`, `aw-auto-chat`, `aw-chat-title`, `aw-chat-actions`, `aw-tree`, `nk-btn nk-btn-ghost` (link styled like a ghost button). Tokens used by var(): `--fs-page, --fs-body, --fs-meta, --fs-chip, --fs-title, --fs-row-title, --fs-quiet, --fs-floor`, `--r-card, --r-control, --radius-s`, `--raised`, `--border`, `--stale`, `--idle, --working, --waiting, --done`, `--icon-col`, `--control-h-lg`, text color utilities `text-text`, `text-text-2`, `text-text-3`, `text-accent-text`, `bg-hover`. Layout: 280 px list column, page content max width 5xl with 32 px side padding. All text must be at least 11.5 px and primary text no dimmer than #e0e0e0 (e2e checks both).

## 16. Tests and e2e that assert on these modules

`web/src/automations/model.test.mjs` (node test, imports from `./model.ts`): label sentences for every trigger kind and schedule kind; schedule label with 0, 1 and 2 triggers; validation of each field with the substrings in section 2, hourly ignoring bad time, github valid, jira refused, exactly three unsupported kinds; normalize of legacy time, github (event `pr` becomes `pull_request_opened`) and linear records, grace default 120, legacy keys removed; normalize keeping a new shape record (id, empty repo default, grace 30); toPayload and draftFromAutomation round trip (mode, trimmed existing workspace path, trimmed description, null model, `canopy` null, id preserved); draftFromTemplate fills cwd, label of first trigger (Every Monday at 10:00) and validates; runStatus mapping; runTriggerLabel for manual, scheduled, event with and without title; formatRunDuration cases (< 1m, 5m, 2h, 2h 15m, running uses now, missing end and reversed gives em dash); formatRunAt shape and em dash for null and bad input; nextRunPreview shape; new drafts start paused; runChatShown truth table; withServerEnabled both cases; ownerOf precedence including no canopies giving null.

`web/src/automations/templates.test.mjs`: covers templates.ts, unchanged.

`server/automations.test.mjs` (node test, TZ forced to America/New_York, uses a rig with injected clock, timers, sessions and git, and imports `createAutomations`, `nextDue`, `SENTINEL`, plus `createServer` and `createHeadless`): nextDue for each schedule kind and DST spring forward and fall back; validation errors; max 20; canopy owner round trip; store round trip and corrupt file; tick fires a due run and posts only on non sentinel replies; disabled automations skip and re-enabling does not catch up; catch up on start inside grace runs once, outside is recorded as missed and lastDue advances; timer capped at 60 s and cleared on stop; restart marks stale active runs failed; overlap skips and runNow gives 409; failed, error and clean end states; session create failure fails the run; 1 hour timeout excludes waiting time and 12 hour approval limit; worktree workspace create, failure and existing path; cancel a running run and one still creating its worktree; github trigger seeding, once only firing, dedupe persisting, errors not stopping polling; linear trigger and busy automation leaving the item; seen cap 500; run history cap 200 and remove deleting runs; hidden claude ids forced headless; route round trip (create, list, patch, run, runs, cancel, delete); device stored on record and used for connectors and sessions; poll discards results after trigger change or removal; shutdown cancels pending and blocks new starts; permission mode validation, default and pass through to sessions; worktree cleanup and branch deletion only without commits, kept when uncommitted edits; save surviving a transient rename failure; legacy record load and run backfill; legacy seen keys kept under the new trigger id; old shape POST and PATCH accepted keeping ids; mixed time plus github triggers deriving legacy fields; trigger validation (jira and the others, unknown events, counts, grace bounds); next due is the earliest across time triggers; per automation grace; run trigger kinds scheduled, manual, event; per trigger seen keys and filters; `GET /api/automation-runs` ordering, limit and `events` in the list; hourly through fall back; filters not matching items that lack the field; grace 0 skipping runs missed by more than one tick; linear sees issues not assigned to me; linear actor filter matches creator and display or user name; issue and draft triggers ignore a branch filter; linear old edited issues not new; quiet run chats deleted on trim or removal; hidden sessions do not load transcripts; report keeps every text block and a sentinel block marks the run quiet; a chat erroring at start fails the run; skipped due time because previous run still going is recorded.

`e2e/project-automations.spec.mjs` (Playwright, 1712x1000 and 2560x1440, dark): project switch shows "Chats 1" and "Automations 2" radios, lists only automations whose cwd lies inside the project, shows the trigger and Paused sub line text, passes the minimum font size and primary text color checks at both sizes, and clicking a row opens the editor with the name box holding that name. New automation from the tree opens the gallery with the New automation heading, "Start from scratch" opens a draft whose cwd shows the project folder name. Hover actions: Enable then shows the not-run-yet state; Pause shows paused; Run now sends no request until Confirm run is clicked, then exactly one POST to `.../run` and the row shows running. The last run chat shows a "Last run chat" button for a posted run (opens the chat) and a "Chat removed" text for a run whose session is gone.

Also consuming these modules in server tests: `server/server.test.mjs`, `server/canopies.test.mjs`, `server/headless.test.mjs`, `server/remoteAgents.test.mjs`, `server/monocodeImport*.test.mjs`. They were not read in detail; whoever rebuilds the server must run them.

## Gaps and uncertainties

- The CSS definitions of `st-input`, `pv-card`, `pv-row`, `cn-dot`, `nk-btn` and the exact `Menu`, `Button`, `Switch`, `Row` prop contracts were not opened; the signatures above are inferred from usage.
- `server/automations.test.mjs` was only read as a list of test titles plus its rig; the detailed assertions are summarized from titles and the server code.
- `web/src/settings/ui` `call` error message defaults and `web/src/models` `MODELS` shape (`id`, `label`) are inferred.
- The DESIGN.md kit section lists component names but not their props.
