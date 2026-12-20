import { useEffect, useRef, useState } from 'preact/hooks';
import { isAndroidDevice, isIOSDevice } from '#lib/app/platform.ts';
import { onReportedError } from '#lib/telemetry/errorReport.ts';
import { isDeviceTrouble, lowerPageLimit, readPageLimit } from '../lib/pageLimit.ts';

/** Failures this close together have one cause (several pages refused a canvas at once, say), so they count as one. */
const ONE_CAUSE_MS = 10_000;

/** Kept in the tab while a file is open and on screen. Still there when the tab loads again: the browser killed it. */
const WORKING_KEY = 'pdf-toolkit:redact-working:v1';

/** Runs a storage read or write; blocked storage gives undefined. */
function inStorage<T>(use: () => T): T | undefined {
  try {
    return use();
  } catch {
    // expected: blocked storage, so a killed tab leaves no note
    return undefined;
  }
}

/**
 * PDK-165: the most memory drawn pages may take on this device (pageLimit.ts), lowered at once by a failure anywhere in
 * Redact that says the device is short of room, and by finding that the browser killed this tab while a file was open.
 * `working`: a file is opening or open.
 */
export default function usePageLimit({
  working,
  memoryGb = (globalThis.navigator as { deviceMemory?: number } | undefined)?.deviceMemory,
  handheld = isIOSDevice(globalThis.navigator) || isAndroidDevice(globalThis.navigator),
}: {
  working: boolean;
  /** The device's memory as the browser says it. */
  memoryGb?: number;
  /** A phone or tablet; an iPad that says it is a Mac counts, by its touch screen (platform.ts). */
  handheld?: boolean;
}): number {
  const loweredAtRef = useRef(-Infinity);
  const [limit, setLimit] = useState(() => {
    const killed = inStorage(() => sessionStorage.getItem(WORKING_KEY)) === '1';
    inStorage(() => sessionStorage.removeItem(WORKING_KEY));
    if (!killed) return readPageLimit(memoryGb, undefined, undefined, handheld);
    loweredAtRef.current = Date.now(); // the same file failing again on reopening is the same cause
    return lowerPageLimit(memoryGb, { handheld });
  });
  const limitRef = useRef(limit);

  useEffect(() => onReportedError((error) => {
    if (!isDeviceTrouble(error) || Date.now() - loweredAtRef.current < ONE_CAUSE_MS) return;
    loweredAtRef.current = Date.now();
    limitRef.current = lowerPageLimit(memoryGb, { handheld, current: limitRef.current });
    setLimit(limitRef.current);
  }), []);

  useEffect(() => {
    if (!working) return undefined;
    const clear = () => inStorage(() => sessionStorage.removeItem(WORKING_KEY));
    const note = () => (document.visibilityState === 'hidden' ? clear() : inStorage(() => sessionStorage.setItem(WORKING_KEY, '1')));
    note();
    document.addEventListener('visibilitychange', note);
    window.addEventListener('pagehide', clear);
    window.addEventListener('pageshow', note);
    return () => {
      clear();
      document.removeEventListener('visibilitychange', note);
      window.removeEventListener('pagehide', clear);
      window.removeEventListener('pageshow', note);
    };
  }, [working]);

  return limit;
}
