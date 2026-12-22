interface TwinCandidate {
  kind: string;
  pageIndex: number;
  bbox?: { x: number; y: number; width: number; height: number };
  imageRef?: string;
  formPath?: readonly string[];
  /** How far down `formPath` the last Form drawn more than once is, counted from the page; absent when there is none. */
  repeatDepth?: number;
}

/**
 * Whether `other` is the same thing as `unit`, drawn again in the same place (fake bold, invisible text under
 * visible text), so it leaves with it. Words are not compared: two copies in one box are read together, so they
 * cannot tell the copies apart, and a different text hidden in the same box should not stay behind either. An
 * image must be the same picture, since a scanned page can stack several full-page ones. The tolerance shrinks
 * with the boxes (PDF points), so two neighbouring narrow letters of upright text are never twins.
 *
 * Cutting something out of a Form cuts it from every place that Form is drawn, so a piece of a Form drawn more
 * than once only leaves with a piece of that same Form.
 */
export function isTwin(unit: TwinCandidate, other: TwinCandidate): boolean {
  if (unit.kind !== other.kind || (unit.kind !== 'text' && unit.kind !== 'image') || unit.pageIndex !== other.pageIndex) return false;
  if (unit.kind === 'image' && (!unit.imageRef || unit.imageRef !== other.imageRef)) return false;
  const p = unit.bbox;
  const q = other.bbox;
  if (!p || !q) return false;
  const tolerance = Math.min(1, p.width / 4, p.height / 4, q.width / 4, q.height / 4);
  // One comparison after another, with nothing allocated: a dragged box over a dense page asks this millions of times.
  return Math.abs(p.x - q.x) <= tolerance
    && Math.abs(p.y - q.y) <= tolerance
    && Math.abs(p.x + p.width - (q.x + q.width)) <= tolerance
    && Math.abs(p.y + p.height - (q.y + q.height)) <= tolerance
    && sharesRepeatedForm(unit, other);
}

function sharesRepeatedForm(unit: TwinCandidate, other: TwinCandidate): boolean {
  for (let i = 0; i < (other.repeatDepth ?? 0); i += 1) {
    if (unit.formPath?.[i] !== other.formPath?.[i]) return false;
  }
  return true;
}
