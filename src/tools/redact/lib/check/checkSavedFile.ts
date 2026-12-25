/**
 * RED-17: follows each term from the original document to the saved file.
 * Pure; no DOM, no pdf.js import. See `types.ts` for the contract.
 */
import { rangesIn, uncoveredMatches } from '../find/findMatches.ts';
import type { MeasureText } from '../find/matchBoxes.ts';
import type { CheckBox, CheckTerm, Finding, SavedFile, TermResult } from './types.ts';
import type { SearchablePage } from '../find/findMatches.ts';

export interface CheckSavedFileInput {
  terms: CheckTerm[];
  /** The original document's pages, as Find reads them. */
  original: SearchablePage[];
  /** Every box drawn, any type. */
  boxes: CheckBox[];
  saved: SavedFile;
  /** Find's text measurement, so match positions agree with Find's. */
  measure?: MeasureText;
}

/** One finding per term, following it from the original into the saved file. */
export function checkSavedFile(input: CheckSavedFileInput): TermResult[] {
  const { terms, original, boxes, saved, measure } = input;
  const pictured = original.filter((page) => saved.picturePages.includes(page.text.pageIndex));

  return terms.map((term) => {
    type PageFinding = { kind: 'visible-in-picture' | 'in-text'; pageIndex: number };
    const pageFindings: PageFinding[] = [];
    const seen = new Set<string>();

    const addPageFinding = (kind: PageFinding['kind'], pageIndex: number): void => {
      const key = `${kind}:${pageIndex}`;
      if (seen.has(key)) return;
      seen.add(key);
      pageFindings.push({ kind, pageIndex });
    };

    // 1. Visible in a picture: an uncovered original match on a page the
    // saved file kept only as a picture, so text search can't see it.
    for (const match of uncoveredMatches(pictured, term.finder, boxes, measure)) {
      addPageFinding('visible-in-picture', match.pageIndex);
    }

    // 2. Still in the saved file's own text. A page already reported as
    // visible in its picture isn't reported again: a picture page carries no
    // text at all today, but an unrelated page that keeps real vector text
    // can still match here, and both lines would otherwise point at the same
    // uncovered match.
    for (const page of saved.pages) {
      if (seen.has(`visible-in-picture:${page.text.pageIndex}`)) continue;
      if (rangesIn(page.text, term.finder).length > 0) {
        addPageFinding('in-text', page.text.pageIndex);
      }
    }

    // Page findings sort by page, visible-in-picture before in-text on the
    // same page; place findings come after, in the order they were saved.
    pageFindings.sort((a, b) => {
      if (a.pageIndex !== b.pageIndex) return a.pageIndex - b.pageIndex;
      if (a.kind === b.kind) return 0;
      return a.kind === 'visible-in-picture' ? -1 : 1;
    });

    const findings: Finding[] = [...pageFindings];

    // 3. In a place outside page text (a field, a comment, metadata, ...).
    // One finding per place, never merged: each is a separate thing to remove.
    saved.places.forEach((place, placeIndex) => {
      if (term.finder(place.text).length === 0) return;
      findings.push({
        kind: 'in-place',
        place: place.kind,
        pageIndex: place.pageIndex,
        text: place.text,
        placeIndex,
        ...(place.removable === false ? { removable: false } : {}),
      });
    });

    return { term, findings };
  });
}
