import { useMemo } from 'preact/hooks';
import useCoarsePointer from '#editor-ui/hooks/useCoarsePointer.ts';
import { cursorValue } from '../lib/marker/cursor.ts';
import type { Marker } from '../lib/marker/markerState.ts';

/** R14: over the page the cursor is the pen in the hand, once it is picked up. A finger has no cursor. */
export function usePenCursor(armed: boolean, marker: Marker) {
  const coarse = useCoarsePointer();
  const pen = useMemo(() => (coarse || !armed ? undefined : cursorValue(marker)), [coarse, armed, marker.color, marker.style, marker.opacity]);
  return { coarse, pen };
}
