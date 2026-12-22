interface TwinCandidate {
  kind: string;
  pageIndex: number;
  bbox?: { x: number; y: number; width: number; height: number };
  imageRef?: string;
}

/**
 * One thing a PDF draws twice in one place (fake bold, invisible text under visible text). Words are not
 * compared: two copies in one box are read together, so they cannot tell the copies apart. An image must be
 * the same picture, since a scanned page can stack several full-page ones. The tolerance shrinks with the
 * boxes (PDF points), so two neighbouring narrow letters are never twins.
 */
export function isTwin(a: TwinCandidate, b: TwinCandidate): boolean {
  if (a.kind !== b.kind || (a.kind !== 'text' && a.kind !== 'image') || a.pageIndex !== b.pageIndex) return false;
  if (a.kind === 'image' && (!a.imageRef || a.imageRef !== b.imageRef)) return false;
  const p = a.bbox;
  const q = b.bbox;
  if (!p || !q) return false;
  const tolerance = Math.min(1, p.width / 4, p.height / 4, q.width / 4, q.height / 4);
  // One comparison after another, with nothing allocated: a dragged box over a dense page asks this millions of times.
  return Math.abs(p.x - q.x) <= tolerance
    && Math.abs(p.y - q.y) <= tolerance
    && Math.abs(p.x + p.width - (q.x + q.width)) <= tolerance
    && Math.abs(p.y + p.height - (q.y + q.height)) <= tolerance;
}
