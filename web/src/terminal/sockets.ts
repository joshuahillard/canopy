const sockets = new Map<string, WebSocket>();

export const trackSocket = (id: string, ws: WebSocket) => { sockets.set(id, ws); };
export const untrackSocket = (id: string, ws: WebSocket) => { if (sockets.get(id) === ws) sockets.delete(id); };

/** Ends the shell behind a tab the user closed. Hiding the panel or reloading the page only detaches. */
export function killTerminal(id: string) {
  const ws = sockets.get(id);
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: "k" }));
}
