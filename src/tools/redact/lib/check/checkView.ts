/**
 * What the saved-file check shows, decided in one pure place: whether it opens
 * on its own, which summary lines lead it, and which term rows it lists. The
 * component only renders this.
 */
import { englishRedactMessages, type RedactMessages } from '../../messages.ts';
import { picturePagesNote } from './checkCopy.ts';
import type { SavedStructure, TermResult } from './types.ts';

export interface CheckView {
  /** Open the check: something needs the person (a finding, an unsolid box, a file of the wrong shape, a surviving detail, a removal note). */
  expanded: boolean;
  /** One-line summaries shown above the disclosure, in order. */
  lines: string[];
  /** Term results to list. Rows with no finding are dropped when every saved page is a picture. */
  rows: TermResult[];
}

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
  const expanded = found(results) || found(typed) || unsolidPages.length > 0 || structure.hiddenPages > 0 || structure.notOnlyPicture.length > 0 || detailsSurvived > 0 || hasNote;
  const allPictures = pageCount > 0 && picturePages.length >= pageCount;
  const hasText = !allPictures;

  const lines: string[] = [];
  if (hasText && results.length > 0 && !expanded) lines.push(messages.check.allClear);
  else if (hasText && results.length === 0) lines.push(messages.check.nothingCoveredShort);
  const pictures = picturePagesNote(picturePages, messages);
  if (pictures) lines.push(pictures);

  const rows = [...results.filter(({ findings }) => !allPictures || findings.length > 0), ...typed];
  return { expanded, lines, rows };
}
