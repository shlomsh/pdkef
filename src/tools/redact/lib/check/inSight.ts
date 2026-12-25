/**
 * PDK-204: whether a word left in a saved page's text is in plain sight there. The page as painted decides, not how the
 * file draws it: white text on white paper, invisible text and text under a flat black box all leave their place one
 * colour. Pure; no DOM, no pdf.js import. `renderBoxes.ts` paints the page.
 *
 * Text under a photo reads as in sight, since the photo is not one colour. The person is still told about the word.
 */
import { findMatches, rangesIn, type SearchablePage } from '../find/findMatches.ts';
import type { MeasureText } from '../find/matchBoxes.ts';
import type { PercentBox } from '../find/types.ts';
import type { CheckTerm, Finding, TermResult } from './types.ts';

interface PaintedPage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** How far a pixel strays from the area's main colour, on any channel, before it counts as ink. */
const INK = 24;
/** The share of the area that must be ink: letters take well over this, a stray speck does not. */
const INK_SHARE = 0.05;
/** How much is left out on each side, as a share of the letters' height. */
const EDGE = 0.25;

/** The middle of the letters. A bar that just hides them leaves a margin of paper in their box, which is not ink. */
function middleOf({ left, top, width, height }: PercentBox, page: PaintedPage) {
  const [x, y, w, h] = [(left / 100) * page.width, (top / 100) * page.height, (width / 100) * page.width, (height / 100) * page.height];
  const edge = Math.min(w, h) * EDGE;
  return { x0: Math.max(0, Math.floor(x + edge)), y0: Math.max(0, Math.floor(y + edge)), x1: Math.min(page.width, Math.ceil(x + w - edge)), y1: Math.min(page.height, Math.ceil(y + h - edge)) };
}

/** Whether letters show in the box, clipped to the page: enough pixels in its middle that are not the main colour there. */
function showsInk(page: PaintedPage, box: PercentBox): boolean {
  const { data, width } = page;
  const { x0, y0, x1, y1 } = middleOf(box, page);
  const total = (x1 - x0) * (y1 - y0);
  if (x1 <= x0 || y1 <= y0) return false;
  const offsets = function* () { for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) yield (y * width + x) * 4; };
  const counts = new Map<number, number>();
  for (const at of offsets()) {
    const colour = (data[at]! << 16) | (data[at + 1]! << 8) | data[at + 2]!;
    counts.set(colour, (counts.get(colour) ?? 0) + 1);
  }
  const [main] = [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best));
  const strays = (colour: number) => [16, 8, 0].some((shift) => Math.abs(((colour >> shift) & 255) - ((main >> shift) & 255)) > INK);
  const ink = [...counts].reduce((sum, [colour, count]) => sum + (strays(colour) ? count : 0), 0);
  return ink / total >= INK_SHARE;
}

/** Whether every place the page's text holds the term shows it. A place that cannot be found on the page does not. */
export function termInSight(page: SearchablePage, painted: PaintedPage, term: CheckTerm, measure?: MeasureText): boolean {
  const matches = findMatches([page], term.finder, measure, 'core');
  return matches.length === rangesIn(page.text, term.finder).length && matches.every((match) => match.boxes.every((box) => showsInk(painted, box)));
}

/** Whether a deletion on this page did not come out: the saved page still holds more of the term than the original's less the deleted ones. */
export function stillUndeleted(term: CheckTerm, original: SearchablePage | undefined, saved: SearchablePage): boolean {
  const deleted = term.deletedOn?.filter((pageIndex) => pageIndex === saved.text.pageIndex).length ?? 0;
  return deleted > 0 && original !== undefined && rangesIn(saved.text, term.finder).length > rangesIn(original.text, term.finder).length - deleted;
}

type TextFinding = Extract<Finding, { kind: 'in-text' }>;

/** The results with each finding in a page's text marked with why it holds the copy, or left as in plain sight. */
export function markHolding(results: TermResult[], why: (term: CheckTerm, pageIndex: number) => TextFinding['holds']): TermResult[] {
  return results.map(({ term, findings }) => ({
    term,
    findings: findings.map((finding) => {
      const holds = finding.kind === 'in-text' ? why(term, finding.pageIndex) : undefined;
      return holds && finding.kind === 'in-text' ? { ...finding, holds } : finding;
    }),
  }));
}
