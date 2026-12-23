/**
 * PDK-186: what was painted over with the brush looks painted over at its other places too. A copy is a box, so it hides
 * every letter and can be nudged like one. Its round ends go outside the words, into the empty space there, and stop short
 * of the next character: a real stroke either shows some of the last letter or hides some of the next. Pure; no DOM.
 */
import { toPagePercentBox } from '#editor/geometry/coords.ts';
import type { RoundEnds } from '#editor/model/editorModel.ts';
import type { SearchablePage } from './find/findMatches.ts';
import { glyphCell, isBlank } from './find/glyphBoxes.ts';
import type { PercentBox } from './find/types.ts';

/** How much of the empty space beside the words a round end takes. */
const SHARE = 0.75;
/** In percent of the page. The words' own letters end where the box does, give or take a rounding. */
const HAIR = 0.01;

/** The empty space before and after `box` on its own line, in percent of the page's width. */
function spaceBeside(box: PercentBox, { geometry, glyphs }: SearchablePage): [number, number] {
  if (!glyphs) return [0, 0];
  const right = box.left + box.width;
  let [before, after] = [box.left, 100 - right];
  for (const glyph of glyphs) {
    if (isBlank(glyph)) continue;
    const cell = toPagePercentBox(geometry, glyphCell(glyph));
    // A line close above or below only reaches the edge of the box, where a round end is already narrow.
    if (cell.top + cell.height < box.top + box.height / 4 || cell.top > box.top + (box.height * 3) / 4) continue;
    if (cell.left < box.left - HAIR) before = Math.min(before, Math.max(0, box.left - cell.left - cell.width));
    if (cell.left + cell.width > right + HAIR) after = Math.min(after, Math.max(0, cell.left - right));
  }
  return [before, after];
}

export function withBrushEnds(box: PercentBox, page: SearchablePage | undefined): PercentBox & { roundEnds: RoundEnds } {
  if (!page) return { ...box, roundEnds: [0, 0] };
  const [wide, tall] = [(box.width / 100) * page.geometry.width, (box.height / 100) * page.geometry.height];
  // Words that run up the page have their ends at the top and bottom.
  const half = tall > 2 * wide ? 0 : (tall / 2 / page.geometry.width) * 100;
  const [before, after] = spaceBeside(box, page).map((space) => Math.min(half, space * SHARE)) as [number, number];
  const width = box.width + before + after;
  return { ...box, left: box.left - before, width, roundEnds: [before / width, after / width] };
}

/** The part of a box that hides all that is under it. */
export function solidPart({ left, top, width, height, roundEnds: [before, after] = [0, 0] }: PercentBox & { roundEnds?: RoundEnds }): PercentBox {
  return { left: left + before * width, top, width: width * (1 - before - after), height };
}
