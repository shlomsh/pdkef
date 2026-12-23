/**
 * Pages of plain 12-point letters, 6 points apart, on a 600 x 800 page, with the marks a person makes on them. For the
 * pure tests about words and the boxes over them, which read a page's text and letters but open no file.
 */
import { createPageGeometry } from '#editor/geometry/coords.ts';
import type { SearchablePage } from './find/findMatches.ts';
import { buildPageText } from './find/pageText.ts';
import type { PageGlyph } from './pageGlyphs.ts';
import type { RedactCoverElement, RedactElement } from './redactElements.ts';

const [WIDTH, HEIGHT] = [600, 800];
const geometry = createPageGeometry({ cropBox: { x: 0, y: 0, width: WIDTH, height: HEIGHT } });

/** `rtl`: drawn in visual order, as a PDF draws Hebrew. */
interface Line { str: string; x?: number; y?: number; rtl?: boolean }
type Spot = { x?: number; y?: number };

/** @testSeam A page with these lines, each from `x` (100 points in) on the baseline `y` (700 points up). */
export function glyphPage(pageIndex: number, ...lines: Line[]): SearchablePage {
  const glyphs: PageGlyph[] = lines.flatMap(({ str, x = 100, y = 700, rtl }) => (rtl ? [...str].reverse() : [...str]).map((ch, i) => (
    { unicode: ch, isSpace: ch === ' ', matrix: [12, 0, 0, 12, x + i * 6, y], width: 0.5 } as PageGlyph
  )));
  const items = lines.map(({ str, x = 100, y = 700 }) => ({ str, transform: [12, 0, 0, 12, x, y], width: str.length * 6, height: 12 }));
  return { text: buildPageText(pageIndex, items), geometry, glyphs };
}

/** Around the first `letters` letters of a line, with room to spare. */
const aroundLetters = (letters: number, { x = 100, y = 700 }: Spot = {}) => ({
  left: ((x - 3) / WIDTH) * 100, top: ((HEIGHT - y - 12) / HEIGHT) * 100, width: ((letters * 6 + 6) / WIDTH) * 100, height: (18 / HEIGHT) * 100,
});

/** @testSeam A Blackout over the first `letters` letters of a line; `more` makes it another cover, or another size. */
export const boxOver = (id: string, pageIndex: number, letters: number, y?: number, more: object = {}) => (
  { id, type: 'blackout', color: '#000000', pageIndex, ...aroundLetters(letters, { y }), ...more }) as RedactCoverElement;

/** @testSeam A brush stroke round the same letters. */
export const strokeOver = (id: string, pageIndex: number, letters: number, y?: number) => (
  boxOver(id, pageIndex, letters, y, { type: 'blurStroke', color: undefined, points: [], sizePt: 12 }));

/** @testSeam A piece of the file, as the Delete tool lists it. */
export const pieceAt = (id: string, pageIndex: number, preview: string, y?: number) => (
  { id, pageIndex, kind: 'text', preview, rect: aroundLetters(preview.length, { y }) });

/** @testSeam That piece, deleted. */
export const deletionOf = ({ id, pageIndex, kind, preview, rect }: ReturnType<typeof pieceAt>) => (
  { id: `deletion-${id}`, sourceObjectId: id, type: 'delete', pageIndex, kind, preview, ...rect }) as unknown as RedactElement;
