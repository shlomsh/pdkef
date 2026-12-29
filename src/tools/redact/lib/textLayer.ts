/**
 * RED-17: which words of a page a set of boxes reaches. A covered page is now
 * saved as a picture alone, with no text layer (2026-09-28), so this module
 * exists only to answer the saved-file check's question - "what did the
 * boxes on this page cover?" - by the same touch rule the flatten pass would
 * use if it still wrote text. Pure; no DOM, no pdf.js import.
 *
 * A word is a run of glyphs that follow on from each other along one
 * baseline with no space between them. If a box reaches into the core of any
 * of its glyphs, where covering it hides the letter, the whole word counts as
 * covered (a caller can ask for more than half of them instead). A box that only grazes an ascender, a descender or a side bearing
 * leaves the letter readable in the picture, so the word does not count.
 */

import {
  applyAffineTransform,
  composeAffineTransforms,
  invertAffineTransform,
  type AffineTransform,
  type PageGeometry,
} from '#editor/geometry/coords.ts';
import type { PageGlyph } from './pageGlyphs.ts';

/** Page-percent box, top-left origin: what every Redact element stores. */
export interface PercentBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A glyph's core, in ems: from just under the baseline to x-height and
 * a little over, inset from its sides by up to `SIDE_INSET_EM` (never more
 * than `SIDE_INSET_SHARE` of a narrow glyph's width). On the Latin and Hebrew
 * forms, a line's cores sit clear of the lines above and below, which a
 * full-em box did not: at 1.04 line spacing it reached the next line. */
const CORE_BOTTOM_EM = -0.15;
const CORE_TOP_EM = 0.7;
const SIDE_INSET_EM = 0.15;
const SIDE_INSET_SHARE = 0.3;
/** How far off a word's baseline, or ahead of the pen, the next glyph may sit
 * and still continue that word, in ems. */
const SAME_LINE_EM = 0.2;
const JOIN_GAP_EM = 0.25;
/** RED-62: a glyph drawn again this close (in ems) to the same character is
 * the second pass of text overprinted for a bold look, read once. */
const OVERPRINT_EM = 0.15;
/** Two glyphs belong to one word only at nearly the same size and angle. */
const SAME_SHAPE = 0.01;

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function glyphCore(geometry: PageGeometry, glyph: PageGlyph): Box {
  const toViewport = composeAffineTransforms(geometry.pdfToViewport, glyph.matrix);
  const w = Math.max(glyph.width, 0);
  const inset = Math.min(SIDE_INSET_EM, SIDE_INSET_SHARE * w);
  const corners = [
    { x: inset, y: CORE_BOTTOM_EM },
    { x: w - inset, y: CORE_BOTTOM_EM },
    { x: inset, y: CORE_TOP_EM },
    { x: w - inset, y: CORE_TOP_EM },
  ].map((point) => applyAffineTransform(point, toViewport));
  const xs = corners.map((corner) => corner.x);
  const ys = corners.map((corner) => corner.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

function percentToViewport(geometry: PageGeometry, box: PercentBox): Box {
  const x0 = (box.left / 100) * geometry.width;
  const y0 = (box.top / 100) * geometry.height;
  return { x0, y0, x1: x0 + (box.width / 100) * geometry.width, y1: y0 + (box.height / 100) * geometry.height };
}

/** Touching counts: a core that reaches a box's edge is under it. */
function touches(a: Box, b: Box): boolean {
  return a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;
}

/** How much of a word a box must reach: any glyph's core, or the middle of more than half of them, which a box over one
 * line that only touches the feet of the line above does not. */
type Reach = 'touch' | 'most';

function reachesWord(cores: Box[], cover: Box, reach: Reach): boolean {
  if (reach === 'touch') return cores.some((core) => touches(core, cover));
  const middleUnder = cores.filter(({ x0, y0, x1, y1 }) => {
    const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
    return touches({ x0: x, y0: y, x1: x, y1: y }, cover);
  });
  return middleUnder.length * 2 > cores.length;
}

/** A space between words. A glyph with no Unicode value is not one: it stays
 * inside its word (and is not written), so it can't split a word in two. */
const isBlank = (glyph: PageGlyph) => glyph.isSpace || /^\s+$/.test(glyph.unicode);

/** Hebrew and Arabic letter ranges (plus their presentation forms): a
 * character in one of these is "strongly" right-to-left, the same signal
 * `PageText`'s own line-direction call uses. */
function isStrongRTL(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return (
    (code >= 0x0591 && code <= 0x08ff) ||
    (code >= 0xfb1d && code <= 0xfdff) ||
    (code >= 0xfe70 && code <= 0xfeff)
  );
}

/** A page's glyphs as lines: grouped by shape and baseline whatever order
 * they are stored in, each line sorted along its baseline. A right-to-left
 * line may be stored in visual order or one glyph at a time in reading
 * order; position is the only order both agree on. */
function positionalLines(glyphs: readonly PageGlyph[]): { along: number; glyph: PageGlyph }[][] {
  // `tolerance` is how far another glyph's matrix may differ from the line's first and keep its shape.
  const lines: { inverse: AffineTransform; matrix: AffineTransform; tolerance: number; glyphs: { along: number; glyph: PageGlyph }[] }[] = [];
  // The first line made that takes the glyph. Run for every glyph against every line, so it allocates nothing.
  const lineOf = ({ matrix }: PageGlyph) => {
    for (const line of lines) {
      const { inverse, matrix: first, tolerance } = line;
      if (Math.abs(inverse[1] * matrix[4] + inverse[3] * matrix[5] + inverse[5]) <= SAME_LINE_EM
        && Math.abs(first[0] - matrix[0]) <= tolerance && Math.abs(first[1] - matrix[1]) <= tolerance
        && Math.abs(first[2] - matrix[2]) <= tolerance && Math.abs(first[3] - matrix[3]) <= tolerance) return line;
    }
    return undefined;
  };
  // Blanks join a line the letters made but never start one, so they are
  // placed after every letter: a blank that came first in the stream (the
  // space that opens a run) would otherwise be dropped, and two words a space
  // apart in a font whose space is under JOIN_GAP_EM would read as one (RED-15).
  for (const glyph of glyphs) {
    if (isBlank(glyph)) continue;
    const line = lineOf(glyph);
    if (line) {
      line.glyphs.push({ along: applyAffineTransform({ x: glyph.matrix[4], y: glyph.matrix[5] }, line.inverse).x, glyph });
      continue;
    }
    const { matrix } = glyph;
    try {
      lines.push({
        inverse: invertAffineTransform(matrix),
        matrix,
        tolerance: SAME_SHAPE * (Math.hypot(matrix[0], matrix[1]) + Math.hypot(matrix[2], matrix[3])),
        glyphs: [{ along: 0, glyph }],
      });
    } catch {
      // expected: A degenerate text matrix shows nothing.
    }
  }
  for (const glyph of glyphs) {
    if (!isBlank(glyph)) continue;
    const line = lineOf(glyph);
    if (line) line.glyphs.push({ along: applyAffineTransform({ x: glyph.matrix[4], y: glyph.matrix[5] }, line.inverse).x, glyph });
  }
  return lines.map((line) => line.glyphs.sort((a, b) => a.along - b.along));
}

/** A sorted line's words: split at blanks and at gaps wider than a word's
 * own spacing, each word's glyphs left to right. */
function positionalWords(line: { along: number; glyph: PageGlyph }[]): PageGlyph[][] {
  const words: PageGlyph[][] = [];
  let word: PageGlyph[] = [];
  let end = -Infinity;
  for (const { along, glyph } of line) {
    if (isBlank(glyph) || along - end > JOIN_GAP_EM) {
      if (word.length > 0) words.push(word);
      word = [];
    }
    if (!isBlank(glyph)) word.push(glyph);
    end = Math.max(end, along + Math.max(glyph.width, 0));
  }
  if (word.length > 0) words.push(word);
  return words;
}

/** More than half of the letters are right-to-left: the same majority rule
 * Find's own line direction uses (find/pageText.ts), so a Latin line with one
 * Hebrew word still reads left to right, and the reverse. */
function isMostlyRTL(glyphs: readonly PageGlyph[]): boolean {
  let letters = 0;
  let rtl = 0;
  for (const glyph of glyphs) {
    for (const ch of glyph.unicode) {
      if (!/\p{L}/u.test(ch)) continue;
      letters += 1;
      if (isStrongRTL(ch)) rtl += 1;
    }
  }
  return letters > 0 && rtl / letters > 0.5;
}

/** One line of a page's glyphs: its words (each left to right), each glyph's
 * core (`cores[word][glyph]`), the box around them all, and where its top edge
 * sits in the viewport, which is how lines are put top to bottom. */
interface ReadingLine {
  top: number;
  bounds: Box;
  words: PageGlyph[][];
  cores: Box[][];
}

/** Text drawn twice a hair apart to fake bold is one reading, not two:
 * a glyph is dropped when an earlier one, kept or itself dropped, has the
 * same character with its origin within `OVERPRINT_EM` of its own em, so a
 * triple draw in small steps is one reading too. Reading only; the callers'
 * glyph list is untouched, so deleting still removes both copies. */
function withoutOverprints(glyphs: readonly PageGlyph[]): PageGlyph[] {
  // Every glyph, kept or dropped, is bucketed by character and a grid cell of
  // its origin, the cell as wide as the widest reach, so a repeat is always in
  // the 3x3 cells around a glyph: near linear instead of all pairs.
  let cell = 0;
  for (const glyph of glyphs) cell = Math.max(cell, OVERPRINT_EM * Math.hypot(glyph.matrix[0], glyph.matrix[1]));
  if (!(cell > 0)) cell = 1;
  // By character, then cell column, then cell row.
  const buckets = new Map<string, Map<number, Map<number, PageGlyph[]>>>();
  const kept: PageGlyph[] = [];
  for (const glyph of glyphs) {
    const [a, b, , , e, f] = glyph.matrix;
    const reach = OVERPRINT_EM * Math.hypot(a, b);
    const cx = Math.floor(e / cell);
    const cy = Math.floor(f / cell);
    let columns = buckets.get(glyph.unicode);
    if (!columns) buckets.set(glyph.unicode, columns = new Map());
    let repeat = false;
    for (let dx = -1; dx <= 1 && !repeat; dx += 1) {
      const column = columns.get(cx + dx);
      if (!column) continue;
      for (let dy = -1; dy <= 1 && !repeat; dy += 1) {
        const near = column.get(cy + dy);
        repeat = near?.some((other) => Math.hypot(other.matrix[4] - e, other.matrix[5] - f) <= reach) ?? false;
      }
    }
    // A dropped glyph joins the buckets too, so a third copy that only overprints
    // the second (0.2 em from the first) is dropped as well. Its reach is still
    // at most `cell`, so the 3x3 lookup stays enough.
    if (!repeat) kept.push(glyph);
    let column = columns.get(cx);
    if (!column) columns.set(cx, column = new Map());
    const bucket = column.get(cy);
    if (bucket) bucket.push(glyph);
    else column.set(cy, [glyph]);
  }
  return kept;
}

/** A page's glyphs are read once and never changed, so its lines are built once too. */
const builtLines = new WeakMap<readonly PageGlyph[], { geometry: PageGeometry; lines: ReadingLine[] }>();

function readingLines(glyphs: readonly PageGlyph[], geometry: PageGeometry): readonly ReadingLine[] {
  const built = builtLines.get(glyphs);
  if (built?.geometry === geometry) return built.lines;
  const lines: ReadingLine[] = [];
  for (const line of positionalLines(withoutOverprints(glyphs))) {
    const words = positionalWords(line);
    if (words.length === 0) continue;
    const cores = words.map((word) => word.map((glyph) => glyphCore(geometry, glyph)));
    let top = Infinity;
    // Grown by comparison, so one core that is not a number (it touches nothing) leaves the rest reachable.
    const bounds: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const word of cores) {
      for (const core of word) {
        top = Math.min(top, core.y0);
        if (core.x0 < bounds.x0) bounds.x0 = core.x0;
        if (core.y0 < bounds.y0) bounds.y0 = core.y0;
        if (core.x1 > bounds.x1) bounds.x1 = core.x1;
        if (core.y1 > bounds.y1) bounds.y1 = core.y1;
      }
    }
    lines.push({ top, bounds, words, cores });
  }
  builtLines.set(glyphs, { geometry, lines });
  return lines;
}

/** A word as text in logical order: a right-to-left word is stored left to
 * right by position, so it is reversed. */
const wordText = (word: PageGlyph[]) =>
  (isMostlyRTL(word) ? [...word].reverse() : word).map((glyph) => glyph.unicode).join('');

/** One line's words as text in reading order: the line's own direction (the
 * majority of its letters) decides whether it starts from the right. */
function lineTexts(words: PageGlyph[][]): string[] {
  const ordered = isMostlyRTL(words.flat()) ? [...words].reverse() : words;
  return ordered.map(wordText).filter(Boolean);
}

/**
 * RED-16: the text of `glyphs` as a person reads it, one string: lines top to
 * bottom, each line's words in its own direction, joined with single spaces.
 * The same positional reading `wordsUnderBoxes` does for the saved-file check,
 * so Delete's preview and the check never disagree about a Hebrew line.
 * `geometry` is the page's, to tell which line is higher. Pure.
 */
export function textInReadingOrder(glyphs: readonly PageGlyph[], geometry: PageGeometry): string {
  return [...readingLines(glyphs, geometry)]
    .sort((a, b) => a.top - b.top)
    .flatMap((line) => lineTexts(line.words))
    .join(' ');
}

/**
 * RED-17: for each of `boxes` (same index), the words a box reaches (any
 * glyph core touching it, or with `reach` 'most' over the middle of more than half of them), as
 * text in logical reading order. Words are built
 * from glyph positions, not storage order, so a Hebrew line reads the same
 * however its bytes are stored. A box's words on one line read in the
 * direction most of their own letters have, each word likewise; lines go top
 * to bottom. Pure.
 */
export function wordsUnderBoxes(glyphs: readonly PageGlyph[], geometry: PageGeometry, boxes: PercentBox[], reach: Reach = 'touch'): string[][] {
  const covers = boxes.map((box) => percentToViewport(geometry, box));
  const perBox: { top: number; texts: string[] }[][] = boxes.map(() => []);

  for (const { top, bounds, words, cores } of readingLines(glyphs, geometry)) {
    covers.forEach((cover, i) => {
      // A box clear of the line's bounds is clear of every core in it, and each line is judged alone.
      if (!touches(bounds, cover)) return;
      const reached = words.filter((_, w) => reachesWord(cores[w]!, cover, reach));
      if (reached.length === 0) return;
      perBox[i].push({ top, texts: lineTexts(reached) });
    });
  }

  return perBox.map((lines) => [...lines].sort((a, b) => a.top - b.top).flatMap((line) => line.texts));
}
