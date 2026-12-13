import { useEffect, useRef } from 'preact/hooks';
import type { ErrorArea } from '../telemetry/errorReportSchema.ts';
import { watchStep } from '../telemetry/watchdog.ts';

/**
 * One step's stall watchdog (PDK-146) for a component: `arm()` starts it (retiring the one before, so only the
 * newest run can report), `disarm()` ends whatever is current, and it ends on unmount by itself. `arm()` returns
 * that run's own release: it ends only the watch it armed, and does nothing once a newer `arm()` replaced it.
 */
export function useStallWatch(area: ErrorArea, step: string, ms: number): { arm(): () => void; disarm(): void } {
  const watch = useRef<{ done(): void } | null>(null);
  const handle = useRef({
    arm() {
      watch.current?.done();
      const mine = watchStep(area, step, ms);
      watch.current = mine;
      return () => {
        if (watch.current !== mine) return;
        mine.done();
        watch.current = null;
      };
    },
    disarm() {
      watch.current?.done();
      watch.current = null;
    },
  });
  useEffect(() => handle.current.disarm, []);
  return handle.current;
}
