import { useEffect, useRef } from 'preact/hooks';
import type { ErrorArea } from '../telemetry/errorReportSchema.ts';
import { watchStep } from '../telemetry/watchdog.ts';

/**
 * One step's stall watchdog (PDK-146) for a component: `arm()` starts it (retiring the one before, so only the
 * newest run can report), `disarm()` ends it on any outcome, and it ends on unmount by itself.
 */
export function useStallWatch(area: ErrorArea, step: string, ms: number): { arm(): void; disarm(): void } {
  const watch = useRef<{ done(): void } | null>(null);
  const handle = useRef({
    arm() {
      watch.current?.done();
      watch.current = watchStep(area, step, ms);
    },
    disarm() {
      watch.current?.done();
      watch.current = null;
    },
  });
  useEffect(() => handle.current.disarm, []);
  return handle.current;
}
