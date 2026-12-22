/**
 * Fill mode (PDK-208): whether a press that began on an element has become a drag.
 *
 * Moving or resizing an element ends in a click (mouse) or a touchend (finger) on the page, and
 * fill mode's box-first rule would read that as a tap on the box underneath: nudging a tick then
 * unticked it. So a press that began on an element or its handles is followed until it is let go,
 * and once it has moved it stays a drag, even when it ends where it began.
 */
export interface ElementPress {
  x: number;
  y: number;
  /** How far, in whole pixels, it may move and still be a tap: none for a mouse, a finger's own slop for a touch. */
  slop: number;
  dragged: boolean;
}

/** Whole pixels: a mouse press is reported in them, while a pointer move carries the fraction too. */
export function movedPress(press: ElementPress | null, clientX: number, clientY: number): ElementPress | null {
  if (!press || press.dragged) return press;
  const distance = Math.max(Math.abs(Math.floor(clientX) - Math.floor(press.x)), Math.abs(Math.floor(clientY) - Math.floor(press.y)));
  return distance > press.slop ? { ...press, dragged: true } : press;
}
