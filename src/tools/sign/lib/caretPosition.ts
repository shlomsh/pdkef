import { TEXT_BOX_LINE_HEIGHT_EM } from '#editor/model/signGeometry.js';
import { FONT_VERTICAL_METRICS } from '#editor/text/fonts.js';
import { strongTextDirection } from '#editor/text/textDirection.js';

/**
 * Whether the browser's own caret, as tall as a face's ascent and descent,
 * outgrows the padded line every field's font size is fitted to. Only then is
 * ours drawn (TextCaret.tsx): the browser's is the better one wherever it fits.
 */
export function caretOutgrowsLine(fontFamily: string): boolean {
  const metrics = (FONT_VERTICAL_METRICS as Record<string, { ascent: number; descent: number } | undefined>)[fontFamily];
  return !!metrics && metrics.ascent + metrics.descent > TEXT_BOX_LINE_HEIGHT_EM;
}

/** A character's horizontal extent on screen, in CSS px. */
export interface Extent { left: number; right: number }

/** Browsers round a glyph's box outward by up to a pixel, so neighbours can overlap by that much. */
const TOUCHING_PX = 1.25;

const middle = (a: number, b: number) => (a + b) / 2;

/** The character that ends at the end of `text`, and the one that starts it, each with its marks (nikud). */
const LAST_CHARACTER = /(?:\P{M}\p{M}*|\p{M}+)$/u;
const FIRST_CHARACTER = /^(?:\P{M}\p{M}*|\p{M}+)/u;

/** Whether a character takes the direction of the text around it: a space or punctuation, not a letter or a digit. */
const isNeutral = (char: string) => !/[\p{L}\p{M}\p{N}]/u.test(char);

/**
 * Where the browser's own caret stands, horizontally, at `offset` in one line
 * of text: `extentOf` gives a character's painted extent,
 * from its start offset to its end, `lineExtent` the
 * whole line's. At the line's start and end it is the line's own edge in the
 * base direction, whatever the text there reads like (a phone number in a
 * Hebrew field). Between two characters it is the edge they share. Where the
 * direction turns they share none, and it stays with the character that reads
 * the base direction. Checked against Chromium and WebKit (caretPosition.test.ts).
 */
export function caretX({ line, offset, direction, extentOf, lineExtent }: {
  line: string;
  offset: number;
  direction: 'ltr' | 'rtl';
  extentOf: (start: number, end: number) => Extent;
  lineExtent: Extent;
}): number {
  const rtl = direction === 'rtl';
  if (offset <= 0) return rtl ? lineExtent.right : lineExtent.left;
  if (offset >= line.length) return rtl ? lineExtent.left : lineExtent.right;
  const charBefore = line.slice(0, offset).match(LAST_CHARACTER)![0];
  const charAfter = line.slice(offset).match(FIRST_CHARACTER)![0];
  const before = extentOf(offset - charBefore.length, offset);
  const after = extentOf(offset, offset + charAfter.length);
  if (Math.abs(before.right - after.left) <= TOUCHING_PX) return middle(before.right, after.left);
  if (Math.abs(before.left - after.right) <= TOUCHING_PX) return middle(before.left, after.right);
  const beforeReadsBase = isNeutral(charBefore)
    || (!isNeutral(charAfter) && strongTextDirection(charBefore) === direction);
  if (beforeReadsBase) return rtl ? before.left : before.right;
  return rtl ? after.right : after.left;
}
