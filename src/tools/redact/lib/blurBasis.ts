import type { PercentBox } from '#editor-ui/whiteout/pageColor.ts';
import type { RedactElement } from './redactElements.ts';

/** What a blur over a box is a share of, in percent of the page: null where there is nothing to measure or the page is not drawn (blurBasisUnder.ts). */
export type MeasureBasis = (pageIndex: number, box: PercentBox) => number | null;

type BoxElement = Exclude<RedactElement, { type: 'delete' }>;

/** What a new blur box keeps of the words it covers. */
export function basisUnder(measure: MeasureBasis, pageIndex: number, box: PercentBox): { blurBasis?: number } {
  const blurBasis = measure(pageIndex, box);
  return blurBasis === null ? {} : { blurBasis };
}

/**
 * The basis an edit brings with it: a blur box that was moved or resized covers something else, and is measured again. Its
 * strength stays as the person set it. A box that has none, as one saved before boxes had one, keeps the blur it had.
 */
export function blurBasisChanges<T extends BoxElement>(element: T, changes: Partial<T>, measure: MeasureBasis): Partial<T> {
  if (element.type !== 'blur' || element.blurBasis === undefined) return {};
  const next = { ...element, ...changes };
  if ((['left', 'top', 'width', 'height'] as const).every((side) => next[side] === element[side])) return {};
  const blurBasis = measure(next.pageIndex, next);
  return blurBasis === null || blurBasis === element.blurBasis ? {} : ({ blurBasis } as unknown as Partial<T>);
}
