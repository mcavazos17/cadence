import type { AppState } from 'react-native';

export const firstArtworkRetryMs = 15_000;
const maxRetryMs = 5 * 60_000;

/** Watch an on-screen item until enrichment finishes. A successful read retires the listener. */
export function watchForArtwork(app: Pick<typeof AppState, 'currentState' | 'addEventListener'>,
  check: () => Promise<boolean>, initialRead = true) {
  let foreground = app.currentState === 'active' || app.currentState == null;
  let stopped = false;
  let running = false;
  let delay = firstArtworkRetryMs;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    subscription.remove();
  };
  const schedule = () => {
    timer = setTimeout(run, delay);
    delay = Math.min(delay * 2, maxRetryMs);
  };
  async function run() {
    if (running || stopped || !foreground) return;
    running = true;
    try {
      if (await check()) { if (!stopped) stop(); }
    } catch { /* Optional artwork can arrive after a transient connection failure. */ }
    finally {
      running = false;
      if (!stopped && foreground) schedule();
    }
  }
  const subscription = app.addEventListener('change', state => {
    const active = state === 'active';
    if (active === foreground) return;
    foreground = active;
    clearTimeout(timer);
    if (active) { delay = firstArtworkRetryMs; void run(); }
  });
  if (foreground) {
    if (initialRead) void run();
    else schedule();
  }
  return stop;
}
