import { getPointerCoords } from '#editor/gestures/pointer.ts';
import { holds } from '#editor/gestures/pressOwner.ts';

/**
 * Is a press the browser gave to this box really on it? Chrome also gives a box a finger that only came close, and that is
 * where the next line's box starts. A selected box's dots and toolbar stand outside it and are its own.
 */
export const pressOnBox = (box: Element, event: MouseEvent | TouchEvent) =>
  box.hasAttribute('data-selected') || holds(box.getBoundingClientRect(), getPointerCoords(event));
