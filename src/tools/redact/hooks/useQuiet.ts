import { useEffect, useRef, useState } from 'preact/hooks';

/** Stretching, moving, undoing and copying a box come less than a second apart; a person who is done takes longer. */
const QUIET_MS = 1000;
let quietMs = QUIET_MS;

/** @testSeam 0 takes every change at once, for tests of what is said rather than when. */
export const setQuietForTests = (ms: number = QUIET_MS) => { quietMs = ms; };

/**
 * `value` as it was when things last went quiet (Shlomi, 2026-12-31): while a box is being adjusted, nothing that reads
 * the words is worked out again. A press that is still down is not quiet. `now` says when the value cannot wait, and
 * `settle` takes it on request; another `of` is taken at once too: what was quiet about one document says nothing about the next.
 */
export default function useQuiet<T>(value: T, { of, now }: { of: unknown; now: (settled: T) => boolean }): [settled: T, settle: () => void] {
  const settled = useRef({ value, of });
  const [, showSettled] = useState({});
  if (now(settled.current.value) || quietMs === 0 || settled.current.of !== of) settled.current = { value, of };
  useEffect(() => {
    if (settled.current.value === value) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { settled.current = { value, of }; showSettled({}); }, quietMs);
    };
    const hold = () => clearTimeout(timer);
    wait();
    const listening = new AbortController();
    const options = { capture: true, signal: listening.signal };
    window.addEventListener('pointerdown', hold, options);
    window.addEventListener('pointerup', wait, options);
    window.addEventListener('pointercancel', wait, options);
    return () => { clearTimeout(timer); listening.abort(); };
  }, [value, of]);
  return [settled.current.value, () => { settled.current = { value, of }; showSettled({}); }];
}
