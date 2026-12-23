import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { RefObject } from 'preact';

/** How long a touch held still takes to show an item's controls. Longer than
 * Sortable's 150ms drag pickup and than a deliberate tap, so a slow tap still
 * opens the item; near a phone's own long press.
 * @testSeam */
export const LONG_PRESS_MS = 450;
/** How far a finger may wander during that hold before it is a drag or a scroll. */
const LONG_PRESS_SLOP_PX = 10;
/** Where a mouse held still counts too: a window with no hover reveal. */
const PHONE_WIDTH = '(max-width: 767px)';

/**
 * GRID-11 (Shlomi, 2026-12-17), like a photo library: a tap opens an item; a
 * touch held still for LONG_PRESS_MS selects that one item, whose controls the
 * CSS then shows. Another item's long press, a tap, a press outside `areaRef` or
 * on its own blank space lets go; a tap that lets go opens nothing, so a finger
 * that misses a control is safe. A mouse held still counts only in a phone-width
 * window; at desktop width a slow click must still open the item. A caller may
 * pass presses on only where there is no hover, as the saved files do, so on a
 * computer they never count a held mouse. `controls` matches the item's own
 * buttons, whose presses and clicks stay theirs.
 *
 * The hold lives in refs: a pointermove only compares numbers here and never
 * goes through state (gesture golden rule).
 */
export function useLongPress(areaRef: RefObject<HTMLElement>, controls: string) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdStart = useRef<{ x: number; y: number } | null>(null);
  // Set when a hold selected the item, so the click that follows the finger
  // lifting neither opens it nor presses one of its controls.
  const holdFired = useRef(false);

  const cancelHold = useCallback(() => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    holdStart.current = null;
  }, []);
  useEffect(() => cancelHold, [cancelHold]);

  useEffect(() => {
    if (!selectedKey) return undefined;
    const area = areaRef.current;
    const onPointerDown = (event: PointerEvent) => {
      if (area && (event.target === area || !area.contains(event.target as Node))) setSelectedKey(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [selectedKey, areaRef]);

  /** For a drag's start: a hold that moved is a drag, and a selection already
   * shown lets go so its controls do not ride along. */
  const letGo = useCallback(() => {
    cancelHold();
    setSelectedKey(null);
  }, [cancelHold]);

  /** The press handlers for one item; `onTap` opens it. */
  const pressProps = (key: string, onTap: () => void) => ({
    onPointerDown(event: PointerEvent) {
      holdFired.current = false;
      cancelHold();
      // A press on a control is that control's.
      if ((event.target as HTMLElement).closest(controls)) return;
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
    onPointerCancel() {
      // No click follows a cancelled press, so none is left to swallow.
      cancelHold();
      holdFired.current = false;
    },
    onContextMenu(event: MouseEvent) {
      // Android raises its own long-press menu at about the same moment.
      if (holdTimer.current || holdFired.current) event.preventDefault();
    },
    onClickCapture(event: MouseEvent) {
      // The finger lifting after a long press is not a tap, on the item or on a
      // control that just appeared under it (a phone can fire that click on the
      // new button). Caught before either sees it.
      if (!holdFired.current) return;
      holdFired.current = false;
      event.stopPropagation();
      event.preventDefault();
    },
    onClick(event: MouseEvent) {
      // A click on one of the item's own controls is that control's, not a tap
      // on the item.
      if ((event.target as HTMLElement).closest(controls)) return;
      // A finger that meant a control and missed lands here (Shlomi,
      // 2026-12-17): while controls are showing, a tap only puts them away.
      if (selectedKey) {
        setSelectedKey(null);
        return;
      }
      onTap();
    },
  });

  return { selectedKey, letGo, pressProps };
}
