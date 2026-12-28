import type { PercentBox } from '#editor-ui/whiteout/pageColor.ts';
import type { RedactElement } from './redactElements.ts';

/**
 * What a blur over a box is a share of, in percent of the page (blurBasisUnder.ts): null where no words can be measured, so
 * the box's own height counts, and undefined while the page is not drawn.
 */
export type MeasureBasis = (pageIndex: number, box: PercentBox) => number | null | undefined;

type BoxElement = Exclude<RedactElement, { type: 'delete' }>;

/**
 * A box about to be added, however it was made: drawn, found, copied or repeated on another page. A copy on a page not
 * drawn yet keeps the basis it was copied with. The square twin of a brush stroke keeps the brush's own look.
 */
export function withBlurBasis(element: RedactElement, measure: MeasureBasis): RedactElement {
  if (element.type !== 'blur' || element.roundEnds) return element;
  const blurBasis = measure(element.pageIndex, element);
  return blurBasis === undefined ? element : { ...element, blurBasis };
}

/**
 * The basis an edit brings with it: a blur box that was moved or resized covers something else, and is measured again. Its
 * strength stays as the person set it. A box saved before boxes had a basis keeps the blur it had.
 */
export function blurBasisChanges<T extends BoxElement>(element: T, changes: Partial<T>, measure: MeasureBasis): Partial<T> {
  if (element.type !== 'blur' || element.blurBasis === undefined) return {};
  const next = { ...element, ...changes };
  if ((['left', 'top', 'width', 'height'] as const).every((side) => next[side] === element[side])) return {};
  const blurBasis = measure(next.pageIndex, next);
  return blurBasis === undefined || blurBasis === element.blurBasis ? {} : ({ blurBasis } as unknown as Partial<T>);
}
