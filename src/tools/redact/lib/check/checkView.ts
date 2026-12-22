/**
 * What the saved-file check shows, decided in one pure place: whether it opens
 * on its own, which summary lines lead it, and which term rows it lists. The
 * component only renders this.
 */
import { englishRedactMessages, type RedactMessages } from '../../messages.ts';
import { hasStructureFinding, picturePagesNote } from './checkCopy.ts';
import type { CheckOutcome } from './runCheck.ts';
import type { SavedStructure, TermResult } from './types.ts';

export interface CheckView {
  /** Open the check: something needs the person (a finding, an unsolid box, a file of the wrong shape, a surviving detail, a removal note). */
  expanded: boolean;
  /** The sentence for a check that found nothing, first of `lines`; null when something was found or no page has text to search. */
  nothingFound: string | null;
  /** One-line summaries shown above the disclosure, in order. */
  lines: string[];
  /** Term results to list. Rows with no finding are dropped when every saved page is a picture. */
  rows: TermResult[];
}

/** @testSeam The rule on plain values; the app goes through `outcomeView`. */
export function checkView(input: {
  results: TermResult[];
  typed: TermResult[];
  pageCount: number;
  picturePages: number[];
  unsolidPages: number[];
  structure: SavedStructure;
  detailsSurvived: number;
  hasNote: boolean;
}, messages: RedactMessages = englishRedactMessages): CheckView {
  const { results, typed, pageCount, picturePages, unsolidPages, structure, detailsSurvived, hasNote } = input;
  const found = (list: TermResult[]) => list.some(({ findings }) => findings.length > 0);
  const expanded = found(results) || found(typed) || unsolidPages.length > 0 || hasStructureFinding(structure) || detailsSurvived > 0 || hasNote;
  const allPictures = pageCount > 0 && picturePages.length >= pageCount;
  const hasText = !allPictures;

  let nothingFound: string | null = null;
  if (hasText && results.length > 0 && !expanded) nothingFound = messages.check.allClear;
  else if (hasText && results.length === 0) nothingFound = messages.check.nothingCoveredShort;
  const lines = [nothingFound, picturePagesNote(picturePages, messages)].filter((line): line is string => line !== null);

  const rows = [...results.filter(({ findings }) => !allPictures || findings.length > 0), ...typed];
  return { expanded, nothingFound, lines, rows };
}

/** The view of a finished check, read from its outcome in one place for the check and for the Saved message (PDK-185). */
export function outcomeView(
  { results, unsolidPages, structure, context: { saved, original } }: CheckOutcome,
  { typed = [], detailsSurvived, hasNote = false }: { typed?: TermResult[]; detailsSurvived: number; hasNote?: boolean },
  messages: RedactMessages = englishRedactMessages,
): CheckView {
  return checkView({
    results, typed, pageCount: saved.pages?.length || original.length, picturePages: saved.picturePages, unsolidPages, structure, detailsSurvived, hasNote,
  }, messages);
}
