# Settings modules: behavior spec

Scope: everything in web/src/settings/mc/ plus the places that use it. The rebuilder writes new code from this file only. Visible wording is described by purpose; write fresh wording in Canopy's voice, except the test-pinned strings listed in section 12.

## 1. Where the modules sit

Settings (web/src/Settings.tsx) is a modal with a left rail and a body panel showing one section at a time. Settings.tsx owns the label and icon table for all 13 sections, the alias map for old section names (models and connections map to providers, github maps to inbox), and the AppSettings type. It renders InboxSettings, ArchivePage and ProvidersSection (settings/Providers.tsx, a one-line wrapper around ProvidersPage). statusbar/UsageMeter.tsx owns the Limits type, the useLimits hook and untilReset, and imports meterWindows from accountUsage. The mc files import those back. Both directions exist today and must keep working. Moving or renaming files is allowed only if every importer in section 11 is updated.

## 2. settingsSections.ts

Job: single source of truth for the rail's grouping and order.

Exports that must stay:
- type SettingsSectionId: union of 13 ids: appearance, notifications, shortcuts, data, health, onboarding, providers, mcp, plugins, inbox, archive, vault, board.
- SETTINGS_GROUPS: array of { id: string, label: string, sections: SettingsSectionId[] }. Three groups in this order. Group app (label App) holds appearance, notifications, shortcuts, data, health, onboarding. Group agents (label Agents) holds providers, mcp, plugins. Group workspace (label Workspace) holds inbox, archive, vault, board.
- SETTINGS_ORDER: SettingsSectionId[], the groups flattened in order. Keyboard navigation and wrap-around use it.

connectorRoute.test.mjs reads this file as text and checks with regexes that the three labels App, Agents, Workspace appear in that order written as label: 'App' etc., and that the workspace list appears as 'inbox', 'archive', 'vault', 'board' on one line. Keep that source form or update the test. No state, no data reads.

## 3. SettingsRail.tsx

Job: the vertical tab list in the Settings rail.

Export: SettingsRail({ section, entries, onSelect }).
- section: current SettingsSectionId.
- entries: Record of every SettingsSectionId to { label: string, icon: LucideIcon }, supplied by Settings.tsx.
- onSelect(id): called on click and on keyboard moves.

Rendering: a container with role tablist, aria-orientation vertical, and an aria-label naming it the settings sections. Inside, one block per group from SETTINGS_GROUPS (role presentation) with a small group heading (role presentation) and one button per section. Each button has role tab, id st-tab-<sectionId>, aria-selected true only for the current section, aria-controls st-panel (the id Settings.tsx gives the body panel), and a 16 px icon followed by the label. Roving tabindex: 0 on the selected tab, -1 on the others.

Keyboard, handled on the container: ArrowDown and ArrowRight go to the next section in SETTINGS_ORDER, ArrowUp and ArrowLeft to the previous, both wrapping at the ends and crossing group boundaries. Home goes to the first, End to the last. Every handled key prevents default, calls onSelect with the new id, and moves DOM focus to that tab's button. Other keys do nothing.

Settings.tsx depends on the st-tab-<id> id scheme: it focuses the selected tab on open and uses it in aria-labelledby on the panel.

CSS: st-group, st-group-label, st-tab (selected and hover styling keys off aria-selected). Container is a flex column with a gap of 3 spacing units.

## 4. providerModels.ts

Job: the static catalog of agent CLIs the Providers page lists, plus pure helpers for per-scope picker preferences.

