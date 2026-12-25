# Mac check: Gemini chats through the Antigravity CLI (v0.5.1)

Built and run live on Windows with agy 1.6.4. The macOS paths have unit tests only (server/platform.test.mjs, server/engines.test.mjs).

On the Mac, with Canopy updated to 0.5.1 and `agy` at `~/.local/bin/agy`:

1. Settings > Providers: the Antigravity row shows its Gemini models and the sign-in state.
2. Start a Gemini chat in a scratch folder on Accept edits. Ask it to create a file, then send a second message that depends on the first.
3. In a chat on Ask me, ask it to create a file and run `node -v`. Neither happens, and the chat says the permission mode blocked it.
4. Record the results in this file.
