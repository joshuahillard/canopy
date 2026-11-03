// Fake codex turn: reports a thread, waits, then completes. SLOW_CODEX_MS sets the wait.
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
process.stdin.resume();
out({ type: "thread.started", thread_id: "slow-thread" });
out({ type: "turn.started" });
setTimeout(() => {
  out({ type: "item.completed", item: { id: "i0", type: "agent_message", text: "done" } });
  out({ type: "turn.completed", usage: { input_tokens: 1, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 1, reasoning_output_tokens: 0 } });
}, Number(process.env.SLOW_CODEX_MS || 700));
