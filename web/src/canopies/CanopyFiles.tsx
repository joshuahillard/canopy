import { useEffect, useState } from 'react';
import { Pencil, Save } from 'lucide-react';
import { Button } from '../ui';
import { getMemory, getSoul, putMemory, putSoul } from './api';

/** SOUL.md for one Canopy. Saving keeps the previous version next to it as a .bak file. */
export function SoulEditor({ id }: { id: string }) {
  const [saved, setSaved] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    setSaved(null); setMsg('');
    void getSoul(id).then((r) => { if (r.ok && r.data) { setSaved(r.data.text); setText(r.data.text); } else setMsg(r.error ?? 'SOUL.md could not be read.'); });
  }, [id]);
  const save = async () => {
    const r = await putSoul(id, text);
    if (r.ok) { setSaved(text); setMsg('Saved. The previous version is kept next to it as a .bak file.'); } else setMsg(r.error ?? 'Could not save');
  };
  return (
    <div className="cn-file">
      <div className="cn-pane-head"><span className="cn-title">SOUL.md</span><span className="grow" /><Button variant="primary" icon={Save} disabled={saved === null || text === saved} onClick={save}>Save</Button></div>
      <textarea className="st-input cn-soul" value={text} aria-label="SOUL.md" spellCheck={false} disabled={saved === null} onChange={(e) => setText(e.target.value)} />
      {msg && <p className="cn-meta" role="status">{msg}</p>}
    </div>
  );
}

type Piece = { kind: 'head' | 'fact' | 'note'; text: string };
/** Splits a memory file into headings, bullet facts and plain notes so it reads as a list. */
export function memoryPieces(text: string): Piece[] {
  return text.split('\n').flatMap((raw): Piece[] => {
    const line = raw.trim();
    if (!line) return [];
    const head = /^#{1,6}\s+(.*)$/.exec(line);
    if (head) return [{ kind: 'head', text: head[1] }];
    const fact = /^(?:[-*+]|\d+\.)\s+(.*)$/.exec(line);
    return [{ kind: fact ? 'fact' : 'note', text: (fact ? fact[1] : line).replace(/\*\*|__|`/g, '') }];
  });
}

/** What this Canopy remembers, one card per file, each fact on its own row. Edit opens the raw file. */
export function MemoryList({ id }: { id: string }) {
  const [files, setFiles] = useState<{ path: string; text: string | null }[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [msg, setMsg] = useState('');
  const load = () => getMemory(id).then((r) => setFiles(r.data?.files ?? []));
  useEffect(() => { setFiles(null); setEditing(null); setMsg(''); void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (path: string) => {
    const r = await putMemory(id, path, draft);
    if (!r.ok) { setMsg(r.error ?? 'Could not save'); return; }
    setEditing(null); setMsg('Saved. The previous version is kept next to it as a .bak file.'); void load();
  };
  return (
    <div className="cn-file">
      {files?.length === 0 && <p className="cn-meta">No memory files for this Canopy.</p>}
      {files?.map((f) => {
        const pieces = f.text === null ? [] : memoryPieces(f.text);
        return (
          <section key={f.path} className="cg-glass cn-mem">
            <div className="cn-pane-head"><span className="cn-title truncate">{f.path.split(/[\\/]/).pop()}</span><span className="grow" />
              {f.text !== null && editing !== f.path && <Button variant="ghost" icon={Pencil} onClick={() => { setEditing(f.path); setDraft(f.text ?? ''); setMsg(''); }}>Edit</Button>}
            </div>
            {f.text === null && <p className="cn-meta">This file could not be read.</p>}
            {editing === f.path
              ? <>
                  <textarea className="st-input cn-soul" value={draft} aria-label={`Edit ${f.path}`} spellCheck={false} onChange={(e) => setDraft(e.target.value)} />
                  <div className="cn-actions"><Button onClick={() => setEditing(null)}>Cancel</Button><Button variant="primary" icon={Save} disabled={draft === f.text} onClick={() => save(f.path)}>Save</Button></div>
                </>
              : <ul className="cn-facts">
                  {pieces.map((p, i) => p.kind === 'head'
                    ? <li key={i} className="cn-fact-head">{p.text}</li>
                    : <li key={i} className={`cn-fact${p.kind === 'note' ? ' is-note' : ''}`}>{p.text}</li>)}
                  {f.text !== null && pieces.length === 0 && <li className="cn-meta">This file is empty.</li>}
                </ul>}
          </section>
        );
      })}
      {msg && <p className="cn-meta" role="status">{msg}</p>}
    </div>
  );
}
