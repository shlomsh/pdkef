/** The longest a busy page may keep the next piece of work waiting. */
const IDLE_TIMEOUT_MS = 2000;
/** Safari has no idle callback: a short pause leaves the taps and scrolls their turn. */
const PAUSE_MS = 50;

/** The next moment the page has nothing else to do. */
export const idleMoment = () => new Promise<unknown>((resolve) => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(resolve, { timeout: IDLE_TIMEOUT_MS });
  else setTimeout(resolve, PAUSE_MS);
});