Exports that must stay (tests import them):
- interface CliModel { id, name }.
- interface CliInfo { id, name, logo?: LogoKind (from web/src/logos), models: CliModel[] (fallbacks used when no live catalog exists), install?: string }.
- CLIS: CliInfo[] in this order: claude, codex, cursor, grok, opencode, pi, omp, fx, hermes, antigravity, devin. Ids are unique. Names: Claude Code, Codex, Cursor, Grok Build, OpenCode, Pi, omp, fx, Hermes Agent, Antigravity, Devin. The first four and antigravity have a logo kind equal to their id; the rest have none.
- Fallback models, id then name: claude: claude-opus-5-5, Opus 5.5. codex: gpt-6.1-sol, GPT-6.1 Sol. cursor: composer-2.5, Composer 2.5. grok: grok-4.6, Grok 4.6. opencode (six): glm-5 GLM 5, gpt-5.4 GPT-5.4, grok-4.5 Grok 4.5, kimi-k2.5 Kimi K2.5, minimax-m2.5 MiniMax M2.5, qwen-3.5 Qwen 3.5. pi: default, Default. omp: default, Default. fx: zai/glm-5.2-fast, GLM 5.2 Fast. hermes: default, with a name meaning the configured model. antigravity: gemini-4-neon-high, Gemini Neon (High). devin: adaptive, Adaptive.
- Install strings (vendor facts, keep verbatim): grok is curl -fsSL https://x.ai/cli/install.sh | bash. pi is npm i -g @earendil-works/pi-coding-agent. omp is curl -fsSL https://omp.sh/install | sh. fx is curl -fsSL https://fx.sh/setup.sh | bash. hermes is a sentence telling the user to install from hermes-agent.nousresearch.com then run hermes model. devin is irm https://static.devin.ai/cli/setup.ps1 | iex on Windows and curl -fsSL https://cli.devin.ai/install.sh | bash elsewhere. claude, codex, cursor, opencode and antigravity have no install field.
- Windows rule: Windows is detected once at module load from navigator.userAgent matching Windows (treated as not Windows when navigator is undefined). On Windows every curl-piped-to-shell install is omitted (undefined) because PowerShell cannot run it. Pi's npm line, hermes' sentence and devin's irm line stay. providerModels.test.mjs re-imports the module under a query string with a faked navigator, so detection must run at module evaluation, not lazily.
- unavailableHint(cli): one sentence that the CLI was not found, with the install command in backticks inside parentheses only when cli.install exists, then a sentence telling the user to install it or restart Canopy if it is already installed. It never mentions a login. Exact output is pinned by tests (section 12).
- type Providers = non-optional AppSettings['providers']. type ScopePrefs = { hidden?: string[], model?: Record<string,string> }.
- scopePrefs(providers | undefined, folder | null): ScopePrefs. For a folder, providers.projects[folder] or {}. For null, the providers object itself, or {} when undefined.
- withScopePrefs(providers | undefined, folder | null, patch): new Providers, never mutating input. Null folder shallow-merges the patch at top level. A folder merges the patch into projects[folder], keeping other projects and that project's other fields, and leaving global fields untouched.
- inPicker(providers | undefined, folder | null, id): boolean. False when id is in the global hidden list, or when a folder is given and id is in that project's hidden list. Otherwise true. Global hidden wins over any project.

AppSettings.providers shape (defined in Settings.tsx): showRemaining?: boolean, maskEmails?: boolean, hidden?: string[], model?: Record<cliId, modelId>, projects?: Record<folderPath, ScopePrefs>.

## 5. providerAvailability.ts

Export: isInstalled(id, connectors: Connector[] | null, engines: FoundEngine[]): boolean | null. Types come from connectors/api and ModelPicker.
True when the connector with that id reports status.installed, or any engine with that id has at least one entry in its versions map (found on some PC). Else, if connectors has loaded (non-null), false. If connectors is null and no engine matched, null (still loading). Only the binary is checked, never the login.

## 6. accountUsage.ts

Exports that must stay: limitsStatus, planLabel, shownPercent, percentText, meterWindows. Data: the Limits type from statusbar/UsageMeter, served by GET /api/limits (per account through useLimits). A window is { usedPercent: number, resetsAt: string | number }.
- limitsStatus(limits): string. When limits.auth is set and status is not signed-out, a line saying signed in with that auth method. Otherwise one fixed label per status: ok means ready, expired means sign-in expired, signed-out means signed out, rate-limited means usage check rate limited, unavailable means usage unavailable, failed means usage check failed.
- planLabel(plan): null for empty or nullish, else the plan with its first letter upper-cased (max becomes Max).
- shownPercent(window, showRemaining): rounds usedPercent, clamps to 0..100, returns 100 minus that when showRemaining, else the used value.
- percentText(window, showRemaining): the shown percent, a percent sign, then the word left (showRemaining) or used.
- meterWindows(limits | null): array of { name, w }: the 5 hour window named 5h first, then the weekly window named Weekly, each only when non-null. Null limits gives [].

## 7. ProviderAccountSubtitle.tsx

