// On a paired phone (opened through Tailscale), Canopy asks for Face ID, Touch ID, fingerprint or passcode every time it opens.
// A remembered phone (cookie 1) asks again after 30 seconds in the background. A session-only phone (cookie s)
// stays open until the app closes: a new launch ends its session and the PC forgets it, as the pairing page says.
const AWAY_MS = 30_000;
const KEY = 'canopy.unlocked';

export function startPhoneLock(): void {
  const ui = document.cookie.split('; ').find((c) => c.startsWith('canopy_phone_ui='))?.slice(16);
  if (ui !== '1' && ui !== 's') return;
  const lock = () => {
    sessionStorage.removeItem(KEY);
    void fetch('/phone/lock', { method: 'POST' }).finally(() => {
      location.replace(`/unlock?next=${encodeURIComponent(location.pathname + location.search)}`);
    });
  };
  // A new launch of the home screen app starts with empty sessionStorage.
  if (sessionStorage.getItem(KEY) !== '1') return lock();
  if (ui === 's') return;
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt >= AWAY_MS) lock();
  });
}
