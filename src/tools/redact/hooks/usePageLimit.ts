import { useEffect, useRef, useState } from 'preact/hooks';
import { isAndroidDevice, isIOSDevice } from '#lib/app/platform.ts';
import { DocumentError, type DocumentFacts } from '#lib/telemetry/diagnosedError.ts';
import { onReportedError, reportError } from '#lib/telemetry/errorReport.ts';
import { known } from '#lib/telemetry/failed.ts';
import { followPicturesKept, mostPicturesKept } from '../lib/workAhead.ts';
import { isDeviceTrouble, lowerPageLimit, readPageLimit } from '../lib/pageLimit.ts';

/** Failures this close together have one cause (several pages refused a canvas at once, say), so they count as one. */
const ONE_CAUSE_MS = 10_000;

/** Kept in the tab while a file is open and on screen. Still there when the tab loads again: the browser killed it. */
const WORKING_KEY = 'pdf-toolkit:redact-working:v1';

/** How this page was loaded: a killed tab comes back as a `reload`, a tab copied with its note does not. */
const loadedAs = () => (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type ?? 'unknown';

/** The browser killed the tab with a file open; the name says whether a save was running. */
class RedactTabKilled extends DocumentError {
  constructor(saving: boolean, facts: DocumentFacts) {
    super(saving ? 'RedactTabKilledWhileSaving' : 'RedactTabKilled', 'the browser killed the tab while a file was open', facts);
  }
}

/** The note left in the tab: whether a save was running, the file's size and pages, and the most room the kept page pictures took. */
function readNote(note: string) {
  const [state, bytes, pages, kept] = note.split(':');
  return { saving: state === 'saving', bytes: known(Number(bytes)), pages: known(Number(pages)), ...(Number(kept) > 0 ? { kept_bytes: Number(kept) } : {}) };
}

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
 * `working`: a file is opening or open. `saving`, `bytes` and `pages` only say more in the report of a killed tab.
 */
export default function usePageLimit({
  working,
  saving = false,
  bytes,
  pages,
  memoryGb = (globalThis.navigator as { deviceMemory?: number } | undefined)?.deviceMemory,
  handheld = isIOSDevice(globalThis.navigator) || isAndroidDevice(globalThis.navigator),
}: {
  working: boolean;
  saving?: boolean;
  bytes?: number;
  pages?: number;
  /** The device's memory as the browser says it. */
  memoryGb?: number;
  /** A phone or tablet; an iPad that says it is a Mac counts, by its touch screen (platform.ts). */
  handheld?: boolean;
}): number {
  const loweredAtRef = useRef(-Infinity);
  const killedRef = useRef<string | null>(null);
  const [limit, setLimit] = useState(() => {
    killedRef.current = inStorage(() => sessionStorage.getItem(WORKING_KEY)) ?? null;
    inStorage(() => sessionStorage.removeItem(WORKING_KEY));
    if (!killedRef.current) return readPageLimit(memoryGb, undefined, undefined, handheld);
    loweredAtRef.current = Date.now(); // the same file failing again on reopening is the same cause
    return lowerPageLimit(memoryGb, { handheld });
  });
  const limitRef = useRef(limit);

  useEffect(() => {
    if (!killedRef.current) return;
    const { saving, ...facts } = readNote(killedRef.current);
    reportError('redact', new RedactTabKilled(saving, { ...facts, limit_mb: Math.round(limitRef.current / 1024 ** 2), nav: loadedAs() }), 'tab_killed');
  }, []);

  useEffect(() => onReportedError((error) => {
    if (!isDeviceTrouble(error) || Date.now() - loweredAtRef.current < ONE_CAUSE_MS) return;
    loweredAtRef.current = Date.now();
    limitRef.current = lowerPageLimit(memoryGb, { handheld, current: limitRef.current });
    setLimit(limitRef.current);
  }), []);

  useEffect(() => {
    if (!working) return undefined;
    const clear = () => inStorage(() => sessionStorage.removeItem(WORKING_KEY));
    const note = () => (document.visibilityState === 'hidden' ? clear() : inStorage(() => sessionStorage.setItem(WORKING_KEY, `${saving ? 'saving' : 'open'}:${bytes ?? 0}:${pages ?? 0}:${mostPicturesKept()}`)));
    note();
    const unfollow = followPicturesKept(note);
    document.addEventListener('visibilitychange', note);
    window.addEventListener('pagehide', clear);
    window.addEventListener('pageshow', note);
    return () => {
      clear();
      unfollow();
      document.removeEventListener('visibilitychange', note);
      window.removeEventListener('pagehide', clear);
      window.removeEventListener('pageshow', note);
    };
  }, [working, saving, bytes, pages]);

  return limit;
}
