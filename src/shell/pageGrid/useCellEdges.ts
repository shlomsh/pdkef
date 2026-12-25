import { useCallback, useEffect } from 'preact/hooks';
import type { RefObject } from 'preact';

type Box = { left: number; right: number; width: number };

/** Which grid edge a cell's cluster should stay inside: a cell with no room for
 * another beside it on that side is in the first or last column of its row,
 * whatever the column count. Logical, so a right-to-left grid mirrors it.
 * @testSeam */
export function cellEdge(cell: Box, grid: Box, rtl = false): 'start' | 'end' | null {
  const room = cell.width / 2;
  if (cell.left - grid.left < room) return rtl ? 'end' : 'start';
  if (grid.right - cell.right < room) return rtl ? 'start' : 'end';
  return null;
}

export function useCellEdges(gridRef: RefObject<HTMLUListElement>): void {
  // Each cell's cluster stays inside the grid at the row's ends. Read from the
  // rendered layout after every render and on every resize, written straight to the
  // DOM (no state), so it never costs a render.
  const markEdges = useCallback(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const gridBox = grid.getBoundingClientRect();
    const rtl = getComputedStyle(grid).direction === 'rtl';
    const cells = Array.from(grid.querySelectorAll<HTMLElement>('[data-key]'));
    const edges = cells.map((cell) => cellEdge(cell.getBoundingClientRect(), gridBox, rtl));
    cells.forEach((cell, i) => {
      if (edges[i]) cell.dataset.edge = edges[i] as string;
      else delete cell.dataset.edge;
    });
  }, [gridRef]);
  useEffect(markEdges);
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(markEdges);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [gridRef, markEdges]);
}
