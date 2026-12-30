import { useCallback, useState } from 'preact/hooks';
import { useGroupedWork } from '#lib/hooks/useGroupedWork.ts';

/**
 * The grid's redraws. A redraw covers every cell, and page sizes and thumbnails arrive in bursts, so one redraw
 * serves a whole burst (PDK-292). `redraw` is for what cannot wait.
 */
export function useGridRedraw() {
  const [, bump] = useState(0);
  const burst = useGroupedWork();
  const redraw = useCallback(() => bump((n) => n + 1), []);
  const onAspects = useCallback((last: boolean) => {
    void burst.run(redraw); // reason: a state bump never throws
    if (last) burst.flush();
  }, [burst, redraw]);
  return { redraw, burst, onAspects };
}
