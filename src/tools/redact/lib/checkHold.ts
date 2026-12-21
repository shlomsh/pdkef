/**
 * PDK-179: what the saved-file check's outcome means for the download, decided in one pure place. Whether the copy
 * is held, what Fix it can do about it, and the few lines the hold shows. Reads the check's outcome; never changes it.
 */
import { formatMessage } from '#lib/text/formatMessage.ts';
import { englishRedactMessages, type RedactMessages } from '../messages.ts';
import { canCover, canRemove, detailsSurvivedText, findingText, structureNotes, unsolidNote } from './check/checkCopy.ts';
import type { CheckOutcome } from './check/runCheck.ts';
import type { CheckTerm, SavedPlace } from './check/types.ts';

/** Held when anything checkView would open on: a word found, a box not solid, a page of the wrong shape, a detail left. */
export function needsFixing(outcome: CheckOutcome, detailsSurvived: number): boolean {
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

export function fixPlan(outcome: CheckOutcome, detailsSurvived: number): FixPlan {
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
export function holdLines(outcome: CheckOutcome, detailsSurvived: readonly string[], messages: RedactMessages = englishRedactMessages): { lines: string[]; more: number } {
  const all = [
    unsolidNote(outcome.unsolidPages, messages),
    ...structureNotes(outcome.structure, messages),
    detailsSurvived.length > 0 ? detailsSurvivedText(detailsSurvived.join(', '), messages) : null,
    ...outcome.results.flatMap(({ term, findings }) => findings.map((finding) => formatMessage(messages.hold.termLine, { term: term.label, finding: findingText(finding, messages) }))),
  ].filter((line): line is string => line !== null);
  return { lines: all.slice(0, SHOWN), more: Math.max(0, all.length - SHOWN) };
}
