import { useEffect, useRef } from 'preact/hooks';
import { isPracticeFile } from '#lib/handoff/practiceFile.ts';

/** @testSeam */
export const ENOUGH_HIGHLIGHTS = 3;
/** From the first highlight (or from opening a file that has some): nearly everyone who downloads has by then. @testSeam */
export const WORKED_MS = 3 * 60_000;
/** Nothing pressed, typed or scrolled for this long. @testSeam */
export const QUIET_MS = 30_000;

/** Something is open over the page, or a word is being typed: not a pause. */
const inTheMiddle = () =>
  document.hidden || !!document.activeElement?.matches('input, textarea, [contenteditable]') || !!document.querySelector('dialog[open], [data-mark-open], [data-note-pane]');

/**
 * Calls `then` at a pause in real work (PDK-310): a file of the person's own, a few highlights they made, a few minutes in,
 * and nobody touching it. A pause does not mean they are done, as reading is quiet too, so what it opens must not stand in the way.
 */
export function useFeedbackMoment(file: File | null, made: number, then: () => void): void {
  const latest = useRef(then);
  latest.current = then;
  const began = useRef<{ file: File | null; at: number }>({ file: null, at: 0 });
  if (made > 0 && began.current.file !== file) began.current = { file, at: Date.now() };

  const waiting = file !== null && made >= ENOUGH_HIGHLIGHTS && !isPracticeFile(file);
  useEffect(() => {
    if (!waiting) return undefined;
    const listening = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (inTheMiddle()) return wait();
        listening.abort();
        latest.current();
      }, Math.max(QUIET_MS, began.current.at + WORKED_MS - Date.now()));
    };
    const options = { signal: listening.signal, capture: true, passive: true };
    for (const name of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'keydown', 'wheel', 'scroll', 'visibilitychange']) {
      // A mouse that only moves is a reader following the line; one held down is a highlight being drawn.
      document.addEventListener(name, (event) => { if (name !== 'pointermove' || (event as PointerEvent).buttons) wait(); }, options);
    }
    wait();
    return () => { listening.abort(); clearTimeout(timer); };
  }, [waiting, file]);
}
