import os from "node:os";
import path from "node:path";

export const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
export const claudeJsonPath = () => process.env.CLAUDE_CONFIG_DIR ? path.join(process.env.CLAUDE_CONFIG_DIR, ".claude.json") : path.join(os.homedir(), ".claude.json");
export const claudeProjects = () => process.env.CLAUDE_PROJECTS ?? path.join(claudeHome(), "projects");
export const codexSessions = () => process.env.CODEX_SESSIONS ?? path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "sessions");
