/**
 * PDK-185: the one line the Saved message says about the check of the copy, right where the person pressed Download.
 * The check itself is under the last page. Pure: it reads the check's outcome and never says something is absent.
 */
import { formatMessage } from '#lib/text/formatMessage.ts';
import type { SavedFileCheckState } from '../hooks/useSavedFileCheck.ts';
import { englishRedactMessages, type RedactMessages } from '../messages.ts';
import { structureNotes } from './check/checkCopy.ts';
import { outcomeView } from './check/checkView.ts';
import { holdReasons, toldFindings, withoutSeen, type SeenPlaces } from './checkHold.ts';

export interface CheckResult {
  /** look: something is listed in the check that nothing else in the message tells. unchecked: the check did not get to say. clear: it found nothing. */
  kind: 'look' | 'unchecked' | 'clear';
  text: string;
}

/**
 * A thing to look at is one line of the check: a finding under its word, or an alarm above them (a box not solid, a
 * page of the wrong shape, a detail left). What the repeats tell (PDK-204) is left out. The person's own searches in the
 * check are theirs, not a result of this copy, so they change nothing here.
 */
export function checkResult(state: SavedFileCheckState, detailsSurvived: number, messages: RedactMessages = englishRedactMessages): CheckResult | null {
  if (state.status === 'idle') return null;
  if (state.status !== 'done') return { kind: 'unchecked', text: messages.check[state.status] };
  const { outcome } = state;
  const { rows, nothingFound } = outcomeView(outcome, { detailsSurvived }, messages);
  const told = toldFindings(outcome, detailsSurvived);
  const listed = rows.flatMap(({ findings }) => findings).filter((finding) => !told.has(finding)).length;
  const alarms = [outcome.unsolidPages.length > 0, detailsSurvived > 0].filter(Boolean).length + structureNotes(outcome.structure, messages).length;
  const count = listed + alarms;
  if (count > 0) return { kind: 'look', text: count === 1 ? messages.look.one : formatMessage(messages.look.many, { count }) };
  return nothingFound === null ? null : { kind: 'clear', text: nothingFound };
}

/**
 * Whether the Saved message says something about this copy that the person has not been asked about. A copy with a
 * reason to hold it went out only because they were asked, and chose "Download anyway" or "Share anyway". A place in `seen`
 * the note under the box told about while they covered, and the message does not say it again.
 */
export function leftToTell(state: SavedFileCheckState, detailsSurvived: number, cleaned: boolean, seen: SeenPlaces = []): boolean {
  // That Redact took file details out is said by the message alone.
  if (cleaned) return true;
  if (state.status !== 'done') return state.status !== 'idle';
  if (holdReasons(state.outcome, detailsSurvived).length > 0) return false;
  return withoutSeen(state.outcome, seen).results.some(({ findings }) => findings.length > 0);
}
