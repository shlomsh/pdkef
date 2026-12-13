/**
 * A deadline for one step (PDK-146): if `done()` has not been called within `ms`, the step is reported as
 * `StepStalled` under the caller's area. Evidence only, never throws, and a fire that arrives long after its
 * deadline (a throttled timer, a sleeping laptop) says nothing about the step, so it sends nothing. Imported
 * only by the tools that arm one; never by errorReport.ts, stepDiary.ts or any site-wide script.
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
