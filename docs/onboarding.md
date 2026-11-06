# Onboarding

First-run onboarding gets a new user to a working Canopy: they know what the screens show, Canopy knows where their files live, and that folder has the starter structure Canopy reads.

## When it runs

- On first launch, while `setupDone` is false in canopy.json (replaces the old three-step setup screen). `?setup=1` forces it. Browsers driven by webdriver skip it, as before, so e2e scratch servers are not blocked.
- Settings > Onboarding > "Run onboarding again" opens it with `?setup=1`.
- "Skip setup" on any step sets `setupDone: true` and closes it. Finishing the last step does the same.

## Steps

1. **Welcome.** Five short cards, each one sentence: Chats (your conversations with agents), the agent tree and vine (each worker an agent starts, live), Working (what is running right now), Board (your Kanban boards from the vault), Inbox (things that need you). "Skip the tour" jumps to step 2.
2. **You and this machine.** The existing setup form (name, machine label, agent CLIs and sign-in, other machines). Its old vault picker moves to step 3.
3. **Where do you keep your files?** One radio list:
   - Obsidian, one row per vault found in obsidian.json. No vault is picked for you.
   - iCloud Drive, Google Drive, Dropbox, OneDrive: shown as "Found" with the path when the folder exists, otherwise "Not found on this computer" and disabled.
   - A local folder: Documents, which gets a `Canopy` folder (created if missing).
   - "Choose a folder..." opens the system folder window (`POST /api/fs/pick`).
   - Preselected: the linked folder when it is not an Obsidian vault, else the first found storage app, else the local folder. An Obsidian vault is never preselected.
4. **Setting up your folder.** A real agent session builds the scaffold. The vine grows a leaf per finished step, leaves drift while it runs, and Carl the duck waddles beside it. Each tool call the agent makes shows as a line under the animation (for example "Created Canopy/Boards/Getting Started.md"). When it ends, Canopy links the folder as the vault and sets the starter board.
5. **Done.** What was made, with "Open Canopy".

## Where things go

| Choice | Linked vault folder | Boards folder | Chat notes folder |
|---|---|---|---|
| Obsidian vault or a chosen folder | that folder | `Canopy/Boards` | `Canopy/Chats` |
| Storage app or local | `<root>/Canopy` | `Boards` | `Chats` |

A storage app root is never linked whole, so Canopy does not index someone's entire Drive.

## Scaffold contents

Only what Canopy reads today (server/vault.mjs, board.mjs, autoBoards.mjs):

- `<boards>/Getting Started.md`: an Obsidian Kanban board (`kanban-plugin: basic`) with lists To do, Doing, Done and three cards: "Start a chat from New chat", "Watch the agent tree while it works", "Open the Inbox".
- `<chats>/`: empty folder where chat notes are saved.
- `<base>/README.md` (base is `Canopy/` in a vault, the folder root otherwise): one line per folder saying what it is for.
- Not created: `Boards/Auto` (Canopy writes auto boards itself) and projects (they come from chat folders).

Existing files are never overwritten. Every note has `title:` and `aliases:`.

## Server

- `GET /api/setup/detect` gains `storage: [{ id, label, path, found }]` and `preselect` (setup.mjs `detectStorage`, paths from platform.mjs, works on Windows and macOS).
- `POST /api/setup/scaffold { choice: { id, path } }`: local callers only. Resolves the target (table above), creates the folder, then starts a Claude session in it (`mode: acceptEdits`, title "Set up Canopy") with a prompt that lists the exact files. Returns `{ sessionId, vault: { path, boardsFolder, notesFolder, defaultBoard } }`. With no Claude CLI installed, or with `fallback: true`, it writes the same files itself and returns `{ sessionId: null, wrote: [...] }`.
- The web links the vault with the existing `PUT /api/vault` once the session ends (or right away on the fallback).

## Failure

- Session error or end without a result: the screen offers "Create it without the agent" (fallback) and "Try again".
- Reduced motion: the vine and duck stay still; the step list still updates.