Exports: PrivateEmail({ email, mask }) and ProviderAccountSubtitle({ ok, status, email?, mask }).
- PrivateEmail is a button with state shown (starts false). With mask on and not shown, its text is maskEmail(email) (connectors/accounts) and it has an aria-label saying it reveals the account email. A click toggles shown, so a second click hides again. With mask off or shown, its text is the raw email and it has no aria-label. e2e expects the masked button to carry class pv-blur (see section 12).
- ProviderAccountSubtitle is one paragraph, class pv-sub, flex row, truncating. It holds a dot span (class pv-dot, plus is-ok when ok; aria-hidden), the status text (run through maskEmail when mask is on, so emails inside the status are masked), and, when email is given, a dimmer truncating span with a PrivateEmail.
- providersMask.test.mjs renders it to static markup and checks the raw email is absent when masked (and the reveal label is present) and present in both the status and the button text when not masked.

## 8. ProviderAccountUsage.tsx

Export: ProviderAccountUsage({ limits?: Limits | null, showRemaining }).
- Uses meterWindows(limits). With no windows it renders one quiet line (class pv-sub, no top margin): when limits.auth equals 'API key' it says the account uses an API key with no plan limits, otherwise that usage is unavailable.
- Otherwise a wrapping flex row with one meter per window, keyed by window name.
- Meter: 12.5rem wide, no wrap, role meter, aria-label of the window name followed by the word limit (Weekly limit), aria-valuemin 0, aria-valuemax 100, aria-valuenow equal to shownPercent, aria-valuetext equal to percentText plus, when a reset time exists, a phrase saying when it resets. Top line: window name, then a separator and time until reset (untilReset(resetsAt, Date.now()) from UsageMeter) when non-empty, on the left; percentText on the right. Beneath it a bar (class pv-bar) whose inner span width is the shown percent. e2e checks the meter height stays under 30 px.

## 9. ProvidersPage.tsx

Export: ProvidersPage({ settings, onChange }); onChange takes Partial<AppSettings>. Only settings/Providers.tsx imports it (its ProvidersSection also accepts an unused expandGithub prop for old links; Settings.tsx does not pass it, so it may be dropped).

Page order, top to bottom (e2e asserts the h4 order Accounts, Usage and privacy, Agent CLIs, New chats, Your machines): a short intro line (pv-sub, no top margin) saying the page covers provider accounts, drivable agent CLIs and the model new sessions start with; AccountsGroup; UsageGroup; CliGroup; NewChatsGroup; MachinesSection (from settings/Connections, not part of this rebuild). mask = settings.providers.maskEmails (default false). showRemaining = settings.providers.showRemaining (default true). No h4 may be titled Providers, Claude usage, Tools, Privacy or Connectors, and no github-section test id may exist.

Shared pieces:
- Group: a section with aria-labelledby pointing at an h4 with id pp-<groupId>. Title row: h4, optional pv-sub description, optional action node on the right. Body: a block with classes cg-glass, hidden overflow, radius-m (e2e requires the parent of the accounts-claude card to have class cg-glass).
- ROW: the standard row recipe, pv-row with token padding and min height control-h-lg. ACCT_INDENT: left padding of row padding plus tile width plus gap, so account rows align under the provider name.
- Alert: a pv-sub paragraph, role alert, stale color; text masked via maskEmail when mask is on.
- Error text helper: the Error message, or a generic failure sentence for non-Errors.
- Permission entries: PERMISSION_MODES (web/src/models) mapped to Menu entries, with each mode's blurb as secondary text.

### AccountsGroup
Title Accounts. Description: each agent CLI's sign-in with plan and usage where the provider reports it, and that providers with account profiles can add isolated sign-ins. Action: IconButton (RotateCw icon, label for refreshing accounts and usage), disabled while spinning. Click sets spin, bumps a rev counter, calls reload(true) from useConnectors, and clears spin when that settles. Data: useConnectors() list (GET /api/connectors) filtered to connectors whose id is in CLIS. Empty or loading: when the filtered list is empty, one pv-sub row with loading text while list is null, else a line saying no agent CLI connectors were found. One AccountCard per connector.

