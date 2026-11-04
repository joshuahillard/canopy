import { Button } from '../ui';

const CARDS = [
  { title: 'Chats', text: 'Your agent conversations.' },
  { title: 'Agent tree and vine', text: 'Every worker, live.' },
  { title: 'Working', text: 'What runs now, on every machine.' },
  { title: 'Board', text: 'Your boards from the vault.' },
  { title: 'Inbox', text: 'What needs you.' },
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
