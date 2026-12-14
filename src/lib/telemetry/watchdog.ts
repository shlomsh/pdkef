/**
 * A deadline for one step (PDK-146): if `done()` has not been called within `ms`, the step is reported as
 * `StepStalled` under the caller's area. Evidence only, never throws, and a fire that arrives long after its
 * deadline (a throttled timer, a sleeping laptop) says nothing about the step, so it sends nothing. Imported
 * only by the code that arms one; never by errorReport.ts or stepDiary.ts.
 */
import { reportError } from './errorReport.ts';
import type { ErrorArea } from './errorReportSchema.ts';

const LATE_FIRE_MS = 5_000;

/** `step` must match the report STEP pattern; callers use `stall_<what>`. */
export function watchStep(
  area: ErrorArea,
  step: string,
  ms: number,
  now: () => number = () => performance.now(),
): { done(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = now() + ms;
    timer = setTimeout(() => {
      try {
        if (now() - deadline > LATE_FIRE_MS) return;
        const e = new Error('step did not finish in time');
        e.name = 'StepStalled';
        reportError(area, e, step);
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
 * otherwise a `DeadlineExceeded` rejection, reported once under the caller's area and step, so the tool shows
 * its normal error instead of waiting forever and we learn where it stopped. The error is made when the limit
 * is set, so its stack names the caller. A timer that fires long after its deadline (a sleeping laptop, a
 * throttled tab) waits another full span rather than failing work that was simply paused. With `progress`,
 * the limit is on silence, not on total time: the caller hooks the given `restart` to whatever says the work
 * is still moving (pdf.js loading progress, a worker's heartbeat), so slow work that keeps moving never fails
 * and only a real hang does. A signal proves only that something is alive, not that this work moves (a worker's
 * heartbeat keeps beating while one of its awaits hangs), so `max` caps the total time whatever the signals say.
 * `step` matches the report STEP pattern; callers use `deadline_<what>`. The work itself is not cancelled.
 */
export function withDeadline<T>(
  work: Promise<T>,
  ms: number,
  area: ErrorArea,
  step: string,
  {
    now = () => performance.now(),
    progress,
    max,
  }: { now?: () => number; progress?: (restart: () => void) => void; max?: number } = {},
): Promise<T> {
  const exceeded = new Error(`did not finish within ${ms} ms`);
  exceeded.name = 'DeadlineExceeded';
  return new Promise<T>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    let ceiling: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    const fail = () => {
      settled = true;
      clearTimeout(timer);
      clearTimeout(ceiling);
      reject(exceeded);
      reportError(area, exceeded, step);
    };
    const arm = () => {
      clearTimeout(timer);
      const deadline = now() + ms;
      timer = setTimeout(() => {
        if (now() - deadline > LATE_FIRE_MS) return arm();
        fail();
      }, ms);
    };
    arm();
    if (max !== undefined) ceiling = setTimeout(fail, max);
    progress?.(() => {
      if (!settled) arm();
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
