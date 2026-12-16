/**
 * A deadline for one step (PDK-146): if `done()` has not been called within `ms`, the step is reported as
 * `StepStalled` under the caller's area. Evidence only, never throws, and a fire that arrives long after its
 * deadline (a throttled timer, a sleeping laptop) says nothing about the step, so it sends nothing. Imported
 * only by the code that arms one; never by errorReport.ts or stepDiary.ts.
 */
import { reportError } from './errorReport.ts';
import type { ErrorArea } from './errorReportSchema.ts';
import type { Facts, TimedError } from './diagnosedError.ts';

const LATE_FIRE_MS = 5_000;

/**
 * `step` must match the report STEP pattern; callers use `stall_<what>`. `stalled` is the case's own error (a
 * ToolRunStalled, a DraftStoreTransactionStalled...), made by the caller so its stack names it; its `limitMs` is the
 * time allowed. `facts` is read when the time is up and adds what the caller knows then.
 */
export function watchStep(
  area: ErrorArea,
  step: string,
  stalled: TimedError,
  now: () => number = () => performance.now(),
  facts?: () => Facts,
): { done(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ms = stalled.limitMs;
    const start = now();
    const deadline = start + ms;
    timer = setTimeout(() => {
      try {
        if (now() - deadline > LATE_FIRE_MS) return;
        stalled.add({ elapsed_ms: Math.round(now() - start) });
        try {
          stalled.add({ ...facts?.() });
        } catch {
          // expected: a caller's facts are evidence only and must never stop the report
        }
        reportError(area, stalled, step);
      } catch {
        // expected: the watchdog is evidence only
      }
    }, ms);
  } catch {
    // expected: the watchdog is evidence only
  }
  return {
    done() {
      if (timer !== undefined) clearTimeout(timer);
    },
  };
}

/**
 * A time limit for work that can hang (PDK-147): the work's own result or rejection when it settles in time;
 * otherwise `exceeded`, the case's own error (a PdfOpenTimedOut, a ScanPageJobTimedOut...) with the time allowed as its
 * `limitMs`, reported once under the caller's area and step, so the tool shows
 * its normal error instead of waiting forever and we learn where it stopped. The error is made when the limit
 * is set, by the caller, so its stack names the caller. A timer that fires long after its deadline (a sleeping laptop, a
 * throttled tab) waits another full span rather than failing work that was simply paused. With `progress`,
 * the limit is on silence, not on total time: the caller hooks the given `restart` to whatever says the work
 * is still moving (pdf.js loading progress, a worker's heartbeat), so slow work that keeps moving never fails
 * and only a real hang does. A signal proves only that something is alive, not that this work moves (a worker's
 * heartbeat keeps beating while one of its awaits hangs), so `max` caps the total time whatever the signals say.
 * `step` matches the report STEP pattern; callers use `deadline_<what>`. The work itself is not cancelled.
 * The error says which limit ran out (`by`: silence or ceiling), the time spent, how long the work was silent,
 * how many signals came, the facts the last signal carried (`restart({ loaded_pct })`), and the caller's
 * own `facts`, read at the failure.
 */
export function withDeadline<T>(
  work: Promise<T>,
  exceeded: TimedError,
  area: ErrorArea,
  step: string,
  {
    now = () => performance.now(),
    progress,
    max,
    facts,
  }: {
    now?: () => number;
    progress?: (restart: (facts?: Facts) => void) => void;
    max?: number;
    facts?: () => Facts;
  } = {},
): Promise<T> {
  const ms = exceeded.limitMs;
  if (max !== undefined) exceeded.add({ ceiling_ms: max });
  const start = now();
  let lastSignal = start;
  let restarts = 0;
  let signalFacts: Facts = {};
  return new Promise<T>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    let ceiling: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    const fail = (by: 'silence' | 'ceiling') => {
      settled = true;
      clearTimeout(timer);
      clearTimeout(ceiling);
      const at = now();
      exceeded.add({
        by,
        elapsed_ms: Math.round(at - start),
        silent_ms: Math.round(at - lastSignal),
        ...(progress ? { restarts } : {}),
        ...signalFacts,
      });
      try {
        exceeded.add({ ...facts?.() });
      } catch {
        // expected: a caller's facts are evidence only and must never stop the limit from rejecting
      }
      reject(exceeded);
      reportError(area, exceeded, step);
    };
    const arm = () => {
      clearTimeout(timer);
      const deadline = now() + ms;
      timer = setTimeout(() => {
        if (now() - deadline > LATE_FIRE_MS) return arm();
        fail('silence');
      }, ms);
    };
    arm();
    if (max !== undefined) ceiling = setTimeout(() => fail('ceiling'), max);
    progress?.((more) => {
      if (settled) return;
      restarts += 1;
      lastSignal = now();
      if (more) signalFacts = more;
      arm();
    });
    work.then(
      (value) => {
        settled = true;
        clearTimeout(timer);
        clearTimeout(ceiling);
        resolve(value);
      },
      (error: unknown) => {
        // expected: not swallowed, the work's own rejection goes to the caller unchanged
        settled = true;
        clearTimeout(timer);
        clearTimeout(ceiling);
        reject(error);
      },
    );
  });
}
