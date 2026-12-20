/**
 * A deadline for one step (PDK-146): if `done()` has not been called within `ms`, the step is reported as
 * `StepStalled` under the caller's area. Evidence only, never throws. Every limit counts only time the page is
 * visible and the device awake (a hidden tab pauses pdf.js's requestAnimationFrame, a closed laptop pauses
 * everything), so a person who looks away is never reported and their work is never failed for it. Imported
 * only by the code that arms one; never by errorReport.ts or stepDiary.ts.
 */
import { reportError } from './errorReport.ts';
import type { ErrorArea } from './errorReportSchema.ts';
import type { Facts, TimedError } from './diagnosedError.ts';

const LATE_FIRE_MS = 5_000;

const pageHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/**
 * The time a person was away since `now()` was first read: the page hidden, plus sleep (a timer that fires more than
 * LATE_FIRE_MS after it was due was late because the device slept, and the lateness is away time unless the page was
 * hidden for it already). Where there is no `document` (a worker, node) nothing is ever hidden.
 */
function awayClock(now: () => number) {
  const start = now();
  let hiddenMs = 0;
  let hiddenSince: number | null = pageHidden() ? start : null;
  let sleepMs = 0;
  // Where sleep was last booked (the time and the hidden total then), so a second span that fires in the same
  // late batch books only the part of its own lateness not yet booked.
  let booked: { until: number; hidden: number } | null = null;
  const waiting = new Set<() => void>();
  const onVisibility = () => {
    const t = now();
    if (pageHidden()) {
      hiddenSince ??= t;
      return;
    }
    if (hiddenSince !== null) hiddenMs += t - hiddenSince;
    hiddenSince = null;
    const wake = [...waiting];
    waiting.clear();
    for (const run of wake) run();
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
  const hiddenTotal = () => hiddenMs + (hiddenSince === null ? 0 : now() - hiddenSince);
  const away = () => hiddenTotal() + sleepMs;
  const visible = () => now() - start - away();
  return {
    away,
    visible,
    elapsed: () => now() - start,
    stop() {
      waiting.clear();
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    },
    /**
     * Calls `up` once `limit` of visible-awake time has passed since the span began (or was restarted), and only
     * while the page is visible: a hidden page arms nothing and waits for it to show again. A late fire is a sleep,
     * counted as away, and the span then starts again. Tradeoff: a sleep cannot be told from a main thread blocked
     * for more than LATE_FIRE_MS without a heartbeat, so a visible tab that blocks that long over and over keeps
     * restarting the span; we prefer retrying after a sleep to failing a person's work for one.
     */
    span(limit: number, up: () => void) {
      let from = visible();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const unwait = () => {
        waiting.delete(arm);
        clearTimeout(timer);
      };
      function arm() {
        unwait();
        if (hiddenSince !== null) {
          waiting.add(arm);
          return;
        }
        const remaining = limit - (visible() - from);
        if (remaining <= 0) return up();
        const due = now() + remaining;
        const hiddenAtArm = hiddenTotal();
        timer = setTimeout(() => {
          const at = now();
          if (at - due > LATE_FIRE_MS) {
            const [since, hiddenAtSince] = booked && booked.until > due ? [booked.until, booked.hidden] : [due, hiddenAtArm];
            sleepMs += Math.max(0, at - since - (hiddenTotal() - hiddenAtSince));
            booked = { until: at, hidden: hiddenTotal() };
            from = visible();
          }
          arm();
        }, remaining);
      }
      arm();
      return {
        restart() {
          from = visible();
          arm();
        },
        stop: unwait,
      };
    },
  };
}

/**
 * Calls `up` once `limitMs` of visible, awake time has passed (see `awayClock`); `stop()` cancels it. For callers
 * that run their own limit, such as the editor's open, and must not fail a person who looked away. `up` is told how
 * much time passed in all and how much of it the person was away, for the report.
 */
export function visibleTimeout(limitMs: number, up: (time: { elapsed_ms: number; away_ms: number }) => void, now: () => number = () => performance.now()): { stop(): void } {
  const clock = awayClock(now);
  const span = clock.span(limitMs, () => {
    const time = { elapsed_ms: Math.round(clock.elapsed()), away_ms: Math.round(clock.away()) };
    clock.stop();
    up(time);
  });
  return {
    stop() {
      span.stop();
      clock.stop();
    },
  };
}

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
  let clock: ReturnType<typeof awayClock> | undefined;
  let span: { stop(): void } | undefined;
  try {
    const c = clock = awayClock(now);
    span = c.span(stalled.limitMs, () => {
      try {
        stalled.add({ elapsed_ms: Math.round(c.elapsed()), away_ms: Math.round(c.away()) });
        try {
          stalled.add({ ...facts?.() });
        } catch {
          // expected: a caller's facts are evidence only and must never stop the report
        }
        reportError(area, stalled, step);
      } catch {
        // expected: the watchdog is evidence only
      } finally {
        c.stop();
      }
    });
  } catch {
    // expected: the watchdog is evidence only
  }
  return {
    done() {
      span?.stop();
      clock?.stop();
    },
  };
}

/**
 * A time limit for work that can hang (PDK-147): the work's own result or rejection when it settles in time;
 * otherwise `exceeded`, the case's own error (a PdfOpenTimedOut, a ScanPageJobTimedOut...) with the time allowed as its
 * `limitMs`, reported once under the caller's area and step, so the tool shows
 * its normal error instead of waiting forever and we learn where it stopped. The error is made when the limit
 * is set, by the caller, so its stack names the caller. Every limit counts only time the page is visible and the device awake: a hidden
 * page never rejects or reports (the limit resumes for the remainder when it shows again), and a timer that fires long after
 * its deadline (a sleeping laptop) starts the span again rather than failing work that was simply paused (a main thread
 * blocked that long looks the same, so a visible tab that keeps blocking for 5 s or more keeps restarting it: a deliberate tradeoff). With `progress`,
 * the limit is on silence, not on total time: the caller hooks the given `restart` to whatever says the work
 * is still moving (pdf.js loading progress, a worker's heartbeat), so slow work that keeps moving never fails
 * and only a real hang does. A signal proves only that something is alive, not that this work moves (a worker's
 * heartbeat keeps beating while one of its awaits hangs), so `max` caps the total time whatever the signals say.
 * `step` matches the report STEP pattern; callers use `deadline_<what>`. The work itself is not cancelled.
 * The error says which limit ran out (`by`: silence or ceiling), the time spent, the time spent away (`away_ms`), how long the work was silent,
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
  const clock = awayClock(now);
  const start = now();
  let lastSignal = start;
  let restarts = 0;
  let signalFacts: Facts = {};
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let silence: { restart(): void; stop(): void } | undefined;
    let ceiling: { stop(): void } | undefined;
    const finish = () => {
      settled = true;
      silence?.stop();
      ceiling?.stop();
      clock.stop();
    };
    const fail = (by: 'silence' | 'ceiling') => {
      finish();
      const at = now();
      exceeded.add({
        by,
        elapsed_ms: Math.round(at - start),
        away_ms: Math.round(clock.away()),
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
    silence = clock.span(ms, () => fail('silence'));
    if (max !== undefined) ceiling = clock.span(max, () => fail('ceiling'));
    progress?.((more) => {
      if (settled) return;
      restarts += 1;
      lastSignal = now();
      if (more) signalFacts = more;
      silence?.restart();
    });
    work.then(
      (value) => {
        finish();
        resolve(value);
      },
      (error: unknown) => {
        // expected: not swallowed, the work's own rejection goes to the caller unchanged
        finish();
        reject(error);
      },
    );
  });
}
