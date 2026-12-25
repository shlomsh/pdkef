import { rotateQuad, type Point, type Quad } from '#lib/pageEnhance/quad.ts';
import type { Spine } from '#lib/pageEnhance/spine.ts';
import { FULL_QUAD, pinsKey, quadKey, turnedPins, turnedQuad } from './quad.ts';
import type { ScanFilter } from './filters.ts';
import type { ScanDraftRestore } from './scanDraft.ts';
import type { ScanPage, SplitAxis, SplitQuestion } from '../state/scanWork.ts';

let nextId = 0;

/** What a page's result must carry to be current: the page, its corners, its look, its turns and its pins. */
export const resultKey = (page: ScanPage) => `${page.id}|${quadKey(page.quad)}|${page.filter}|${page.turns}|${pinsKey(page.pins)}|${page.fine ? 'fine' : 'plain'}`;
/** The corners the warp gets: the photo's own, one place on per quarter turn (quad.ts). */
const pageQuad = (page: ScanPage) => rotateQuad(page.quad, page.turns);
/** What `processPage` is handed for a page: its photo, turned corners and look, whether to read its border, turned pins and fine. */
export const processArgs = (page: ScanPage) => [page.file, pageQuad(page), page.filter, !page.sheet, turnedPins(page.pins, page.turns), page.fine] as const;

/** True while `key` is what the page on screen and the current look ask for. */
export function isCurrentKey(pages: ScanPage[], key: string): boolean {
  const id = Number(key.slice(0, key.indexOf('|')));
  const live = pages.find((p) => p.id === id);
  return !!live && resultKey(live) === key;
}

/** The files of a pick that are photos, and the names of those that are not. */
export function partitionFiles(files: File[], acceptedTypes: readonly string[]) {
  return {
    accepted: files.filter((f) => acceptedTypes.includes(f.type)),
    rejectedNames: files.filter((f) => !acceptedTypes.includes(f.type)).map((f) => f.name),
  };
}

/** A new photo: the whole photo as its corners, the look last chosen, nothing inspected yet. */
export function newPage(file: File, filter: ScanFilter): ScanPage {
  return {
    id: nextId++, file, preview: null, aspect: null, filter,
    quad: FULL_QUAD, turns: 0, guessed: false, edited: false, found: null, sheet: false, fine: false, opened: null, question: null, pins: null,
  };
}

/** A remembered photo as a page again: the looks, turns and corners it was left with, and the corners marked as the person's. */
export function pageFromDraft(file: File, stored: ScanDraftRestore['pages'][number]): ScanPage {
  const { filter, turns, quad, pins, sheet, fine, opened, question } = stored;
  const page = newPage(file, filter);
  return { ...page, turns, sheet, fine, opened, question, ...(quad ? { quad, pins, edited: true } : {}) };
}

/** What inspecting a photo found: its guessed corners and size; null when it could not be decoded. */
interface Seen { quad: Quad | null; width: number; height: number; turns: number; question?: SplitQuestion | null }

/** The turns a page has once inspection says `found`: a Rotate the person already made (turns not 0) wins.
 * Found from the guessed corners, so it is not applied to a page whose corners the person set. */
const inspectedTurns = (current: number, found: number): number => (current === 0 ? found : current);

/** The pages with page `id` marked as inspected. The person's own corners win over the guess.
 * `autoTurn` is true for a page added in this visit; a restored page keeps the turns its person left it at. */
export function withInspection(pages: ScanPage[], id: number, seen: Seen | null, preview: string | null, autoTurn: boolean): ScanPage[] {
  const quad = seen?.quad ?? null;
  return pages.map((p) => {
    if (p.id !== id) return p;
    const fresh = autoTurn && !p.edited;
    const turns = fresh ? inspectedTurns(p.turns, seen?.turns ?? 0) : p.turns;
    return {
      ...p,
      guessed: true,
      found: !!quad,
      // New corners leave the old pins behind: they belonged to the corners they were placed with.
      ...(p.edited || !quad ? {} : { quad, pins: null }),
      turns,
      // SEO-69: a photo whose spine is sure is suggested as two pages. A restored page keeps its saved question and the halves
      // of a split (edited) are never asked again. The line was read on the picture turned the inspection's way, so a page the
      // person turned another way before it came back is not asked.
      question: fresh && turns === (seen?.turns ?? 0) ? seen?.question ?? p.question : p.question,
      preview,
      aspect: seen ? seen.width / seen.height : null,
    };
  });
}

export const patchPage = (pages: ScanPage[], id: number, changes: Partial<ScanPage>): ScanPage[] => (
  pages.map((p) => (p.id === id ? { ...p, ...changes } : p))
);

/** One more quarter turn for page `id`: clockwise by default, `by` -1 the other way. Turning a sheet answers its split question as one page. */
export const turnPage = (pages: ScanPage[], id: number, by: 1 | -1 = 1): ScanPage[] => (
  pages.map((p) => (p.id === id ? { ...p, turns: (p.turns + by + 4) % 4, question: null } : p))
);

/** The pieces of a split in reading order: top first on 'y'; on 'x' the right piece first when the sheet reads right to left,
 * or, when nothing has read it (`rightToLeft` null), when the right piece's lines are longer. `pieces` come first page first, left or top first. */
