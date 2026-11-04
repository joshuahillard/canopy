# Auto boards and chat projects

One detector decides which project a chat is about. The sidebar Projects list and the auto boards both use it.

## Which project a chat belongs to

`server/topic.mjs` checks these in order and keeps the first answer, with a short reason shown in the app:

1. Josh moved the chat to a project by hand ("moved by you"). Stored in `project-overrides.json` in the data folder.
2. Test or trivial chat: scratch, probe and temp folders, a folder named after a permission mode, ping or greeting chats, chats with no prompt. These stay off boards.
3. Most edited repo, from the files the chat's tools touched ("edits in canopy repo").
4. When that is the vault or no repo: a known project named in the title or first prompt ("title mentions Canopy"). Known projects are the sidebar projects, repo folders, `10 Hub/` notes and `_System/Memory/project_*.md`.
5. The repo the chat ran in. A vault subfolder counts as the vault.
6. A cached Haiku answer for chats the rules cannot place ("model: AION Companion"). It runs in the background in batches, never on the 10 s sync, and is cached in `topic-cache.json`.

## Board breakdown

One board per project. Cards are features: chats on the same branch, with the same model-given feature name, or with closely matching titles share one card that links each chat. Columns default to To do, Doing, Waiting on you and Done. A card's column follows its most urgent chat, and it is Done when all its chats have ended.

## Migration

The first run of this version moves auto boards it no longer makes (permission-mode, scratch and vault-subfolder boards) into `Canopy/Boards/Auto/Archive/`. Nothing is deleted. Archived boards are listed in Settings > Board.
