import type { RefObject } from 'preact';
import { LONG_PRESS_MS, useLongPress } from '../useLongPress.ts';

/** @testSeam */
export { LONG_PRESS_MS };

/** GRID-11: a long press on a page shows that page's Rotate and Hide, and only
 * that page's (two 44px buttons cannot sit on every 72px cell at once). Desktop
 * CSS ignores `selectedKey` (hover and :focus-visible reveal there). A page cell
 * is a `div`, so every button and link in it is a control of its own. */
export function usePageLongPress(gridRef: RefObject<HTMLElement>) {
  return useLongPress(gridRef, 'button, a');
}
