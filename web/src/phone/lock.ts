// On a paired phone (opened through Tailscale), Canopy asks for Face ID every time it opens
// and again when it comes back after 30 seconds in the background. The server ends the session too.
const AWAY_MS = 30_000;
const KEY = 'canopy.unlocked';

export function startPhoneLock(): void {
  if (!document.cookie.split('; ').includes('canopy_phone_ui=1')) return;
  const lock = () => {
    sessionStorage.removeItem(KEY);
    void fetch('/phone/lock', { method: 'POST' }).finally(() => {
      location.replace(`/unlock?next=${encodeURIComponent(location.pathname + location.search)}`);
    });
  };
  // A new launch of the home screen app starts with empty sessionStorage.
  if (sessionStorage.getItem(KEY) !== '1') return lock();
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt >= AWAY_MS) lock();
  });
}
