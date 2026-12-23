/** A box in client pixels; a DOMRect fits. */
export interface PressRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const holds = (rect: PressRect, { x, y }: { x: number; y: number }) =>
  x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

const touches = (a: PressRect, b: PressRect) => a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;

/**
 * PDK-183: whose press is it, when a finger lands on the invisible halo around
 * a selected element or one of its handles? The neighbour's, if the point is
 * inside the neighbour's own rectangle, and neither inside the selected
 * element's own rectangle nor on a handle's visible square. Null means the
 * halo keeps it, so a lone thin box is as easy to resize as ever.
 *
 * With `clearHandlesYield`, a handle that stands clear of the element gives way
 * like the halo.
 *
 * An element that holds the selected one's centre is under it, not beside it
 * (text typed over a whiteout), and takes nothing from the halo.
 *
 * `neighbours` is topmost first: the one the browser would have hit wins.
 */
export function neighbourUnderPress<T extends { rect: PressRect }>({ point, own, handles, neighbours, clearHandlesYield = false }: {
  point: { x: number; y: number };
  own: PressRect;
  handles: readonly PressRect[];
  neighbours: readonly T[];
  clearHandlesYield?: boolean;
}): T | null {
  if (holds(own, point) || handles.some((rect) => holds(rect, point) && !(clearHandlesYield && !touches(rect, own)))) return null;
  const centre = { x: (own.left + own.right) / 2, y: (own.top + own.bottom) / 2 };
  return neighbours.find(({ rect }) => holds(rect, point) && !holds(rect, centre)) ?? null;
}
