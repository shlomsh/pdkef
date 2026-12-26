import { useLayoutEffect, useRef } from 'preact/hooks';
import { boardLayout, centredScrollLeft } from '../lib/zoom/board.ts';
import type { PageBox, ZoomSetting } from '../lib/zoom/fit.ts';
import type { Point } from '../lib/zoom/anchor.ts';
import { scrollDelta, type PageAnchor } from '../lib/zoom/pageAnchor.ts';

/**
 * Where the scroll goes once the layout of a committed zoom is in place. Nothing re-centres on its own: only
 * opening a document, picking a fit mode and a resize under a fit mode do (the page is a board).
 */
export function useBoardScroll({ workspaceRef, fullscreen, pages, zoom, setting, view, notesPx = 0 }: {
  workspaceRef: { current: HTMLElement | null };
  fullscreen: boolean;
  pages: PageBox[];
  zoom: number;
  setting: ZoomSetting;
  /** `inset` is the workspace's own side padding, measured with its size (full screen only). */
  view: { width: number; height: number; inset?: number };
  /** The notes column's width in screen px while the rail shows in full screen: the column is page + notes wide. */
  notesPx?: number;
}) {
  // What happens to the scroll once the layout of a committed zoom is in place. Nothing re-centres on its
  // own: only opening a document, picking a fit mode and resizing under a fit mode do.
  const pendingScroll = useRef<Point | null>(null);
  const pendingCentre = useRef(true);
  // `lineOnly` keeps the anchor's line and leaves the sideways scroll alone (a note making room, R28).
  const pendingAnchor = useRef<{ anchor: PageAnchor; point: Point; lineOnly?: boolean } | null>(null);
  const lastViewWidth = useRef(0);
  const ready = pages.length > 0;
  const widest = pages.reduce((w, p) => Math.max(w, p.width), 0);
  // Only full screen has a board to move on; the normal view is the card at its own width.
  const columnWidth = widest * zoom + notesPx;
  // The workspace's own padding: the board has to leave it out of the room it centres in, or a narrow column could still scroll.
  const inset = fullscreen ? view.inset ?? 0 : 0;
  const board = fullscreen ? boardLayout(columnWidth, view.width, inset) : { slack: 0, boardWidth: columnWidth };
  const lastFullscreen = useRef(fullscreen);
  const settleView = useRef(false);
  useLayoutEffect(() => {
    const ws = workspaceRef.current;
    if (!ws) return;
    if (fullscreen !== lastFullscreen.current) {
      lastFullscreen.current = fullscreen;
      // Full screen opens centred on the remembered setting, once its own width is known.
      if (fullscreen) { pendingCentre.current = true; settleView.current = true; }
    }
    if (view.width !== lastViewWidth.current) {
      if ((lastViewWidth.current !== 0 && typeof setting !== 'number') || (settleView.current && fullscreen)) pendingCentre.current = true;
      settleView.current = false;
      lastViewWidth.current = view.width;
    }
    const next = pendingScroll.current;
    const centring = pendingCentre.current;
    if (centring && (!ready || view.width === 0)) return;
    pendingScroll.current = null;
    pendingCentre.current = false;
    if (centring && !fullscreen) {
      ws.scrollLeft = 0;
    } else if (centring) {
      const page0 = pages[0];
      // On a right-to-left page the notes stand to the left, before the pages.
      const notesBefore = ws.closest('[dir]')?.getAttribute('dir') === 'rtl' ? notesPx : 0;
      const offset = notesBefore + (page0 ? ((widest - page0.width) * zoom) / 2 : 0);
      const focus = setting === 'text' && page0
        ? { left: offset + page0.textLeft * zoom, right: offset + page0.textRight * zoom }
        : undefined;
      ws.scrollLeft = centredScrollLeft(board, columnWidth, view.width, focus, inset);
      pendingAnchor.current = null;
    } else if (pendingAnchor.current) {
      // Anchored by page fraction: headers and gaps do not scale, so the whole column cannot be the frame.
      const { anchor, point, lineOnly } = pendingAnchor.current;
      pendingAnchor.current = null;
      const after = ws.querySelectorAll('[data-page-wrapper]')[anchor.pageIndex]?.getBoundingClientRect();
      if (after) {
        const { dx, dy } = scrollDelta(anchor, after, point);
        if (!lineOnly) ws.scrollLeft += dx;
        if (fullscreen) ws.scrollTop += dy;
        else window.scrollBy(0, dy);
        return;
      }
      if (next) ws.scrollLeft = next.x;
    } else if (next) {
      ws.scrollLeft = next.x;
    }
    if (next) {
      if (fullscreen) ws.scrollTop = next.y;
      else window.scrollTo(window.scrollX, next.y);
    }
  });

  return { pendingScroll, pendingCentre, pendingAnchor, board };
}
