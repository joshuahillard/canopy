// The line a working chat shows in the sidebar tray: the same step label its vine rail shows in the chat.
import { stepLabel } from './Chat';
import type { State } from './shared';

type Tool = { name: string; summary?: string | null } | null | undefined;
type Session = State['sessions'][string] | undefined;

// Tools the server saves no detail for read as their name: mcp__playwright__browser_click -> "Browser click".
const plainName = (name: string) => {
  const words = name.replace(/^mcp__.*?__/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const label = (name: string, summary: string | null | undefined) =>
  summary && summary !== name ? stepLabel({ name, input: summary, output: null }).label : plainName(name);

/** The running tool if there is one, else the chat's last tool step, so the line stays between tools. */
export function trayStep(tool: Tool, session: Session): string {
  if (tool) return label(tool.name, tool.summary);
  const last = [...(session?.trail ?? [])].reverse().find((t) => t.kind === 'tool' && t.tool_name);
  return last ? label(String(last.tool_name), last.text) : '';
}
