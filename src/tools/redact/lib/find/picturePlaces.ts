/** PDK-227: where else the picture under a box is: a logo or a letterhead, which the file holds once and draws again. Pure; no DOM. */
import { overlapShare } from '../deleteMarquee.ts';
import type { SearchablePage } from './findMatches.ts';
import { placesAround, type PlacesAround } from './otherPlaces.ts';
import type { FindMatch, PercentBox } from './types.ts';

/** One draw of a picture; the same `imageRef` is the same picture. With a `repeatDepth` the page draws it in more spots than are listed. */
export interface Picture { id: string; pageIndex: number; rect: PercentBox; imageRef: string; repeatDepth?: number }

/** Reading a longer file takes long enough that the note would come after the person has moved on. */
export const MAX_PAGES = 50;
/** Reading the pictures loads the whole file a second time while it works, which a phone has no room for in a big one. */
const MAX_BYTES = 20 * 1024 * 1024;

export const readsPictures = (numPages: number, bytes: number) => numPages > 1 && numPages <= MAX_PAGES && bytes <= MAX_BYTES;

/** Below this share of the box the picture is beside the point: a bullet or a rule next to the words that were covered. */
const MIN_SHARE_OF_BOX = 0.25;

/** Two draws this close, in percent of the page, are one place: some files draw a logo twice over. */
const SAME_SPOT = 1;

/** The part that is on the page. */
function visible({ left, top, width, height }: PercentBox): PercentBox {
  const [x, y] = [Math.max(0, left), Math.max(0, top)];
  return { left: x, top: y, width: Math.min(100, left + width) - x, height: Math.min(100, top + height) - y };
}

const inSpot = (a: Picture, b: Picture) => a.pageIndex === b.pageIndex
  && (['left', 'top', 'width', 'height'] as const).every((side) => Math.abs(a.rect[side] - b.rect[side]) <= SAME_SPOT);

const area = ({ rect }: Picture) => rect.width * rect.height;

const asPlace = ({ id, pageIndex, rect }: Picture): FindMatch => ({ id, pageIndex, start: 0, end: 0, text: '', boxes: [rect] });

export function picturePlaces(mark: { pageIndex: number } & PercentBox, listed: readonly Picture[], pages: readonly SearchablePage[]): PlacesAround | null {
  const pictures = listed.map((picture) => ({ ...picture, rect: visible(picture.rect) })).filter(({ rect }) => rect.width > 0 && rect.height > 0);
  const under = pictures
    .filter(({ pageIndex, rect }) => pageIndex === mark.pageIndex && overlapShare(rect, mark) >= 0.5 && overlapShare(mark, rect) >= MIN_SHARE_OF_BOX)
    .sort((a, b) => area(b) - area(a));
  for (const { imageRef } of under) {
    const draws = pictures.filter((picture) => picture.imageRef === imageRef);
    // "Both covered" would not be true.
    if (draws.some(({ repeatDepth }) => repeatDepth)) continue;
    const same = draws.filter((picture, i) => !draws.slice(0, i).some((before) => inSpot(before, picture)))
      .sort((a, b) => a.pageIndex - b.pageIndex || a.rect.top - b.rect.top || a.rect.left - b.rect.left);
    const around = placesAround(same.map(asPlace), [mark], pages);
    if (around) return around;
  }
  return null;
}
