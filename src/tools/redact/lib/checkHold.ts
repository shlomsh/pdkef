/**
 * PDK-179: what the saved-file check's outcome means for the download, decided in one pure place. Whether the copy
 * is held, what Fix it can do about it, and the few lines the hold shows. Reads the check's outcome; never changes it.
 */
import { formatMessage } from '#lib/text/formatMessage.ts';
import { englishRedactMessages, type RedactMessages } from '../messages.ts';
import { canCover, canRemove, detailsSurvivedText, findingText, hasStructureFinding, pageList, structureNotes, unsolidNote } from './check/checkCopy.ts';
import type { HoldReason } from '#lib/telemetry/usageEventSchema.ts';
import type { CheckOutcome } from './check/runCheck.ts';
import { foldLabel } from './check/deletedTerms.ts';
import type { CheckTerm, Finding, SavedPlace } from './check/types.ts';
import { uncoveredMatches, type SearchablePage } from './find/findMatches.ts';
import type { FindMatch, PercentBox } from './find/types.ts';
import { sharesText } from './placesLeft.ts';
import type { PageGlyph } from './pageGlyphs.ts';
import { wordsUnderBoxes } from './textLayer.ts';
import type { RedactElement, ColorMode } from './redactElements.ts';
import type { BlurStrength } from '#editor/model/blurStrength.ts';

const touches = (a: PercentBox, b: PercentBox) =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

/**
 * Shlomi, 2026-12-21: the hold is for what the person cannot see. A word left partly showing beside one of their
 * own boxes (Find boxed "Salary", the colon after it shows) is on their screen, so it does not hold and Fix it
 * leaves it; the check under the pages still lists it. A finding is dropped only when every open match of its
 * word on that page touches one of their boxes; none found is kept, so an unread page never hides a finding.
 */
function unseenOnly(outcome: CheckOutcome): CheckOutcome {
  const { original, boxes, measure } = outcome.context;
  const besideOwnBox = (term: CheckTerm, pageIndex: number) => {
    const onPage = boxes.filter((box) => box.pageIndex === pageIndex);
    if (onPage.length === 0) return false;
    const open = uncoveredMatches(original.filter((page) => page.text.pageIndex === pageIndex), term.finder, boxes, measure);
    return open.length > 0 && open.every((match) => match.boxes.some((part) => onPage.some((box) => touches(part, box))));
  };
  const results = outcome.results.map((result) => ({
    ...result,
    findings: result.findings.filter((finding) => !(finding.kind === 'visible-in-picture' && besideOwnBox(result.term, finding.pageIndex))),
  }));
  return { ...outcome, results };
}

/**
 * PDK-204 (Shlomi, 2026-12-22): a repeat in plain sight on a page does not hold the copy; the Saved message tells about
 * it. What holds is what the person cannot see: a word outside the pages (a bookmark, a file detail), one hidden in a
 * page's text, or a deletion that did not come out.
 */
export const holdsCopy = (finding: Finding): boolean => finding.kind === 'in-place' || (finding.kind === 'in-text' && finding.holds !== undefined);

/** Why the copy is held, as categories only (PDK-181): a word found, a box not solid, a page of the wrong shape, a detail left. */
export function holdReasons(checked: CheckOutcome, detailsSurvived: number): HoldReason[] {
  const { results, unsolidPages, structure } = checked;
  const reasons: HoldReason[] = [];
  if (results.some(({ findings }) => findings.some(holdsCopy))) reasons.push('word');
  if (unsolidPages.length > 0) reasons.push('box');
  if (hasStructureFinding(structure)) reasons.push('structure');
  if (detailsSurvived > 0) reasons.push('detail');
  return reasons;
}

export type SeenPlaces = readonly Pick<FindMatch, 'pageIndex' | 'start' | 'end'>[];

/**
 * PDK-186: the outcome without the repeats the note already told about while the person covered: `seen` is every place it
 * could speak of, covered, skipped or left. A page stays when any open place on it was not among them.
 */
export function withoutSeen(checked: CheckOutcome, seen: SeenPlaces): CheckOutcome {
  if (seen.length === 0) return checked;
  const { original, boxes, measure } = checked.context;
  const wasTold = (term: CheckTerm, pageIndex: number) => {
    const open = uncoveredMatches(original.filter((page) => page.text.pageIndex === pageIndex), term.finder, boxes, measure);
    return open.length > 0 && open.every((match) => seen.some((place) => sharesText(place, match)));
  };
  const results = checked.results.map((result) => ({
    ...result,
    findings: result.findings.filter((finding) => !canCover(finding) || holdsCopy(finding) || !wasTold(result.term, finding.pageIndex)),
  }));
  return { ...checked, results };
}

