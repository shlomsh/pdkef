export type GestureEvent = MouseEvent | TouchEvent;

interface GestureControllerOptions<P> {
  computePatch(event: GestureEvent): P;
  writeDOM(patch: P): void;
  commit(patch: P | undefined): void;
  /** Undo imperative preview work without committing an interrupted gesture. */
  cancel?(): void;
  target?: Window;
}

/** Fingers on the screen. Zero for a mouse: a real MouseEvent has no `touches`, and Preact's synthetic one has null. */
export function fingersDown(event: object): number {
  return 'touches' in event ? (event.touches as TouchList | null)?.length ?? 0 : 0;
}

/**
 * One lifecycle for editor gestures: calculate and paint imperatively on every
 * move, then hand the last patch to application state exactly once on release.
 *
 * This deliberately owns neither element geometry nor DOM nodes. The caller
 * supplies those seams, keeping this module usable by Sign and Redact alike.
 */
export function startGesture<P>({
  computePatch,
  writeDOM,
  commit,
  cancel: onCancel,
  target = window,
}: GestureControllerOptions<P>) {
  let latestPatch: P | undefined;
  let finished = false;

  // MOBI-31: a second touch point joining mid-gesture means the person
  // meant to pinch-zoom, not to keep dragging/resizing with the first
  // finger. Cancelling here - through the same `cancel` every interruption
  // (touchcancel, blur, tab hidden) already goes through - is the one
  // place every gesture consumer (drag, resize, create, CompareSlider)
  // gets this for free, rather than each caller re-deriving it inside its
  // own `computePatch`. All three touch events are read (PDK-122): a finger can
  // land and the first one lift with no move between them.
  const onSecondFinger = (event: TouchEvent) => {
    if (fingersDown(event) > 1) cancel();
  };

  const onMove = (event: GestureEvent) => {
    if (fingersDown(event) > 1) {
      cancel();
      return;
    }
    latestPatch = computePatch(event);
    writeDOM(latestPatch);
  };

  const cleanup = () => {
    target.removeEventListener('mousemove', onMove);
    target.removeEventListener('mouseup', finish);
    target.removeEventListener('touchstart', onSecondFinger, true);
    target.removeEventListener('touchmove', onMove);
    target.removeEventListener('touchend', finish);
    target.removeEventListener('touchcancel', cancel);
    target.removeEventListener('blur', cancel);
    target.document?.removeEventListener('visibilitychange', onVisibilityChange);
  };

  const finish = (event: GestureEvent) => {
    if (finished) return;
    // `touches` no longer holds the finger that lifted, so any left are a second one.
    if (fingersDown(event) > 0) {
      cancel();
      return;
    }
    finished = true;
    cleanup();
    commit(latestPatch);
  };

  const cancel = () => {
    if (finished) return;
    finished = true;
    cleanup();
    onCancel?.();
  };

  const onVisibilityChange = () => {
    if (target.document?.visibilityState === 'hidden') cancel();
  };

  target.addEventListener('mousemove', onMove);
  target.addEventListener('mouseup', finish);
  // Capture: the element under the second finger may stop its own touchstart.
  target.addEventListener('touchstart', onSecondFinger, { capture: true, passive: true });
  target.addEventListener('touchmove', onMove, { passive: false });
  target.addEventListener('touchend', finish);
  target.addEventListener('touchcancel', cancel);
  target.addEventListener('blur', cancel);
  target.document?.addEventListener('visibilitychange', onVisibilityChange);

  return cancel;
}
