import { useEffect, useRef, useState } from 'preact/hooks';
import { isAndroidDevice, isIOSDevice } from '#lib/app/platform.ts';
import { DocumentError, type DocumentFacts } from '#lib/telemetry/diagnosedError.ts';
import { onReportedError, reportError } from '#lib/telemetry/errorReport.ts';
import { known } from '#lib/telemetry/failed.ts';
import { isDeviceTrouble, lowerPageLimit, readPageLimit } from '../lib/pageLimit.ts';

/** Failures this close together have one cause (several pages refused a canvas at once, say), so they count as one. */
const ONE_CAUSE_MS = 10_000;

/** Kept in the tab while a file is open and on screen. Still there when the tab loads again: the browser killed it. */
const WORKING_KEY = 'pdf-toolkit:redact-working:v1';

/** A lock every tab holds while it has a file open, so a report can tell a killed tab from a copied one. */
const WORKING_LOCK = 'pdf-toolkit:redact-working';

/**
 * How this page was loaded, and whether another tab has a file open in Redact. A duplicated tab gets a copy of the
 * note, so `other_tab` says the tab that wrote it may well be alive.
 */
function howItCameBack(report: (facts: { nav?: string; other_tab?: boolean }) => void): void {
  const nav = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type;
  const base = nav ? { nav } : {};
  const locks = globalThis.navigator?.locks;
  if (!locks) return report(base);
  locks.query().then(
    ({ held }) => report({ ...base, other_tab: !!held?.some((lock) => lock.name === WORKING_LOCK) }),
    () => {
      // expected: locks refused here, the report goes without that fact
      report(base);
    },
  );
}

/** Holds the shared lock until the returned call. Without Web Locks it does nothing. */
function holdWorkingLock(): () => void {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  // expected: locks refused here, so another tab's report just cannot see this one; the promise is let go
  globalThis.navigator?.locks?.request(WORKING_LOCK, { mode: 'shared' }, () => held)?.catch(release);
  return release;
}

/** The browser killed the tab with a file open; the name says whether a save was running. */
class RedactTabKilled extends DocumentError {
  constructor(saving: boolean, facts: DocumentFacts) {
    super(saving ? 'RedactTabKilledWhileSaving' : 'RedactTabKilled', 'the browser killed the tab while a file was open', facts);
  }
}

/** The note left in the tab: whether a save was running, and the file's size and pages. */
function readNote(note: string) {
  const [state, bytes, pages] = note.split(':');
  return { saving: state === 'saving', bytes: known(Number(bytes)), pages: known(Number(pages)) };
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
    const { saving, bytes, pages } = readNote(killedRef.current);
    const limit_mb = Math.round(limitRef.current / 1024 ** 2);
    howItCameBack((back) => reportError('redact', new RedactTabKilled(saving, { bytes, pages, limit_mb, ...back }), 'tab_killed'));
  }, []);

  useEffect(() => (working ? holdWorkingLock() : undefined), [working]);

  useEffect(() => onReportedError((error) => {
    if (!isDeviceTrouble(error) || Date.now() - loweredAtRef.current < ONE_CAUSE_MS) return;
    loweredAtRef.current = Date.now();
    limitRef.current = lowerPageLimit(memoryGb, { handheld, current: limitRef.current });
    setLimit(limitRef.current);
  }), []);

  useEffect(() => {
    if (!working) return undefined;
    const clear = () => inStorage(() => sessionStorage.removeItem(WORKING_KEY));
    const note = () => (document.visibilityState === 'hidden' ? clear() : inStorage(() => sessionStorage.setItem(WORKING_KEY, `${saving ? 'saving' : 'open'}:${bytes ?? 0}:${pages ?? 0}`)));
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
  }, [working, saving, bytes, pages]);

  return limit;
}
