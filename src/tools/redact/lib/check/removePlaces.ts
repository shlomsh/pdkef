/**
 * RED-60: replays a list of "Remove it" choices onto an open pdf-lib document,
 * so every export applies them again instead of patching one saved copy. Which
 * place each entry means comes from `placeLocator.ts`, the reading
 * `readSavedFile` shares. Pure on the document: no save and no
 * `dropUnreachable`, the caller does both once, after the last removal.
 */
import type { PDFDocument } from '@cantoo/pdf-lib';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { isSamePlace, locatePlaces } from './placeLocator.ts';
import type { SavedPlace } from './types.ts';

/** A chosen "Remove it" found no such place in the file being written, and no earlier removal or page saved as a picture took it. */
class RedactPlaceNotRemoved extends DocumentError {
  constructor(facts: { pages: number; wanted: number; missed: number; kinds: string }) {
    super('RedactPlaceNotRemoved', 'a place chosen for removal was not found', { bytes: 'unknown', ...facts });
  }
}

/** Removes the first still-present match of each place, in order, and returns
 * how many were found. A place no longer there is skipped; two identical
 * entries remove two identical places. */
export function removePlaces(doc: PDFDocument, places: readonly SavedPlace[]): number {
  let removed = 0;
  const missed: string[] = [];
  const atStart = locatePlaces(doc);
  for (const place of places) {
    // Locate afresh: an earlier removal (a bookmark with children) can take others with it.
    const found = locatePlaces(doc).find((located) => isSamePlace(located, place));
    if (!found) {
      if (!atStart.some((located) => isSamePlace(located, place)) && place.pageIndex === undefined) missed.push(place.kind);
      continue;
    }
    found.remove();
    removed += 1;
  }
  if (missed.length > 0) {
    reportError('redact', new RedactPlaceNotRemoved({ pages: doc.getPageCount(), wanted: places.length, missed: missed.length, kinds: [...new Set(missed)].join('+') }), 'place_not_removed');
  }
  return removed;
}
