import { useEffect, useRef, useState } from 'preact/hooks';
import { isAndroidDevice, isIOSDevice } from '#lib/app/platform.ts';
import { DocumentError, type DocumentFacts } from '#lib/telemetry/diagnosedError.ts';
import { onReportedError, reportError } from '#lib/telemetry/errorReport.ts';
import { known } from '#lib/telemetry/failed.ts';
import { ERROR_PREFIX, REPORT_AREA, isDeviceTrouble, lowerPageLimit, readPageLimit, type PageWindowTool } from './pageLimit.ts';

/** Failures this close together have one cause (several pages refused a canvas at once, say), so they count as one. */
const ONE_CAUSE_MS = 10_000;

/** Kept in the tab while a file is open and on screen. Still there when the tab loads again: the browser killed it. */
const workingKeyOf = (tool: PageWindowTool) => `pdf-toolkit:${tool}-working:v1`;

/** How this page was loaded: a killed tab comes back as a `reload`, a tab copied with its note does not. */
const loadedAs = () => (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type ?? 'unknown';

/** The browser killed the tab with a file open; the name says whether a save was running. */
class TabKilled extends DocumentError {
  constructor(tool: PageWindowTool, saving: boolean, facts: DocumentFacts) {
    super(`${ERROR_PREFIX[tool]}TabKilled${saving ? 'WhileSaving' : ''}`, 'the browser killed the tab while a file was open', facts);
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
 * the tool that says the device is short of room, and by finding that the browser killed this tab while a file was open.
 * `killed` says that last one happened.
 * `working`: a file is opening or open. `saving`, `bytes` and `pages` only say more in the report of a killed tab.
 */
export default function usePageLimit({
  tool,
  working,
  saving = false,
  bytes,
  pages,
  kept,
  memoryGb = (globalThis.navigator as { deviceMemory?: number } | undefined)?.deviceMemory,
  handheld = isIOSDevice(globalThis.navigator) || isAndroidDevice(globalThis.navigator),
}: {
  tool: PageWindowTool;
  working: boolean;
  saving?: boolean;
  bytes?: number;
  pages?: number;
  /** Room taken beside the drawn pages, for the same report: the most so far, and a call for each time it grows. */
  kept?: { most: () => number; follow: (onMore: () => void) => () => void };
  /** The device's memory as the browser says it. */
  memoryGb?: number;
  /** A phone or tablet; an iPad that says it is a Mac counts, by its touch screen (platform.ts). */
  handheld?: boolean;
}): { limit: number; killed: boolean } {
  const workingKey = workingKeyOf(tool);
  const loweredAtRef = useRef(-Infinity);
  const killedRef = useRef<string | null>(null);
  const [limit, setLimit] = useState(() => {
    killedRef.current = inStorage(() => sessionStorage.getItem(workingKey)) ?? null;
    inStorage(() => sessionStorage.removeItem(workingKey));
    if (!killedRef.current) return readPageLimit(tool, memoryGb, undefined, undefined, handheld);
    loweredAtRef.current = Date.now(); // the same file failing again on reopening is the same cause
    return lowerPageLimit(memoryGb, { tool, handheld });
  });
  const limitRef = useRef(limit);

  useEffect(() => {
    if (!killedRef.current) return;
    const { saving, ...facts } = readNote(killedRef.current);
    reportError(REPORT_AREA[tool], new TabKilled(tool, saving, { ...facts, limit_mb: Math.round(limitRef.current / 1024 ** 2), nav: loadedAs() }), 'tab_killed');
  }, []);

  useEffect(() => onReportedError((error) => {
    if (!isDeviceTrouble(error) || Date.now() - loweredAtRef.current < ONE_CAUSE_MS) return;
    loweredAtRef.current = Date.now();
    limitRef.current = lowerPageLimit(memoryGb, { tool, handheld, current: limitRef.current });
    setLimit(limitRef.current);
  }), []);

  useEffect(() => {
    if (!working) return undefined;
    const clear = () => inStorage(() => sessionStorage.removeItem(workingKey));
    const note = () => (document.visibilityState === 'hidden' ? clear() : inStorage(() => sessionStorage.setItem(workingKey, `${saving ? 'saving' : 'open'}:${bytes ?? 0}:${pages ?? 0}:${kept?.most() ?? 0}`)));
    note();
    const unfollow = kept?.follow(note);
    document.addEventListener('visibilitychange', note);
    window.addEventListener('pagehide', clear);
    window.addEventListener('pageshow', note);
    return () => {
      clear();
      unfollow?.();
      document.removeEventListener('visibilitychange', note);
      window.removeEventListener('pagehide', clear);
      window.removeEventListener('pageshow', note);
    };
  }, [working, saving, bytes, pages, kept]);

  return { limit, killed: killedRef.current !== null };
}
