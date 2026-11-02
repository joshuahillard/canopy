import { useEffect, useState } from 'react';
import { KanbanSquare } from 'lucide-react';
import { IconButton } from '../ui/buttons';
import { useVault } from '../vault/store';
import { appendCard, createBoard, listBoards } from './api';
import { chatCardText } from './cardText';
import { openBoard } from './route';

/** Chat header button: adds this chat to the default board's first list. Hidden with no reachable vault, like Save to vault. */
export function ChatBoardButton({ sessionKey, title }: { sessionKey: string; title: string }) {
  const vault = useVault();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ path: string; title: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!done && !error) return;
    const t = window.setTimeout(() => { setDone(null); setError(null); }, 6000);
    return () => window.clearTimeout(t);
  }, [done, error]);

  const add = async () => {
    setBusy(true); setError(null); setDone(null);
    try {
      const boards = await listBoards();
      let target = boards.find((b) => b.path === vault.defaultBoard) ?? boards[0];
      if (!target) { const f = await createBoard('Canopy Board'); target = { path: f.path, title: 'Canopy Board', lists: f.board.lists.length, cards: 0, mtime: f.mtime }; }
      await appendCard(target.path, chatCardText(title, sessionKey, location.origin), 0);
      setDone({ path: target.path, title: target.title });
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  if (!vault.path || !vault.ok) return null;
  return (
    <span className="bd-chatbtn">
      <IconButton icon={KanbanSquare} label="Add to board" disabled={busy} onClick={() => void add()} />
      {(done || error) && (
        <span className="bd-chatbtn-note glass" role="status">
          {done ? <>Added to <button type="button" className="bd-chatbtn-link" onClick={() => openBoard(done.path)}>{done.title}</button></> : error}
        </span>
      )}
    </span>
  );
}
