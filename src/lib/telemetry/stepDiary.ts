/**
 * The step diary (PDK-146): the last few steps of a file open and the page's own signals (tab hidden,
 * offline, a new service worker), kept in memory for the life of the page so an error report can say what
 * led to it. A code off `STEP_CODES` and a one-digit time bucket, nothing else. Never throws, never leaves
 * the page by itself; only `reportError` reads it.
 */
import { MAX_STEPS, STEP_CODES, stepTimeDigit, type StepCode } from './errorReportSchema.ts';
import { noteEvent } from './timeline.ts';

const KNOWN: ReadonlySet<string> = new Set(STEP_CODES);
const steps: { code: StepCode; digit: string }[] = [];
let watching = false;

/**
 * A repeat of the last code replaces it, so a stalled retry cannot push the useful history out.
 */
export function recordStep(code: StepCode, now: number = performance.now()): void {
  // Cannot throw: an unknown code is ignored and stepTimeDigit answers any number, NaN included.
  if (!KNOWN.has(code)) return;
  noteEvent(code, now);
  const entry = { code, digit: stepTimeDigit(now) };
  if (steps.length && steps[steps.length - 1].code === code) steps[steps.length - 1] = entry;
  else {
    steps.push(entry);
    if (steps.length > MAX_STEPS) steps.shift();
  }
}

/** Oldest first, `code.d` tokens joined by single spaces; '' when empty. */
export function recentSteps(): string {
  return steps.map((s) => `${s.code}.${s.digit}`).join(' ');
}

/**
 * Records tab, network and service-worker signals. Installs once per page; does nothing without a window.
 */
export function watchPageSignals(): void {
  if (watching || typeof window === 'undefined' || typeof document === 'undefined') return;
  watching = true;
  try {
    if (document.visibilityState === 'hidden') recordStep('tab_hidden');
    document.addEventListener('visibilitychange', () => {
      recordStep(document.visibilityState === 'hidden' ? 'tab_hidden' : 'tab_shown');
    });
    // The browser froze the page on the way out and brought it back as it was.
    window.addEventListener('pageshow', (event) => { if (event.persisted) recordStep('page_back'); });
    window.addEventListener('offline', () => recordStep('net_off'));
    window.addEventListener('online', () => recordStep('net_on'));
    // Last, so a browser without service workers keeps the other signals.
    navigator.serviceWorker?.addEventListener('controllerchange', () => recordStep('sw_new'));
  } catch {
    // expected: the diary is evidence only and must never stop an open
  }
}

/** @testSeam */
export function resetStepsForTest(): void {
  steps.length = 0;
}