/** A word the saved copy still shows elsewhere, with its pages, zero-based and sorted. */
interface Repeat {
  label: string;
  pages: number[];
}

/** What the repeats tell about, by word: nothing for a held copy, whose hold already lists everything. */
function toldResults(checked: CheckOutcome, detailsSurvived: number) {
  if (holdReasons(checked, detailsSurvived).length > 0) return [];
  return unseenOnly(checked).results.map(({ term, findings }) => ({ term, findings: findings.filter(canCover) }));
}

/** PDK-185: the findings themselves, for the line that counts the rest. */
export const toldFindings = (checked: CheckOutcome, detailsSurvived: number): ReadonlySet<Finding> =>
  new Set(toldResults(checked, detailsSurvived).flatMap(({ findings }) => findings));

/** The repeats to tell about once a copy is saved. */
export function repeatsInSight(checked: CheckOutcome, detailsSurvived: number): Repeat[] {
  return toldResults(checked, detailsSurvived).flatMap(({ term, findings }) => {
    const pages = [...new Set(findings.map(({ pageIndex }) => pageIndex))].sort((a, b) => a - b);
    return pages.length > 0 ? [{ label: term.label, pages }] : [];
  });
}

const TOLD = 3;

export function repeatLines(repeats: readonly Repeat[], messages: RedactMessages = englishRedactMessages): string[] {
  const m = messages.repeats;
  const lines = repeats.slice(0, TOLD).map(({ label, pages }) => formatMessage(pages.length === 1 ? m.one : m.many, { term: label, pages: pageList(pages, messages) }));
  return repeats.length > TOLD ? [...lines, formatMessage(m.more, { count: repeats.length - TOLD })] : lines;
}

interface FixPlan {
  /** Each word to box on its page, as "Add a box over it" does. */
  cover: Array<{ term: CheckTerm; pageIndex: number }>;
  /** Each place to take out, as "Remove it" does; one place found under two words is taken out once. */
  places: SavedPlace[];
  /** Whether doing the plan answers every finding; when false the hold says what Fix it can't do. */
  complete: boolean;
}

export function fixPlan(checked: CheckOutcome, detailsSurvived: number): FixPlan {
  const outcome = unseenOnly(checked);
  const cover: FixPlan['cover'] = [];
  const placeIndexes = new Set<number>();
  let complete = outcome.unsolidPages.length === 0
    && !hasStructureFinding(outcome.structure)
    && detailsSurvived === 0;
  for (const { term, findings } of outcome.results) {
    for (const finding of findings) {
      if (canCover(finding)) cover.push({ term, pageIndex: finding.pageIndex });
      else if (canRemove(finding) && outcome.context.saved.places[finding.placeIndex]) placeIndexes.add(finding.placeIndex);
      else complete = false;
    }
  }
  const places = [...placeIndexes].map((index) => outcome.context.saved.places[index]!);
  return { cover, places, complete };
}

const SHOWN = 4;

/** The hold's list: what is wrong with the whole file first, then each word where it was found; the rest counted. */
export function holdLines(checked: CheckOutcome, detailsSurvived: readonly string[], messages: RedactMessages = englishRedactMessages): { lines: string[]; more: number } {
  const outcome = unseenOnly(checked);
  const all = [
    unsolidNote(outcome.unsolidPages, messages),
    ...structureNotes(outcome.structure, messages),
    detailsSurvived.length > 0 ? detailsSurvivedText(detailsSurvived.join(', '), messages) : null,
    // What holds the copy leads; the words in plain sight follow.
    ...[true, false].flatMap((holds) => outcome.results.flatMap(({ term, findings }) => findings.filter((finding) => holdsCopy(finding) === holds)
      .map((finding) => formatMessage(messages.hold.termLine, { term: term.label, finding: findingText(finding, messages) })))),
  ].filter((line): line is string => line !== null);
  return { lines: all.slice(0, SHOWN), more: Math.max(0, all.length - SHOWN) };
}

const COVERING = new Set(['blur', 'blackout', 'whiteout', 'blurStroke', 'whiteoutStroke']);

