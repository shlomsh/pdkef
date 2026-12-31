import { isBlur, pagesOf } from './saveWork.ts';
import type { SaveFacts } from './predictedWait.ts';
import type { RedactElement } from './redactElements.ts';
import { hasUnreadColour } from './unreadColour.ts';

/** What a save of these marks has to do, as the predicted wait reads it (predictedWait.ts). Deletions have no part in it. */
export function saveFacts(elements: readonly RedactElement[], pages: number): SaveFacts {
  const boxes = elements.filter(({ type }) => type !== 'delete');
  const blurs = boxes.filter(isBlur).length;
  return { pages, covered: pagesOf(boxes), blurs, solids: boxes.length - blurs };
}

/**
 * The page the last edit was on, when it was on one alone: the person is most likely still marking it, and a picture drawn now would
 * only be drawn again. Null after an edit on several pages (a box copied to all of them), or with none before. Marks are replaced, never
 * changed in place, so a page whose marks are the same objects was not touched.
 */
export function pageBeingMarked(before: readonly RedactElement[] | null, now: readonly RedactElement[]): number | null {
  if (!before) return null;
  const [old, fresh] = [new Set(before), new Set(now)];
  const touched = new Set([...before.filter((el) => !fresh.has(el)), ...now.filter((el) => !old.has(el))].map(({ pageIndex }) => pageIndex));
  return touched.size === 1 ? [...touched][0] : null;
}

/**
 * The pages to draw ahead, in order, each with its marks. `missing`: the marks with no picture yet (pictureStore.ts).
 * Left for the save: the page being marked, and one with a whiteout whose colour is not read yet, since the save reads it.
 */
export function pagesAhead(missing: readonly RedactElement[], marking: number | null): Map<number, RedactElement[]> {
  const pages = new Map<number, RedactElement[]>();
  for (const el of missing) if (el.pageIndex !== marking) pages.set(el.pageIndex, [...(pages.get(el.pageIndex) ?? []), el]);
  return new Map([...pages].filter(([, marks]) => !marks.some(hasUnreadColour)).sort(([a], [b]) => a - b));
}
