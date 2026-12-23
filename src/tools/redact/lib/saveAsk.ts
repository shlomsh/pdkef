/**
 * PDK-186: the one question a save can ask before it goes ahead: words the person covered are still elsewhere. Pure:
 * when it goes away, and what it says about a copy the check found something hidden in. Advice only: the way on is
 * always there, and pressing it is the answer.
 */
import { formatMessage } from '#lib/text/formatMessage.ts';
import { englishRedactMessages, type RedactMessages } from '../messages.ts';
import type { HeldAction } from '../state/redactState.ts';
import type { CheckOutcome } from './check/runCheck.ts';
import type { Finding } from './check/types.ts';

/** Which save is waiting for the answer, and which of the two Download rows it was pressed in. */
export interface SaveAsking {
  action: HeldAction;
  at: 'toolbar' | 'page';
}

/** What a person does instead of answering. An edit is one too. */
const MOVED_ON = new Set([
  'SAVE_ASK_CLOSED', 'FILE_INITIALIZED', 'TOOL_ARMED', 'DRAW_STARTED', 'ESCAPED', 'EXPORT_STARTED',
  'BOX_SELECTED', 'PLACES_OFFERED', 'PLACES_RESUMED', 'PLACES_LET_GO',
]);

type AskedAction = { type: 'SAVE_ASKED'; asking: SaveAsking } | { type: string };

/** The question after one of the island's actions. */
export function askAfter(asking: SaveAsking | null, action: AskedAction, edited: boolean): SaveAsking | null {
  if (action.type === 'SAVE_ASKED' && 'asking' in action) return action.asking;
  return edited || MOVED_ON.has(action.type) ? null : asking;
}

export const stillInText = (count: number, { ask }: RedactMessages = englishRedactMessages) => (
  count === 1 ? ask.stillInOne : formatMessage(ask.stillInMany, { count })
);

function spotText(finding: Finding, { ask }: RedactMessages): string {
  if (finding.kind === 'visible-in-picture') return formatMessage(ask.onPage, { page: finding.pageIndex + 1 });
  if (finding.kind === 'in-text') return formatMessage(finding.holds ? ask.inText : ask.onPage, { page: finding.pageIndex + 1 });
  const place = ask.place[finding.place];
  return finding.pageIndex === undefined ? place : formatMessage(ask.placeOnPage, { place, page: finding.pageIndex + 1 });
}

/** What the fix would do, in counts: places taken out of the file, words covered and pieces deleted on their pages. */
export interface FixCounts {
  places: number;
  covers: number;
  pieces: number;
}

function helpLabel({ places, covers, pieces }: FixCounts, { ask, hold }: RedactMessages): string | null {
  const onPages = covers + pieces;
  if (places + onPages === 0) return null;
  if (places > 0 && onPages > 0) return hold.fix;
  if (places > 0) return places === 1 ? ask.removeIt : ask.removeThem;
  if (covers > 0) return onPages === 1 ? ask.coverIt : ask.coverThem;
  return pieces === 1 ? ask.deleteIt : ask.deleteThem;
}

/** The note for a copy the check stopped over words alone: where they still are, and what would take them out. */
export function heldAskView(outcome: Pick<CheckOutcome, 'results'>, fix: FixCounts, messages: RedactMessages = englishRedactMessages): { text: string; help: string | null } {
  // Two of the person's phrases in one bookmark are one place to look at.
  const spots = new Map(outcome.results.flatMap(({ findings }) => findings).map((finding) => (
    [finding.kind === 'in-place' ? `place-${finding.placeIndex}` : `page-${finding.pageIndex}`, finding]
  )));
  const [only] = spots.values();
  return { text: spots.size === 1 ? spotText(only!, messages) : stillInText(spots.size, messages), help: helpLabel(fix, messages) };
}
