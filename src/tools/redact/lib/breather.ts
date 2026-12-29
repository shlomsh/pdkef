/**
 * Lets the browser draw the page now and then during long work on the main thread, so a save's progress is seen moving.
 * A hidden tab gets no pauses: nobody is looking, and it may be slowed.
 */
const LONGEST_WITHOUT_A_PAUSE_MS = 80;

type Breather = () => Promise<void>;

/** A message, not a timer: a timer waits at least 4 ms each time. */
const nextTask = () => new Promise<void>((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); resolve(); };
  port2.postMessage(null);
});

export function createBreather(now: () => number = () => performance.now()): Breather {
  let last = now();
  return async () => {
    if (globalThis.document?.visibilityState === 'hidden' || now() - last < LONGEST_WITHOUT_A_PAUSE_MS) return;
    await nextTask();
    last = now();
  };
}
