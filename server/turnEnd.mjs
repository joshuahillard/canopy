// Decides from one finished turn's tool events whether it completed a step worth a Linear update.
const COMMIT = /(^|[\s;&|(])git\s+(?:-[Cc]\s+\S+\s+)*commit\b/;
const FILE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const OUTPUTS = "/20 Outputs/";
const doneCount = (todos) => (Array.isArray(todos) ? todos.filter((t) => t?.status === "completed").length : 0);

/**
 * events: the turn's tool_use ({id, name, input}) and tool_result ({toolUseId, isError}) events in order.
 * doneBefore: completed todo items seen before this turn. Returns { reason, done } with reason null when nothing qualifies.
 */
export function completedStep(events, doneBefore = 0) {
  const failed = new Set(events.filter((e) => e.type === "tool_result" && e.isError).map((e) => e.toolUseId));
  let done = doneBefore;
  let reason = null;
  for (const e of events) {
    if (e.type !== "tool_use" || failed.has(e.id)) continue;
    const input = e.input ?? {};
    if (e.name === "TodoWrite") {
      const n = doneCount(input.todos);
      if (n > done && !reason) reason = "Step completed";
      done = n;
    } else if (e.name === "TaskUpdate" && input.status === "completed") {
      reason ??= "Step completed";
    } else if (e.name === "Bash" && typeof input.command === "string" && COMMIT.test(input.command)) {
      const out = events.find((r) => r.type === "tool_result" && r.toolUseId === e.id);
      if (out && !/nothing (added )?to commit/i.test(out.content ?? "")) reason ??= "Commit made";
    } else if (FILE_TOOLS.has(e.name) && String(input.file_path ?? input.notebook_path ?? "").replaceAll("\\", "/").includes(OUTPUTS)) {
      reason ??= "Output file written";
    }
  }
  return { reason, done };
}
