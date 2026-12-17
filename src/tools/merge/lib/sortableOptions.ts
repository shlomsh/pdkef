/** SortableJS timings and thresholds shared by the Merge rail's two lists. */

/** How long a reorder animates, in the file rail and the phone chip row. */
export const RAIL_ANIMATION_MS = 220;

/** The press-and-hold before a touch pickup starts on a phone chip. */
export const TOUCH_HOLD_DELAY_MS = 100;

/** How far a finger may drift during that hold before the pickup is cancelled. */
export const TOUCH_START_THRESHOLD_PX = 10;

/** How fast the phone's two-row chip window scrolls under a held chip, in px a
 *  frame (Sortable's default is 10; Shlomi found that too fast on his iPhone). */
export const CHIP_SCROLL_SPEED_PX = 5;
