import type { PlanEntry } from '#lib/pages/pagePlan.ts';
import { cellBox } from './stageFit.ts';

/* Whether a page shows landscape once rotated: the grid columns it takes
   (2, else 1) feed useGridFit. */
export function spansTwo(rotation: number, aspect: number | undefined): boolean {
  const sourceLandscape = aspect != null && aspect >= 1;
  return (rotation === 90 || rotation === 270) ? !sourceLandscape : sourceLandscape;
}

/** One page cell's box and its thumbnail's turn. `aspect` is the source page's width / height, undefined
 * until known; `span` is the columns the grid gives it (stageFit.spansFor); `gridBase` is the portrait cell. */
export function cellGeometry(entry: Pick<PlanEntry, 'rotation'>, aspect: number | undefined, span: 1 | 2, gridBase: { w: number; h: number }) {
  const rotated90 = entry.rotation === 90 || entry.rotation === 270;
  const cellStyle = cellBox({ aspect, rotated90, landscape: spansTwo(entry.rotation, aspect), span, base: gridBase });
  const thumbStyle = rotated90
    ? { width: 'var(--cell-h)', height: 'var(--cell-w)', transform: `rotate(${entry.rotation}deg)` }
    : entry.rotation === 180 ? { transform: 'rotate(180deg)' } : undefined;
  return { cellStyle, thumbStyle };
}
