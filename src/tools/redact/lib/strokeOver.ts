/**
 * PDK-186: words that were painted over with the brush are painted over at their other places too, never boxed. One
 * straight stroke along the words, as thick as their line there: the drawn one's own size may not fit other text. Pure; no DOM.
 */
import { makeStroke } from '#editor/model/strokeGeometry.ts';
import { MAX_STROKE_SIZE_PT, MIN_STROKE_SIZE_PT } from '#editor/registry/stroke.ts';
import type { FindMatch, PageText, PercentBox } from './find/types.ts';
import type { RedactStrokeElement } from './redactElements.ts';

/** How far inside the words the brush starts and stops, in brush radii: its round end still hides the last letter, and stays off the next word. */
const INSET = 0.6;

/** The box around slanted words is far thicker than they are, and a stroke along its middle misses the ones in its corners. */
export const isSlanted = ({ items }: PageText, { start, end }: Pick<FindMatch, 'start' | 'end'>): boolean => items.some((item) => {
  const [across, up] = [Math.abs(item.transform[0]!), Math.abs(item.transform[1]!)];
  return item.start < end && item.end > start && Math.min(across, up) > Math.max(across, up) * 0.02;
});

/** Null where only a box would hide every letter. */
export function strokeOver(drawn: RedactStrokeElement, { id, pageIndex, box, page, slanted }: {
  id: string;
  pageIndex: number;
  box: PercentBox;
  /** In points, as displayed. */
  page: { width: number; height: number };
  slanted: boolean;
}): RedactStrokeElement | null {
  const [wide, tall] = [(box.width / 100) * page.width, (box.height / 100) * page.height];
  const sizePt = Math.min(wide, tall);
  if (slanted || sizePt < MIN_STROKE_SIZE_PT || sizePt > MAX_STROKE_SIZE_PT) return null;
  const inset = (sizePt / 2) * INSET;
  const [midX, midY] = [box.left + box.width / 2, box.top + box.height / 2];
  const [x, y] = wide >= tall ? [box.width / 2 - (inset / page.width) * 100, 0] : [0, box.height / 2 - (inset / page.height) * 100];
  return makeStroke(drawn.type, {
    id, pageIndex, sizePt, points: [[midX - x, midY - y], [midX + x, midY + y]], pageWidthPt: page.width, pageHeightPt: page.height,
    ...(drawn.type === 'blurStroke' ? { strength: drawn.strength } : { color: drawn.color }),
  });
}
