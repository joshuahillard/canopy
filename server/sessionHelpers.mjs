import { platform } from "./platform.mjs";
import { EFFORTS } from "./claudeAdapter.mjs";
import { fail } from "./http.mjs";

export const LIVE = new Set(["starting", "running", "waiting", "idle"]);

// [file, args, options] for spawn; a Windows .cmd command goes through cmd.exe.
export const launch = (command, args, options) => {
  const [file, argv, extra] = platform.runCommand(command[0], [...command.slice(1), ...args]);
  return [file, argv, { ...options, ...extra }];
};

export function checkTuning({ effort, fast }) {
  if (effort != null && effort !== "" && !EFFORTS.includes(effort)) throw fail(400, "invalid effort");
  if (fast != null && typeof fast !== "boolean") throw fail(400, "invalid fast");
}

export function defaultTitle(prompt) {
  const stripped = prompt.replace(/^(\s*<[^>]*>)+/, "");
  const line = stripped.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || "Untitled";
  return line.slice(0, 60);
}
