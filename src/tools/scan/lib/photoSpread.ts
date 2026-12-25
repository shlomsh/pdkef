// Whether a photo shows two pages side by side (SCAN, SEO-69): the spine read a PDF sheet gets, on a photo already
// turned upright. Only a sure spine is suggested; an unsure one is never. Pure.
import { assess } from '#lib/pageEnhance/plan.ts';
import type { GrayImage, Point, Quad } from '#lib/pageEnhance/quad.ts';
import { spineInBorder, type Spine } from '#lib/pageEnhance/spine.ts';
import type { SplitAxis, SplitQuestion } from '../state/scanWork.ts';
import { shortLineCounts } from './lineEnds.ts';
import { turnedQuad, unturnedQuad } from './quad.ts';

/** Where a line's two ends cross the picture, averaged: the x the short lines are counted either side of. */
export const spineMiddle = (spine: Spine): number => (spine.top + spine.bottom) / 2;

/** The spine of a line across the picture (`top` is its y at the left edge, `bottom` its y at the right edge) as the
 * spine of the picture turned one quarter clockwise, where the line runs down. */
export const turnedSpine = (spine: Spine): Spine => ({ top: 1 - spine.top, bottom: 1 - spine.bottom });

/** The question a photo asks, or null: `gray` is the photo upright, about 1000 px on its long edge. @testSeam */
export function photoQuestion(gray: GrayImage): SplitQuestion | null {
  const a = assess(gray);
  if (a.turn !== 0 || !a.spine) return null;
  const counts = shortLineCounts(gray, spineMiddle(a.spine));
  return { spine: a.spine, axis: 'x', rightToLeft: counts.right > counts.left };
}

/** The part of `gray` inside `quad`'s bounding box (0 to 1 of the picture), and where that box sits in pixels; null when it is empty. */
function paperCrop(gray: GrayImage, quad: Quad): { paper: GrayImage; x0: number; y0: number; x1: number; y1: number } | null {
  const { width, height } = gray;
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs) * width));
  const y0 = Math.max(0, Math.floor(Math.min(...ys) * height));
  const x1 = Math.min(width, Math.ceil(Math.max(...xs) * width));
  const y1 = Math.min(height, Math.ceil(Math.max(...ys) * height));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < 2 || h < 2) return null;
  const data = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y += 1) data.set(gray.data.subarray((y + y0) * width + x0, (y + y0) * width + x1), y * w);
  return { paper: { width: w, height: h, data }, x0, y0, x1, y1 };
}

/** The question of the sheet inside `quad` (0 to 1 of the photo upright), its line carried out to the photo's edges. A phone
 * sees a book on a table: read on the whole photo, the table above and below the pages sits where clean paper is looked for
 * beside the spine, and no spread was ever sure. No quad reads the whole photo. */
export function sheetQuestion(gray: GrayImage, quad: Quad | null): SplitQuestion | null {
  if (!quad) return photoQuestion(gray);
  const crop = paperCrop(gray, quad);
  if (!crop) return null;
  const { paper, x0, y0, x1, y1 } = crop;
  const question = photoQuestion(paper);
  if (!question) return null;
  const border = { left: x0 / paper.width, top: y0 / paper.height, right: (gray.width - x1) / paper.width, bottom: (gray.height - y1) / paper.height };
  return { ...question, spine: spineInBorder(question.spine, border) };
}

/** The short lines either side of a line down the picture (`spine`, 0 to 1 of `gray`), counted on the paper inside `quad` only,
 * so writing on the table round a book does not decide which page reads first. */
export function paperLines(gray: GrayImage, quad: Quad, spine: Spine): { left: number; right: number } {
  const crop = paperCrop(gray, quad);
  if (!crop) return shortLineCounts(gray, spineMiddle(spine));
  const { paper, x0, y0, y1 } = crop;
  const row = (y0 + y1) / 2 / gray.height;
  const x = (spine.top + (spine.bottom - spine.top) * row) * gray.width;
  return shortLineCounts(paper, (x - x0) / paper.width);
}

/** `quad` cut in two by a line down the same picture: the left piece first. Each end of the cut is where the line meets the
 * quad's top or bottom edge, kept on that edge. */
function cutDown(quad: Quad, spine: Spine): [Quad, Quad] {
  const [topLeft, topRight, bottomRight, bottomLeft] = quad;
  const slope = spine.bottom - spine.top;
  const meet = (a: Point, b: Point): Point => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const across = dx - slope * dy;
    const t = across === 0 ? 0.5 : Math.min(1, Math.max(0, (spine.top + slope * a.y - a.x) / across));
    return { x: a.x + t * dx, y: a.y + t * dy };
  };
  const top = meet(topLeft, topRight);
  const bottom = meet(bottomLeft, bottomRight);
  return [[topLeft, top, bottom, bottomLeft], [top, topRight, bottomRight, bottom]];
}

/** The page's own corners (on the photo as photographed) cut in two by a line placed on the picture as shown, turned `turns`
 * quarters: left page first for a line down, top document first for a line across. A photo of a book holds a table round
 * the paper, so its halves come from the paper the person sees framed, not from the whole picture. */
export function paperHalves(quad: Quad, spine: Spine, turns: number, axis: SplitAxis): Quad[] {
  const shown = turnedQuad(quad, turns);
  const halves = axis === 'x'
    ? cutDown(shown, spine)
    : cutDown(turnedQuad(shown, 1), turnedSpine(spine)).reverse().map((half) => unturnedQuad(half, 1));
  return halves.map((half) => unturnedQuad(half, turns));
}
