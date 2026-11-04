import { Button } from '../ui';

const CARDS = [
  { title: 'Chats', text: 'Your conversations with agents, kept in one list.' },
  { title: 'Agent tree and vine', text: 'Every worker an agent starts shows up live, one leaf per step.' },
  { title: 'Working', text: 'What is running right now, on every machine.' },
  { title: 'Board', text: 'Your Kanban boards from the vault.' },
  { title: 'Inbox', text: 'Things that need you, like a question or a permission.' },
];

export function Welcome({ onNext, onSkipTour }: { onNext: () => void; onSkipTour: () => void }) {
  return (
    <>
      <ol className="ob-cards" aria-label="What Canopy shows">
        {CARDS.map((c, i) => (
          <li key={c.title} className="ob-card" style={{ ['--i' as string]: i }}>
            <h2>{c.title}</h2>
            <p>{c.text}</p>
          </li>
        ))}
      </ol>
      <div className="su-actions">
        <Button variant="ghost" onClick={onSkipTour}>Skip the tour</Button>
        <Button variant="primary" onClick={onNext}>Next</Button>
      </div>
    </>
  );
}
