import type { PercentBox } from '#editor-ui/whiteout/pageColor.ts';
import type { RedactElement } from './redactElements.ts';

/** One line's height under a box, in percent of the page: null where there is nothing to measure or the page is not drawn (lineUnder.ts). */
export type MeasureLine = (pageIndex: number, box: PercentBox) => number | null;

type BoxElement = Exclude<RedactElement, { type: 'delete' }>;

/** What a new blur box keeps of the line it covers. */
export function lineUnder(measure: MeasureLine, pageIndex: number, box: PercentBox): { lineHeight?: number } {
  const lineHeight = measure(pageIndex, box);
  return lineHeight === null ? {} : { lineHeight };
}

/**
 * The line an edit brings with it: a blur box that was moved or resized covers something else, and is measured again. Its
 * strength stays as the person set it. A box that has no line, as one saved before boxes had one, keeps the blur it had.
 */
export function blurLineChanges<T extends BoxElement>(element: T, changes: Partial<T>, measure: MeasureLine): Partial<T> {
  if (element.type !== 'blur' || element.lineHeight === undefined) return {};
  const next = { ...element, ...changes };
  if ((['left', 'top', 'width', 'height'] as const).every((side) => next[side] === element[side])) return {};
  const lineHeight = measure(next.pageIndex, next);
  return lineHeight === null || lineHeight === element.lineHeight ? {} : ({ lineHeight } as unknown as Partial<T>);
}
