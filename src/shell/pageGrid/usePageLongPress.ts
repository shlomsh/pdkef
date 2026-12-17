import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { RefObject } from 'preact';

/** GRID-11: how long a touch held still takes to show a page's Rotate and
 * Hide. Longer than Sortable's 150ms drag pickup and than a deliberate tap,
 * so a slow tap still opens the page; near a phone's own long press.
 * @testSeam */
export const LONG_PRESS_MS = 450;
/** How far a finger may wander during that hold before it is a drag or a scroll. */
const LONG_PRESS_SLOP_PX = 10;
/** Where the cluster is hidden until a page is long-pressed (PageCellActions.module.css). */
const PHONE_WIDTH = '(max-width: 767px)';

/**
 * GRID-11 (Shlomi, 2026-12-17), like a photo library: a tap opens the page
 * large; a touch held still for LONG_PRESS_MS reveals that page's own
 * Rotate / Hide cluster, and only that page's (two 44px buttons cannot sit on
 * every 72px cell at once); a hold that moves is Sortable's drag. Another
 * page's long press, a tap, a drag, or a press outside the grid lets go; a
 * tap that lets go opens nothing, so a finger that misses a button is safe.
 * Desktop CSS ignores `selectedKey` (hover and :focus-visible reveal there).
 * A mouse held still counts only in a phone-width window, which has no hover
 * reveal; at desktop width a slow click must still open the page.
 *
 * The hold lives in refs: a pointermove only compares numbers here and never
 * goes through state (gesture golden rule).
 */
export function usePageLongPress(gridRef: RefObject<HTMLElement>) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdStart = useRef<{ x: number; y: number } | null>(null);
  // Set when a hold revealed the cluster, so the click that follows the
  // finger lifting neither opens the page nor presses a cluster button.
  const holdFired = useRef(false);

  const cancelHold = useCallback(() => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    holdStart.current = null;
  }, []);
  useEffect(() => cancelHold, [cancelHold]);

  useEffect(() => {
    if (!selectedKey) return undefined;
    const grid = gridRef.current;
    const onPointerDown = (event: PointerEvent) => {
      if (grid && !grid.contains(event.target as Node)) setSelectedKey(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [selectedKey, gridRef]);

  /** For Sortable's onStart: a hold that moved is a drag, and a cluster
   * already shown lets go so it does not ride along with the dragged page. */
  const letGo = useCallback(() => {
    cancelHold();
    setSelectedKey(null);
  }, [cancelHold]);

  /** The press handlers for one page cell; `onTap` opens it. */
  const pressProps = (key: string, onTap: () => void) => ({
    onPointerDown(event: PointerEvent) {
      holdFired.current = false;
      cancelHold();
      // A press on a cluster button is that button's.
      if ((event.target as HTMLElement).closest('button, a')) return;
      if (event.pointerType === 'mouse' && !matchMedia(PHONE_WIDTH).matches) return;
      holdStart.current = { x: event.clientX, y: event.clientY };
      holdTimer.current = setTimeout(() => {
        holdTimer.current = null;
        holdFired.current = true;
        setSelectedKey(key);
      }, LONG_PRESS_MS);
    },
    onPointerMove(event: PointerEvent) {
      const start = holdStart.current;
      if (!start || !holdTimer.current) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > LONG_PRESS_SLOP_PX) cancelHold();
    },
    onPointerUp: cancelHold,
    onPointerCancel: cancelHold,
    onContextMenu(event: MouseEvent) {
      // Android raises its own long-press menu at about the same moment.
      if (holdTimer.current || holdFired.current) event.preventDefault();
    },
    onClickCapture(event: MouseEvent) {
      // The finger lifting after a long press is not a tap, on the page or on
      // a button of the cluster that just appeared under it (a phone can fire
      // that click on the new Rotate button). Caught before either sees it.
      if (!holdFired.current) return;
      holdFired.current = false;
      event.stopPropagation();
      event.preventDefault();
    },
    onClick(event: MouseEvent) {
      // A click on one of the cluster's own buttons is that button's, not a
      // tap on the page.
      if ((event.target as HTMLElement).closest('button, a')) return;
      // A finger that meant Rotate or Hide and missed lands here (Shlomi,
      // 2026-12-17): while buttons are showing, a tap only puts them away.
      if (selectedKey) {
        setSelectedKey(null);
        return;
      }
      onTap();
    },
  });

  return { selectedKey, letGo, pressProps };
}
