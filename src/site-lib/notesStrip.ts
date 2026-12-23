// The arithmetic of the board's sideways strip of notes (PinnedNotes.tsx): pure, so it is tested without a layout.

/** Whether there is nothing more before or after what is in view. `scrollLeft` runs negative right to left. */
export function stripEnds(scrollLeft: number, clientWidth: number, scrollWidth: number): { start: boolean; end: boolean } {
  const gone = Math.abs(scrollLeft);
  return { start: gone < 2, end: gone + clientWidth >= scrollWidth - 2 };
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
  const shift = past > TILT ? columns(past) : -columns(short) || 0;
  const near = view.pitch / 2;
  const side = note.left - shift - view.left < near ? 'left' : view.right - (note.right - shift) < near ? 'right' : 'center';
  return { shift, side };
}
