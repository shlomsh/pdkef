/** Anything the person does with the page, coming back to its tab included. Moving the mouse with nothing pressed is not in it: that alone never waits for us. */
const TOUCHED = ['pointerdown', 'pointerup', 'pointercancel', 'keydown', 'wheel', 'touchmove', 'scroll', 'visibilitychange'] as const;

export interface QuietWatch {
  /** Settles once the tab is in view, nothing is held down and nothing was touched for the whole quiet time, or as soon as `signal` fires. */
  wait(signal: AbortSignal): Promise<void>;
  stop(): void;
}

/** A message, not a timer, so whatever the browser has waiting goes first and nothing is added when it has nothing. */
const nextTask = () => new Promise<void>((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); resolve(); };
  port2.postMessage(null);
});

/** Says when the person has left the page alone for `quietMs`, for work that must never be in their way. Starts as if just touched. */
export function watchQuiet(quietMs: number): QuietWatch {
  let touchedAt = performance.now();
  let held = false;
  const touched = (event: Event) => {
    touchedAt = performance.now();
    if (event.type === 'pointerdown') held = true;
    if (event.type === 'pointerup' || event.type === 'pointercancel') held = false;
  };
  // A press let go outside the window ends unheard: the next move says so. One with a button down is a drag.
  const moved = ({ buttons }: PointerEvent) => {
    if (buttons === 0) held = false;
    else touchedAt = performance.now();
  };
  const options = { capture: true, passive: true };
  for (const type of TOUCHED) window.addEventListener(type, touched, options);
  window.addEventListener('pointermove', moved, options);

  const left = () => (held || document.visibilityState === 'hidden' ? quietMs : touchedAt + quietMs - performance.now());
  return {
    async wait(signal) {
      await nextTask();
      for (let ms = left(); ms > 0 && !signal.aborted; ms = left()) {
        await new Promise<void>((resolve) => {
          const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); };
          const timer = setTimeout(done, ms);
          signal.addEventListener('abort', done);
        });
      }
    },
    stop() {
      for (const type of TOUCHED) window.removeEventListener(type, touched, options);
      window.removeEventListener('pointermove', moved, options);
    },
  };
}
