import type { PercentBox } from '#editor-ui/whiteout/pageColor.ts';
import type { RedactElement } from './redactElements.ts';

/**
 * What a blur over a box is a share of, in percent of the page (blurBasisUnder.ts): null where no words can be measured, so
 * the box's own height counts, and undefined while the page is not drawn.
 */
export type MeasureBasis = (pageIndex: number, box: PercentBox) => number | null | undefined;

type BoxElement = Exclude<RedactElement, { type: 'delete' }>;

type UnreadBlur = Extract<RedactElement, { type: 'blur' }>;

function isUnread(element: RedactElement): element is UnreadBlur {
  return element.type === 'blur' && element.blurBasis === 'unread';
}

/**
 * A box about to be added, however it was made: drawn, found, copied or repeated on another page. On a page not drawn yet
 * it waits, and is measured when that page is drawn. The square twin of a brush stroke keeps the brush's own look.
 */
export function withBlurBasis(element: RedactElement, measure: MeasureBasis): RedactElement {
  if (element.type !== 'blur' || element.roundEnds) return element;
  return { ...element, blurBasis: measured(measure(element.pageIndex, element)) };
}

/**
 * The basis an edit brings with it: a blur box that was moved or resized covers something else, and is measured again. Its
 * strength stays as the person set it. A box saved before boxes had a basis keeps the blur it had.
 */
export function blurBasisChanges<T extends BoxElement>(element: T, changes: Partial<T>, measure: MeasureBasis): Partial<T> {
  if (element.type !== 'blur' || element.blurBasis === undefined) return {};
  const next = { ...element, ...changes };
  if ((['left', 'top', 'width', 'height'] as const).every((side) => next[side] === element[side])) return {};
  const blurBasis = measured(measure(next.pageIndex, next));
  return blurBasis === element.blurBasis ? {} : ({ blurBasis } as unknown as Partial<T>);
}

const measured = (basis: number | null | undefined) => (basis === undefined ? 'unread' : basis);

/** The bases of every waiting blur box `measure` can read, by element id. */
export function readBases(elements: readonly RedactElement[], measure: MeasureBasis): Map<string, number | null> {
  const bases = new Map<string, number | null>();
  for (const element of elements) {
    const basis = isUnread(element) ? measure(element.pageIndex, element) : undefined;
    if (basis !== undefined) bases.set(element.id, basis);
  }
  return bases;
}

/** The same elements with the bases that were read filled in: the same array when there was nothing to fill. */
export function withBases<T extends RedactElement>(elements: readonly T[], bases: ReadonlyMap<string, number | null>): readonly T[] {
  if (!elements.some((element) => isUnread(element) && bases.has(element.id))) return elements;
  return elements.map((element) => (isUnread(element) && bases.has(element.id) ? { ...element, blurBasis: bases.get(element.id) } : element));
}