export function readingOrder<T>(pieces: T[], axis: SplitAxis, rightToLeft: boolean | null, lines: { left: number; right: number }): T[] {
  return axis === 'x' && (rightToLeft ?? lines.right > lines.left) ? [...pieces].reverse() : pieces;
}

/** Which way the line runs when a person marks a page as two (SEO-69): down a page wider than tall as it is shown (an open
 * book), across one taller than wide (two documents one above the other). Measured on its corners in pixels, not in 0 to 1. */
export function markedAxis(page: ScanPage): SplitAxis {
  const aspect = shownAspect(page);
  const [a, b, c, d] = turnedQuad(page.quad, page.turns);
  const length = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot((q.x - p.x) * aspect, q.y - p.y);
  return length(a, b) + length(d, c) > length(a, d) + length(b, c) ? 'x' : 'y';
}

/** Where the line starts when a person marks a page as two: through the middle of the paper as it is shown, carried out to the
 * picture's edges (`axis` 'x': ends at its top and bottom, 'y': ends at its left and right), so an off-centre page starts with
 * equal halves. */
export function markedSpine(page: ScanPage, axis: SplitAxis): Spine {
  const [a, b, c, d] = turnedQuad(page.quad, page.turns);
  const mid = (p: Point, q: Point): Point => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  // Along `run` (the coordinate the line travels), `across` at run 0 and run 1, through the two middles.
  const ends = (from: Point, to: Point, run: 'x' | 'y', across: 'x' | 'y'): Spine => {
    const span = to[run] - from[run];
    const slope = Math.abs(span) < 1e-9 ? 0 : (to[across] - from[across]) / span;
    return { top: from[across] - slope * from[run], bottom: from[across] + slope * (1 - from[run]) };
  };
  return axis === 'x' ? ends(mid(a, b), mid(d, c), 'y', 'x') : ends(mid(a, d), mid(b, c), 'x', 'y');
}

/** Page `id` replaced, in its place, by `fresh` (a sheet split in two). */
export function splitPage(pages: ScanPage[], id: number, fresh: ScanPage[]): ScanPage[] {
  const at = pages.findIndex((p) => p.id === id);
  return at < 0 ? pages : [...pages.slice(0, at), ...fresh, ...pages.slice(at + 1)];
}

/** -1 for the previous page, 1 for the next, 0 for any other key or one chosen with a modifier. */
export function tileDelta(event: { key: string; altKey: boolean; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }): -1 | 0 | 1 {
  const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1
    : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : 0;
  if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return 0;
  return delta;
}

/** The key a turned page's preview is stored under, or null for a page as photographed. */
export const turnKeyOf = (page: { id: number; turns: number } | undefined) => (
  page && page.turns !== 0 ? `${page.id}|${page.turns}` : null
);

/** The photo the corner editor shows: as photographed, or turned with the page (null while turning). */
export const shownPhoto = (page: ScanPage, turned: Record<string, string>) => (
  page.turns === 0 ? page.preview : turned[`${page.id}|${page.turns}`] ?? null
);

/** The shown page's width over height, quarter-turned when the page is on its side. */
export const shownAspect = (page: ScanPage | undefined) => (
  page && page.turns % 2 === 1 ? 1 / (page.aspect ?? 0.75) : page?.aspect ?? 0.75
);

/** The turned previews to keep and the URLs of those `match` lets go. */
export function partitionTurned(map: Record<string, string>, match: (key: string) => boolean) {
  const kept: Record<string, string> = {};
  const dropped: string[] = [];
  for (const [k, url] of Object.entries(map)) {
    if (match(k)) dropped.push(url);
    else kept[k] = url;
  }
  return { kept, dropped };
}

/** "2, 4": where the failed pages sit in the list, counted from one. */
export const failedPositions = (pages: ScanPage[], failedIds: number[]) => (
  pages.filter((p) => failedIds.includes(p.id)).map((p) => pages.indexOf(p) + 1).join(', ')
);

/** Where a page was and which page the person lands on once it is gone. */
export function afterRemoval(pages: ScanPage[], id: number) {
  const index = pages.findIndex((p) => p.id === id);
  const left = pages.filter((p) => p.id !== id);
  return {
    index,
    removed: pages[index] as ScanPage | undefined,
    left,
    neighbour: left[index] ?? left[index - 1],
  };
}

/** `page` back in the list at `index`, or last when the list has become shorter than that. */
export const restoredPages = (pages: ScanPage[], page: ScanPage, index: number): ScanPage[] => {
  const at = Math.min(index, pages.length);
  return [...pages.slice(0, at), page, ...pages.slice(at)];
};

/** A retake: `fresh` takes the place of page `oldId` in the list, with the look the old page had and no turns.
 * It is a new page with a new id, since a result is keyed by id and must never show the old photo. */
export function replacePage(pages: ScanPage[], oldId: number, fresh: ScanPage): ScanPage[] {
  const old = pages.find((p) => p.id === oldId);
  if (!old) return pages;
  return pages.map((p) => (p === old ? { ...fresh, filter: old.filter, turns: 0 } : p));
}

/** What the built PDF is keyed by: every page's result key and the settings, once all pages are read; null before. */
export function exportKeyFor(pages: ScanPage[], failedIds: number[], pageSize: string, limit: string): string | null {
  const allGuessed = pages.length > 0 && pages.every((p) => p.guessed) && failedIds.length === 0;
  return allGuessed ? `${pages.map((p) => resultKey(p)).join(',')}|${pageSize}|${limit}` : null;
}
