// The arithmetic of the board's sideways strip of notes (PinnedNotes.tsx): pure, so it is tested without a layout.

/** Whether there is nothing more before or after what is in view. `scrollLeft` runs negative right to left. */
export function stripEnds(scrollLeft: number, clientWidth: number, scrollWidth: number): { start: boolean; end: boolean } {
  const gone = Math.abs(scrollLeft);
  return { start: gone < 2, end: gone + clientWidth >= scrollWidth - 2 };
}

/**
 * How far an arrow moves: the whole columns in view, onto a column start. `gone` is how far the strip is from its
 * start, `onward` 1 or -1. Not left to scroll snapping, which WebKit does not apply to a `scrollBy`.
 */
export function stripStep(gone: number, width: number, pitch: number, onward: 1 | -1): number {
  if (!pitch) return onward * width;
  const columns = Math.max(1, Math.floor(width / pitch));
  return Math.max(0, Math.round(gone / pitch) + onward * columns) * pitch - gone;
}

/** Where an arrow press heads, from where the strip stands or is already heading: never past either end. */
export function stripAim(from: number, strip: { width: number; pitch: number; max: number }, onward: 1 | -1): number {
  return Math.min(strip.max, Math.max(0, from + stripStep(from, strip.width, strip.pitch, onward)));
}

/** A tilted paper reaches a few pixels past its column; that is not a note out of view. */
const TILT = 8;

interface Span {
  left: number;
  right: number;
}

/**
 * For a note about to open: how far to scroll so all of it is in view (whole columns, so the strip stays snapped),
 * and the side of the view it then sits on, which it grows away from. `view.pitch` is a column and its gap.
 */
export function openPlace(note: Span, view: Span & { pitch: number }): { shift: number; side: 'left' | 'center' | 'right' } {
  const past = note.right - view.right;
  const short = view.left - note.left;
  const columns = (by: number) => (by > TILT && view.pitch > 0 ? Math.ceil((by - TILT) / view.pitch) * view.pitch : 0);
  const shift = columns(past) || -columns(short) || 0;
  const near = view.pitch / 2;
  const side = note.left - shift - view.left < near ? 'left' : view.right - (note.right - shift) < near ? 'right' : 'center';
  return { shift, side };
}
