/**
 * Fill mode (PDK-208): whether a press that began on an element was a drag.
 *
 * Moving or resizing an element ends in a click (mouse) or a touchend (finger) on the page, and
 * fill mode's box-first rule would read that as a tap on the box underneath: nudging a tick then
 * unticked it. So a press that began on an element or its handles is followed until it is let go.
 * The farthest it got is what counts, so a drag that ends where it began is still a drag.
 */

/** How far a mouse may wobble inside a plain click, in pixels. Its own drag threshold is about this on every desktop. */
export const MOUSE_WOBBLE_PX = 3;

export interface ElementPress {
  x: number;
  y: number;
  /** When it began, as Date.now(). */
  time: number;
  /** How far, in whole pixels, a quick press may move and still be a tap. */
  slop: number;
  /** The farthest it has been from where it began, in whole pixels. */
  moved: number;
}

/** Whole pixels: a mouse press is reported in them, while a pointer move carries the fraction too. */
export function movedPress(press: ElementPress | null, clientX: number, clientY: number): ElementPress | null {
  if (!press) return null;
  const distance = Math.max(Math.abs(Math.floor(clientX) - Math.floor(press.x)), Math.abs(Math.floor(clientY) - Math.floor(press.y)));
  return distance > press.moved ? { ...press, moved: distance } : press;
}

/** A quick press may wobble; one held past `holdLimitMs` was placing the element, so any movement is a drag. */
export function pressWasDrag(press: ElementPress | null, now: number, holdLimitMs: number): boolean {
  if (!press) return false;
  return press.moved > (now - press.time < holdLimitMs ? press.slop : 0);
}
