import { useEffect, useState } from 'react';
import { KanbanSquare } from 'lucide-react';
import { IconButton } from '../ui/buttons';
import { useVault } from '../vault/store';
import { addToDefaultBoard } from './api';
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
      setDone(await addToDefaultBoard(chatCardText(title, sessionKey, location.origin), vault.defaultBoard));
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  if (!vault.path || !vault.ok) return null;
  return (
    <span className="bd-chatbtn">
      <IconButton icon={KanbanSquare} label="Add to board" data-ghost="board" disabled={busy} onClick={() => void add()} />
      {(done || error) && (
        <span className="bd-chatbtn-note glass" role="status">
          {done ? <>Added to <button type="button" className="bd-chatbtn-link" onClick={() => openBoard(done.path)}>{done.title}</button></> : error}
        </span>
      )}
    </span>
  );
}
