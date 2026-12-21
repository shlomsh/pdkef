/** A box in client pixels; a DOMRect fits. */
export interface PressRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const holds = (rect: PressRect, { x, y }: { x: number; y: number }) =>
  x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

/**
 * PDK-183: whose press is it, when a finger lands on the invisible halo around
 * a selected element or one of its handles? The neighbour's, if the point is
 * inside the neighbour's own rectangle, and neither inside the selected
 * element's own rectangle nor on a handle's visible square. Null means the
 * halo keeps it, so a lone thin box is as easy to resize as ever.
 *
 * `neighbours` is topmost first: the one the browser would have hit wins.
 */
export function neighbourUnderPress<T extends { rect: PressRect }>({ point, own, handles, neighbours }: {
  point: { x: number; y: number };
  own: PressRect;
  handles: readonly PressRect[];
  neighbours: readonly T[];
}): T | null {
  if (holds(own, point) || handles.some((rect) => holds(rect, point))) return null;
  return neighbours.find(({ rect }) => holds(rect, point)) ?? null;
}
