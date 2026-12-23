/** PDK-227: where the travelling note comes to rest, as pure numbers. Every value is in CSS pixels from the top of the window. */
interface TravelRoom {
  /** The first free pixel under the sticky toolbar. */
  top: number;
  /** The bottom of the visible window. */
  bottom: number;
  noteHeight: number;
  /** The words the note hangs under, with the gap between them. */
  placeHeight: number;
}

/**
 * The note stays where it is on the screen and the document moves under it. It gives way only as far as it takes to
 * keep the words above it clear of the toolbar, and itself clear of the bottom edge.
 */
export function restTop(from: number, { top, bottom, noteHeight, placeHeight }: TravelRoom): number {
  return Math.max(top + placeHeight, Math.min(from, bottom - noteHeight));
}

/** Longer ways take longer, up to a second, so a jump over many pages still reads as a move. */
export function travelMs(distance: number): number {
  return Math.min(900, 350 + Math.abs(distance) * 0.25);
}

/** Slow at both ends. */
export const eased = (t: number): number => t * t * (3 - 2 * t);

/** Whether words on the screen are under the bar at its bottom. Words scrolled out of view are where the person put them. */
export const underBar = (words: { top: number; bottom: number }, barTop: number, viewBottom: number): boolean => (
  words.bottom > barTop && words.top < viewBottom
);