/**
 * Which of the person's marks covered each phrase, keyed by the phrase as the check labels it: the words a
 * mark touches, read the way the check's covered terms read them (`coveredTerms`), the first mark in page order
 * owning a phrase two cover. Fix it covers a repeat the way the person covered the original. Delete marks own
 * no phrase here: a Delete is a piece of the file, not a rectangle.
 */
export function markOwners<M extends PercentBox & { pageIndex: number; type: string }>(pages: readonly SearchablePage[], marks: readonly M[]): Map<string, M> {
  const owners = new Map<string, M>();
  for (const page of pages) {
    if (!page.glyphs) continue;
    const onPage = marks.filter((mark) => mark.pageIndex === page.text.pageIndex && COVERING.has(mark.type));
    if (onPage.length === 0) continue;
    wordsUnderBoxes(page.glyphs as PageGlyph[], page.geometry, onPage).forEach((words, index) => {
      const phrase = words.join(' ');
      if (phrase && !owners.has(phrase)) owners.set(phrase, onPage[index]!);
    });
  }
  return owners;
}

/** How Fix it covers a repeat: the kind of mark, with the strength or colour that made it. */
export type CoverStyle =
  | { type: 'blur'; strength?: BlurStrength }
  | { type: 'blackout'; color: string }
  | { type: 'whiteout'; color?: string; colorMode?: ColorMode };

/** The cover a mark makes, a stroke as the box of its kind; null for a Delete, which covers nothing. */
export function coverStyleOf(mark: RedactElement): CoverStyle | null {
  switch (mark.type) {
    case 'blur': case 'blurStroke':
      return mark.strength === undefined ? { type: 'blur' } : { type: 'blur', strength: mark.strength };
    case 'blackout':
      return { type: 'blackout', color: mark.color ?? '#000000' };
    case 'whiteout':
      return mark.colorMode === undefined ? { type: 'whiteout', color: mark.color ?? '#ffffff' } : { type: 'whiteout', color: mark.color ?? '#ffffff', colorMode: mark.colorMode };
    case 'whiteoutStroke':
      return { type: 'whiteout', color: mark.color ?? '#ffffff' };
    default:
      return null;
  }
}

/**
 * Shlomi, 2026-12-21: a repeat of something the person removed with Delete is deleted the same way where the file
 * stores it as its own piece (the same text, spacing and case aside), so the page keeps its text. One inside a
 * longer line, or whose piece is already marked, is pointed at for the person to delete or cover. A covered word
 * goes to the boxes (`boxed`).
 */
export function deleteRepeats<P extends { id: string; pageIndex: number; kind: string; preview?: string }>(
  cover: ReadonlyArray<{ term: CheckTerm; pageIndex: number }>,
  pieces: readonly P[],
  marked: ReadonlySet<string>,
): { pieces: P[]; pointAt: Array<{ label: string; pageIndex: number }>; boxed: Array<{ term: CheckTerm; pageIndex: number }> } {
  const chosen = new Map<string, P>();
  const pointAt: Array<{ label: string; pageIndex: number }> = [];
  const boxed: Array<{ term: CheckTerm; pageIndex: number }> = [];
  for (const entry of cover) {
    if (entry.term.source !== 'deleted') { boxed.push(entry); continue; }
    const want = foldLabel(entry.term.label);
    const own = pieces.filter((piece) => piece.pageIndex === entry.pageIndex && piece.kind !== 'image'
      && !marked.has(piece.id) && foldLabel(piece.preview ?? '') === want);
    if (own.length === 0) pointAt.push({ label: entry.term.label, pageIndex: entry.pageIndex });
    for (const piece of own) chosen.set(piece.id, piece);
  }
  return { pieces: [...chosen.values()], pointAt, boxed };
}

/** The hold's note for the Delete repeats Fix it leaves, one per word with its pages. */
export function pointAtLines(pointAt: ReadonlyArray<{ label: string; pageIndex: number }>, messages: RedactMessages = englishRedactMessages): string[] {
  const pagesOf = new Map<string, number[]>();
  for (const { label, pageIndex } of pointAt) pagesOf.set(label, [...(pagesOf.get(label) ?? []), pageIndex]);
  return [...pagesOf].map(([term, pages]) => {
    const sorted = [...new Set(pages)].sort((a, b) => a - b);
    return formatMessage(sorted.length === 1 ? messages.hold.pointAtOne : messages.hold.pointAtMany, { term, pages: pageList(sorted, messages) });
  });
}
