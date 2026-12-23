/** PDK-227: where else the picture under a box is: a logo or a letterhead, which the file holds once and draws again. Pure; no DOM. */
import { overlapShare } from '../deleteMarquee.ts';
import type { SearchablePage } from './findMatches.ts';
import { placesAround, type PlacesAround } from './otherPlaces.ts';
import type { FindMatch, PercentBox } from './types.ts';

/** One draw of a picture; the same `imageRef` is the same picture. */
export interface Picture { id: string; pageIndex: number; rect: PercentBox; imageRef: string }

/** Below this share of the box the picture is beside the point: a bullet or a rule next to the words that were covered. */
const MIN_SHARE_OF_BOX = 0.25;

const area = ({ rect }: Picture) => rect.width * rect.height;

const asPlace = ({ id, pageIndex, rect }: Picture): FindMatch => ({ id, pageIndex, start: 0, end: 0, text: '', boxes: [rect] });

export function picturePlaces(mark: { pageIndex: number } & PercentBox, pictures: readonly Picture[], pages: readonly SearchablePage[]): PlacesAround | null {
  const under = pictures
    .filter(({ pageIndex, rect }) => pageIndex === mark.pageIndex && overlapShare(rect, mark) >= 0.5 && overlapShare(mark, rect) >= MIN_SHARE_OF_BOX)
    .sort((a, b) => area(b) - area(a));
  for (const { imageRef } of under) {
    const same = pictures.filter((picture) => picture.imageRef === imageRef)
      .sort((a, b) => a.pageIndex - b.pageIndex || a.rect.top - b.rect.top || a.rect.left - b.rect.left);
    const around = placesAround(same.map(asPlace), [mark], pages);
    if (around) return around;
  }
  return null;
}