### AccountCard
Root: class pv-prov, data-testid accounts-<connectorId>. Header row (ROW plus pv-wrap): a pv-tile holding ConnectorIcon(id, icon), the connector name (semibold), and a pv-sub line with no top margin: when installed, a count of visible accounts with singular and plural (1 account, 2 accounts), otherwise a line saying the CLI was not found. When c.multiAccount, a controls area shows either, while an add is in progress and its sign-in phase is waiting, a SignInPanel (phase waiting, prompt from the add flow, no-op click), or an Add account Button (Plus icon) disabled when the CLI is not installed or an add is in progress, calling add(). Add state comes from useAddAccount(c, onChange, setErr) in ConnectorsPanel, returning addId, addSi, add. A card-level error shows as an Alert in its own row under the header. Account rows appear only when installed: visibleAccounts(c.accounts) (connectors/accounts) minus the account whose id equals addId (the pending slot never gets a row). claude and codex rows are UsageRow; others are AccountRow with no limits.

### UsageRow
Calls useLimits(account.id) (returns { limits, load }). Whenever the rev counter from the refresh button is nonzero and changes, it calls load(true) to force a refresh. Renders AccountRow with limits (null while loading, which hides the usage area).

### AccountRow
Props: connector c, account a, mask, showRemaining, optional limits, onChange (async reload). Root: data-testid account-<accountId>, row recipe plus indent, classes pv-wrap and cn-acct. State: name (null, or the draft while renaming), busy, err. useSignIn(c.id, onChange, accountId) gets the account id only for non-default accounts. act(fn) sets busy, clears err, awaits fn then onChange, stores a caught error in err, clears busy.
Left block:
- Name line: the label is the account name, except a default account literally named Default shows a label meaning default account. Masked when mask is on. While renaming, the label is replaced by a text input (classes st-input cn-acct-input, max 60 chars, autofocus, aria-label naming the connector's account name field). Enter or blur commits: trim, and if non-empty and different from the current name call renameAccount(c.id, a.id, value) through act. Escape cancels without saving.
- A small tag (pv-tag) with planLabel(limits.plan) when limits has a plan.
- ProviderAccountSubtitle: ok is limits.status equals ok when limits exist, else account signedIn and not pending. status is limitsStatus(limits) when limits exist, else statusText(a.status) from connectors/api. email is limits.account.
- An Alert with err or a.status.error when either is set.
- Usage area, shown when limits is not null (so rows without a limits prop, where it is undefined, still show the unavailable line): ProviderAccountUsage.
Right controls (pv-controls): SignControls (ConnectorsPanel; takes c, a, the sign-in controller, busy, and onSignOut which calls signOutConnector(c.id, a.id) through act); a quiet Default badge (pv-badge pv-badge-quiet) when a.default; a Pencil IconButton labelled for renaming that account (label uses the displayed label), disabled while busy, which starts editing with the current name; a Trash2 IconButton labelled for removing that account, shown only for non-default accounts, disabled while busy, calling removeAccount(c.id, a.id).

### UsageGroup
Title Usage and privacy, no description. Two rows, each with a semibold label, a pv-sub hint and a Switch (settings/ui) whose accessible label equals the row label: (1) fill meters with what is left instead of what is used, bound to providers.showRemaining, default true; (2) mask account emails and sign-in details until clicked, bound to providers.maskEmails, default false. Changing writes settings.providers merged with the new value through onChange({ providers }).

### CliGroup and CliRow
Title Agent CLIs. Description varies by scope. Global: a CLI counts as installed when found on PATH; uninstalled ones stay listed but are left out of the model picker, as are installed ones with the picker switch off; the model beside a provider is what its new chats start with while the button picks the provider itself; CLI paths are global to every project. Project: defaults apply to the named project only; a provider with the picker switch off is also kept out of new chats in that project; CLI paths remain global.
Action: a Menu (aria label for provider defaults scope, width 280). Entries: Global first, then, only when some project has a folder, a Projects heading entry, then each non-archived project with a folder (de-duplicated by folder, label is project name, secondary text is the folder path). Trigger text is the selected project's name or Global. Scope is a string state, empty meaning Global. Data: useEngines() (engine probe), useConnectors(), useProjects().
One CliRow per CLIS entry, in CLIS order:
- Models: if engines has an entry with that id and a non-empty versions map, its live models (id and label); else the static fallbacks (name used as label).
- installed = isInstalled(cli.id, list, engines). runnable = that engine entry's runnable flag, default false. isDefault = engineOf(settings.sessions.model) equals the CLI id (engineOf from web/src/models).
- Selected model: in project scope, the project's saved model for this CLI if any; else the global model (settings.sessions.model when isDefault, else providers.model[cliId]); else the first listed model; else empty.
- Picking a model: for the default CLI in global scope it writes settings.sessions.model; otherwise it writes prefs.model[cliId] in the current scope via withScopePrefs.
- Root: data-testid provider-<cliId>. Left: pv-tile with BrandLogo (size 15) when cli.logo, else a Terminal icon; name (semibold); a Default badge (pv-badge) only for the default CLI in global scope; a pv-sub line that is loading text while installed is null, a model count with singular and plural when installed, else unavailableHint(cli); an Alert for the sign-in error or connector.status.error.
- Right controls: (a) a Menu when models exist (aria label is the CLI name plus a phrase meaning model for new chats, width 240, trigger shows the selected model's label); (b) in global scope only, a Button reading Default when the CLI is default and a use-by-default label otherwise, disabled when already default, not installed, not runnable, or no model, with a title explaining why (not installed, or sign in to use it), clicking writes sessions.model = selected model; (c) when installed and a connector exists, CliSignIn: the default (or first) account's SignControls, rendered nothing if no account or not installed, with sign-out errors going to the row's error; (d) when installed, a picker Switch with accessible label of the form Show <name> in model picker, plus a caption beside it that changes to a hidden-globally caption when in project scope and the CLI is hidden globally, in which case the switch is busy and locked. Toggling writes prefs.hidden in the current scope (adds or removes the id).
- Uninstalled CLIs show no switch and a disabled use-by-default button. A row must not overflow horizontally (e2e checks scrollWidth).

### NewChatsGroup
Title New chats, description that every new chat starts with these. Two stacked rows (class pv-row-stack): (1) default permission mode, a label plus a Menu of the permission entries bound to settings.sessions.permissionMode, trigger showing the selected mode's label; (2) default working folder, a label plus a text input (st-input, placeholder meaning ask each time, bound to settings.sessions.cwd) and a FolderPickButton (web/src/FolderBrowser; start is the current cwd; chooses write cwd). Both write settings.sessions merged.

## 10. InboxSettings.tsx and ArchivePage.tsx

### InboxSettings
Export: InboxSettings(), no props. Reads useConnectors() { list, error }. reload = loadConnectors(true). If error is set, an alert paragraph in the stale color comes first. Then two groups, each a section with aria-label of its title, a heading with BrandLogo (size 16, kind github or linear) and the title, a pv-sub description, and a pv-card body.
- GitHub group, description: pull requests, reviews and issues read through the GitHub CLI. If the github connector exists, CliConnector from ConnectorsPanel with onChange = reload; else one pv-sub row with loading text while list is null, otherwise that GitHub is not available on this server.
- Linear group, description: issues assigned to you from the teams you pick. The linear connector renders with the ConnectorsPanel Row component (onChange = reload), or the same loading or unavailable row. When linear.status.signedIn, LinearFilters renders under it.
- LinearFilters: reads useInboxSeen() (connectors/inboxSeen; server-side seen state with hiddenLinearTeams and hiddenLinearProjects arrays). On mount it loads teams with linearTeams() and projects from fetchInboxItems('linear', { state: 'all' }): unique projects keyed by trimmed projectId with projectName, sorted by name. Failures are swallowed, and a cancel flag stops state updates after unmount. Teams block, shown only when teams exist: a hint row saying unchecked teams stay out of the inbox, then one PickRow per team (label team name, dim hint team key, checked when not hidden). Projects block, only when projects exist: same pattern with its own hint. Toggling flips the id in the matching hidden set and calls setHiddenLinear({ teams }) or setHiddenLinear({ projects }) with the full new array.
- PickRow: full-width button with role checkbox and aria-checked, truncated label with optional dim hint, and a 16 px box showing a Check icon (size 14) when checked.
- inboxUi.test.mjs requires this source to use CliConnector.

### ArchivePage
Export: ArchivePage({ state, settings, onChange }); state is the app State passed to useChatRows. Data: useProjects() (id, name, folder, archived), useChatRows(state) returning { rows, refresh } (web/src/archive), useChatMarks() (qol/chatMarks, map keyed by row key with starred), Date.now() for ages.
Layout: a Hint (settings/ui) saying the page covers archived projects and conversations, then three cards. A card is a section with aria-label of its title, an h4 title and a pv-card body. Empty rows use pv-row, meta size, text-2.
1. Archived projects: projects with archived true. Empty: a line saying no archived projects. Each row: project name (truncated), the folder path beneath when set, and an Unarchive ghost button calling patchProject(id, { archived: false }).
2. Archived chats: first row is a toggle row: label plus a hint saying archived conversations stay listed in the sidebar next to active ones, and a Switch bound to settings.showArchivedInSidebar (writes onChange({ showArchivedInSidebar })). Then rows for chats where row.archived is true, or an empty line saying no archived chats. Each row: ModelLogo for row.model, truncated title, and below the title an alert (role alert) with the delete failure message when one exists for that row. Right side: age from ago(row.last, now), then either (default) an Unarchive ghost button calling setRowArchived(row, false, refresh) and a danger Delete ghost button that arms confirmation for that row; or (armed, one row at a time) a role alert warning that deletion is permanent and cannot be undone, a Cancel ghost (autofocus) that disarms, and a danger Delete forever ghost that disarms, clears that row's error, calls deleteRow(row), and stores a rejection message in a per-row error map. Delete is only reachable through this confirmation.
3. Starred chats: rows where marks[row.key].starred is true. Empty line says no starred chats and how to star one (from the chat's menu). Each row: ModelLogo, truncated title, and an Unstar ghost calling setMark(key, { starred: false }).
Danger color is var(--stale). ModelLogo and ago come from web/src/sidebarRows. inboxUi.test.mjs requires the source to contain the archive-sidebar switch text, the no-archived-projects text and the Starred chats title, and requires Sidebar.tsx to import from './archive'.

## 11. Importers that must stay compatible

- Settings.tsx imports ArchivePage, InboxSettings, SettingsRail and type SettingsSectionId; passes its SECTIONS table as entries; uses id st-panel on the body and st-tab-<id> in aria-labelledby.
- settings/Providers.tsx imports ProvidersPage.
- statusbar/UsageMeter.tsx imports meterWindows from settings/mc/accountUsage.
- connectorRoute.test.mjs and inboxUi.test.mjs read the source text of settingsSections.ts, ArchivePage.tsx and InboxSettings.tsx by the path settings/mc/. If files move or rename, update those paths.
- Tests inside the folder import ./providerModels.ts, ./accountUsage.ts, ./providerAvailability.ts and ./ProviderAccountSubtitle.tsx by relative path.

## 12. Tests and e2e that assert on this surface

Unit (node:test):
- providerModels.test.mjs: with a faked Windows user agent no install string pipes to sh or bash and devin's ends with iex; with a Mac user agent grok keeps its curl line; antigravity has logo antigravity and the single fallback gemini-4-neon-high, Gemini Neon (High).
- providers.test.mjs: catalog ids unique and include claude, codex, cursor, grok, opencode, pi, antigravity, devin; unavailableHint for pi matches the exact sentence with the npm command in backticks, and for opencode the exact no-install sentence; withScopePrefs, scopePrefs and inPicker semantics from section 4 (Global untouched by project edits, merging keeps prior fields, global hidden overrides project); 22.4 used gives 78 left and 22 used, 140 used clamps to 0 left; percentText gives left/used text; meterWindows order and null handling; isInstalled five cases from section 5; limitsStatus for ChatGPT auth, ok and expired.
- providersMask.test.mjs: section 7.
- connectorRoute.test.mjs: section 2 regexes; Settings.tsx source contains the github-to-inbox alias and a health entry. Its other tests do not touch these modules.
- inboxUi.test.mjs: section 10 source-text checks.

E2E, e2e/providers.spec.mjs (stubbed /api/connectors, real server with stubbed engines and limits):
- Order and glass: tab Providers selected for section=models (alias) and section=providers; exactly one Providers heading; h4 vertical order as in section 9; machines test id visible; legacy headings and github-section absent; parent of accounts-claude has cg-glass.
- Accounts: accounts-claude shows 2 accounts, accounts-codex 1 account, accounts-cursor count 0; Add account enabled for claude; account-claude shows the default-account label, Max, the account email, a Default badge (.pv-badge), a rename button named for the default account, no Remove button; the Weekly limit meter has aria-valuenow 57 and 57% left and is under 30 px tall; account-claude-ab12 shows Work and a Remove Work button and no meter; the Show remaining usage switch flips aria-valuenow to 43 and text to 43% used and saves providers.showRemaining false under localStorage key canopy.settings; the Mask account emails switch makes the reveal-email button carry class pv-blur.
- Agent CLIs: provider-<id> for claude, codex, cursor, grok, opencode, pi, devin once each; claude shows 2 models available, a Default badge, a disabled exact-name Default button; cursor shows the not-found hint; pi shows the npm install command; opencode has no switch and a disabled use-by-default button; choosing a codex model then use-by-default moves the badge to codex and saves sessions.model gpt-6-luna; toggling the Show Claude Code in model picker switch saves providers.hidden equal to ['claude'] and sets aria-checked false; row does not overflow.
- Scope menu: the button named for provider defaults scope shows Global; open, Global is the checked menuitemradio.
- Old github links redirect to view=inbox&tab=github and Providers shows no GitHub elements.

E2E, e2e/connections.spec.mjs:
- Machines (settings/Connections, not rebuilt): add, Connected state, remove with confirm.
- Connector rows: provider-claude shows 2 models available and no signed-in wording; provider-grok shows the not-found text and no Sign in button; provider-claude Sign in posts to /api/connectors/claude/signin; no rail-github, rail-jira, rail-claude test ids.
- Inbox and Archive: tab Inbox selected for the inbox section; connector-github shows Signed in; connector-linear visible; clicking tab Archive shows the Archived projects heading, the no-archived-projects line, the sidebar switch and the Starred chats heading.
- Legacy linear and github links open the Inbox tabs.
- Add account: with one account, Add account calls add then signin for the new id, shows waiting-for-browser text on the accounts card with still one account row and the Add button gone, then shows both rows and 2 accounts; a failed add shows an alert on the card with the server error and calls add, signin, remove in order leaving one row; a stale unsigned extra account shows no row and counts 1 account, a signed-in extra shows and counts 2.

Gaps and conflicts to settle in the rebuild:
- Test-pinned wording. These strings are asserted literally by tests: the unavailable-CLI sentence; the signed-in-with-ChatGPT, Ready and Sign-in expired status lines; N% left and N% used; N models available; N accounts; the default-account label; the headings Archived projects and Starred chats; the sidebar archive switch name; the no-archived-projects line; the switch names for show remaining usage and mask account emails; the Add account and Default button names. Either keep the exact strings found in the test files or edit the tests alongside the rewrite.
- e2e expects the masked email button to carry class pv-blur, but current PrivateEmail puts no class on it (settings.css defines pv-blur as a 5 px blur filter). Add the class when masked and hidden, or the test fails. Not verified by running.
- e2e expects accounts-cursor to have count 0 for an uninstalled CLI, but current AccountCard renders its header for every connector in CLIS regardless of install state. Either skip uninstalled cards or fix the test. Not verified by running.
- e2e clicks a menu item named GPT-6 Luna while the stubbed label is GPT-6-Luna; the match may depend on accessible-name normalization. Not verified.

## 13. Kit components and CSS used

Kit (web/src/ui): Button, IconButton, Menu, MenuEntry type. From web/src/settings/ui: Switch, Hint. Shared widgets from elsewhere: SignInPanel and useSignIn (connectors/useSignIn); SignControls, CliConnector, Row, useAddAccount (connectors/ConnectorsPanel); ConnectorIcon; BrandLogo and LogoKind (logos); FolderPickButton (FolderBrowser); ModelLogo and ago (sidebarRows); MachinesSection (settings/Connections).
Icons (lucide-react): Pencil, Plus, RotateCw, Terminal, Trash2, Check, plus the rail icons supplied by Settings.tsx.
CSS classes from settings/settings.css: st-group, st-group-label, st-tab, st-input, pv-card, pv-row, pv-row-stack, pv-prov, pv-wrap, pv-controls, pv-sub, pv-badge, pv-badge-quiet, pv-tag, pv-tile, pv-ghost, pv-meter, pv-bar, pv-dot (with is-ok), pv-blur, cn-acct, cn-acct-input. Also cg-glass (glass surface, listed in ui/tokens.css) and the hover:bg-hover utility. Sizing uses tokens only: --space-r-*, --fs-title, --fs-body, --fs-meta, --control-h-lg, --radius-m, --stale, --text, --text-2, --text-3. settings.css also defines pv-account, pv-expand and pv-select, which no file in scope uses. After the rebuild run npm --prefix web run check:tokens and follow DESIGN.md (Settings rows: st-row, st-input, st-tab).
