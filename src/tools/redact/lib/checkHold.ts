/**
 * PDK-179: what the saved-file check's outcome means for the download, decided in one pure place. Whether the copy
 * is held, what Fix it can do about it, and the few lines the hold shows. Reads the check's outcome; never changes it.
 */
import { formatMessage } from '#lib/text/formatMessage.ts';
import { englishRedactMessages, type RedactMessages } from '../messages.ts';
import { canCover, canRemove, detailsSurvivedText, findingText, structureNotes, unsolidNote } from './check/checkCopy.ts';
import type { CheckOutcome } from './check/runCheck.ts';
import type { CheckTerm, SavedPlace } from './check/types.ts';
import { uncoveredMatches, type SearchablePage } from './find/findMatches.ts';
import type { PercentBox } from './find/types.ts';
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

/** Held when anything checkView would open on: a word found, a box not solid, a page of the wrong shape, a detail left. */
export function needsFixing(checked: CheckOutcome, detailsSurvived: number): boolean {
  const outcome = unseenOnly(checked);
  const { results, unsolidPages, structure } = outcome;
  return results.some(({ findings }) => findings.length > 0)
    || unsolidPages.length > 0
    || structure.hiddenPages > 0
    || structure.notOnlyPicture.length > 0
    || detailsSurvived > 0;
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
    && outcome.structure.hiddenPages === 0
    && outcome.structure.notOnlyPicture.length === 0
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
    ...outcome.results.flatMap(({ term, findings }) => findings.map((finding) => formatMessage(messages.hold.termLine, { term: term.label, finding: findingText(finding, messages) }))),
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
  | { type: 'whiteout'; color: string; colorMode?: ColorMode };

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
