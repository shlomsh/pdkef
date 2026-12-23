/**
 * A word that is only in the file's own details (title, author, subject, keywords, metadata) does not ask the person:
 * Redact makes the copy again without those details. Pure: decides from the check's outcome, changes nothing.
 */
import { canRemove } from './check/checkCopy.ts';
import type { CheckOutcome } from './check/runCheck.ts';
import type { PlaceKind, SavedPlace } from './check/types.ts';
import { holdReasons } from './checkHold.ts';

const DETAILS: ReadonlySet<PlaceKind> = new Set(['title', 'author', 'subject', 'keywords', 'metadata']);

/** The details to take out, or null when anything else is undecided (or nothing is). Takes what `undecided` (checkHold.ts) leaves. */
export function detailsToClean(outcome: CheckOutcome, detailsSurvived: number): SavedPlace[] | null {
  const reasons = holdReasons(outcome, detailsSurvived);
  if (reasons.length !== 1 || reasons[0] !== 'word') return null;
  const indexes = new Set<number>();
  for (const finding of outcome.results.flatMap(({ findings }) => findings)) {
    if (finding.kind !== 'in-place' || !DETAILS.has(finding.place) || !canRemove(finding)) return null;
    indexes.add(finding.placeIndex);
  }
  const places = [...indexes].map((index) => outcome.context.saved.places[index]);
  return places.every((place): place is SavedPlace => place !== undefined) ? places : null;
}

/** Which line says it: the title alone (the metadata may keep the same title), else the details. */
export function cleanedKind(places: readonly SavedPlace[]): 'title' | 'details' {
  const titled = places.some(({ kind }) => kind === 'title');
  return titled && places.every(({ kind }) => kind === 'title' || kind === 'metadata') ? 'title' : 'details';
}
