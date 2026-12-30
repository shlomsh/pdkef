import { useCallback, useRef } from 'preact/hooks';
import { useGroupedWork } from '#lib/hooks/useGroupedWork.ts';

type Kind = 'counts' | 'thumbnails';
type Land = (work?: () => void) => Promise<void>;

/**
 * Fifty files bring fifty page counts and fifty thumbnails, and each one redraws the workspace: they land in groups
 * (PDK-292). Call the returned function when one is asked for; it gives back what to call when that one arrives, with
 * the update it brings, if any. The last count, and the last thumbnail, bring along whatever
 * still waits.
 */
export function useArrivals(): (kind: Kind) => Land {
  const burst = useGroupedWork();
  const coming = useRef<Record<Kind, number>>({ counts: 0, thumbnails: 0 });
  return useCallback((kind) => {
    coming.current[kind] += 1;
    let outstanding = 1;
    return (work) => {
      const landed = work ? burst.run(work) : Promise.resolve();
      coming.current[kind] -= outstanding;
      outstanding = 0; // an update that threw lands a second time, as a failure
      if (coming.current[kind] === 0) burst.flush();
      return landed;
    };
  }, [burst]);
}
