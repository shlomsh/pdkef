import { formatMessage } from '#lib/text/formatMessage.ts';
import type { RedactMessages } from '../messages.ts';
import { pageList } from './check/checkCopy.ts';
import { waitingPlaces, type WalkedPlaces } from './placesWalk.ts';

export type PlacesAction = 'show' | 'coverAll' | 'repeat' | 'cover' | 'skip' | 'next' | 'undo' | 'peek' | 'back';
interface NoteAction { id: PlacesAction; label: string; primary?: true }
export interface PlacesNoteView { text: string; actions: NoteAction[] }
interface PlacesNoteInput extends WalkedPlaces {
  /** The words sit in the same spot on every page: a header, a footer, a stamp. */
  everyPage: boolean;
  /** The last thing done was a cover from this note. */
  canUndo: boolean;
  /** The name of the tool the box was drawn with: the buttons that do the same elsewhere carry it. */
  tool: string;
  /** After a deletion: the places where the phrase is a piece of its own. Elsewhere the longer line it is in goes with it. */
  alone?: ReadonlySet<string>;
}

/** How the note is put away. With places waiting that leaves them as they are, so it says so; an x only once closing is all it can mean. */
export type NoteEnding = { skips: string } | 'close' | null;

export function noteEnding(walked: WalkedPlaces, { places: m }: RedactMessages): NoteEnding {
  const waiting = waitingPlaces(walked);
  if (waiting.length === 0) return 'close';
  if (waiting.length > 1) return { skips: m.skipAll };
  // At the last one Skip is there already.
  return waiting[0]!.id === walked.walk.currentId ? null : { skips: m.skip };
}

/** What the note says and offers; null when there is nothing to say. */
export function placesNoteView(input: PlacesNoteInput, messages: RedactMessages): PlacesNoteView | null {
  if (input.places.length < 2) return null;
  const open = waitingPlaces(input);
  return input.walk.offering && open.length > 0 ? offer(input, open, messages) : stop(input, input.walk.currentId ?? input.ownId, messages);
}

function allLabel(count: number, tool: string, m: RedactMessages['places']): string {
  return count === 1 ? tool : formatMessage(count === 2 ? m.both : m.all, { tool, count });
}

/** All of them at once, only where nothing but the phrase goes: a longer line is looked at first. */
const allAtOnce = ({ alone }: PlacesNoteInput, open: WalkedPlaces['places']) => !alone || open.every(({ id }) => alone.has(id));

function offer(input: PlacesNoteInput, open: WalkedPlaces['places'], messages: RedactMessages): PlacesNoteView {
  const m = messages.places;
  // A repeat copies the box as it is, so only one that hides its own words.
  if (input.everyPage && !input.alone && input.coveredIds.has(input.ownId)) {
    return { text: m.everyPage, actions: [{ id: 'repeat', label: allLabel(open.length, input.tool, m), primary: true }, { id: 'show', label: m.showMe }] };
  }
  const deletedEveryPage = input.everyPage && Boolean(input.alone);
  // With more places than this to look at, they are shown first; all at once waits at the first stop (`stop`).
  const offersAll = (deletedEveryPage || open.length <= 3) && allAtOnce(input, open);
  return {
    text: deletedEveryPage ? m.everyPage : whereText(input, open, messages),
    actions: [
      { id: 'show', label: m.showMe, primary: true },
      ...(offersAll ? [{ id: 'coverAll' as const, label: allLabel(open.length, input.tool, m) }] : []),
    ],
  };
}

/** Names pages only when each listed page holds exactly one place and none is the person's own page. */
function whereText({ places, ownId }: PlacesNoteInput, open: WalkedPlaces['places'], messages: RedactMessages): string {
  const m = messages.places;
  const ownPage = places.find((place) => place.id === ownId)?.pageIndex;
  const pages = [...new Set(open.map((place) => place.pageIndex))].sort((a, b) => a - b);
  const nameable = pages.length === open.length && pages.length <= 3 && ownPage !== undefined && !pages.includes(ownPage);
  if (nameable) return formatMessage(pages.length === 1 ? m.onPage : m.onPages, { page: pages[0]! + 1, pages: pageList(pages, messages) });
  return open.length === 1 ? m.inOnePlace : formatMessage(m.inPlaces, { count: open.length });
}

function stop(input: PlacesNoteInput, currentId: string, messages: RedactMessages): PlacesNoteView | null {
  const { places, ownId, coveredIds, skippedIds, walk, canUndo, tool, alone } = input;
  const m = messages.places;
  const done = alone ? m.deleted : m.covered;
  const index = places.findIndex((place) => place.id === currentId);
  if (index < 0) return null;
  const waiting = waitingPlaces(input);
  const total = places.length;
  const next: NoteAction = { id: 'next', label: m.next, primary: true };
  const cover: NoteAction = { id: 'cover', label: tool, primary: true };
  const here: NoteAction[] = coveredIds.has(currentId)
    ? [{ id: 'peek', label: messages.peek }, ...(canUndo ? [{ id: 'undo' as const, label: m.undo }] : [])]
    : [];

  const covered = places.filter(({ id }) => coveredIds.has(id)).length;
  // Picked up at a box with some left as they are, it says where that box is in the round, not how the round ended.
  const pickedUp = walk.currentId === null && !walk.offering && covered < total && coveredIds.has(ownId);
  if (waiting.length === 0 && !walk.checking && !pickedUp) {
    const ownPage = places.find((place) => place.id === ownId)?.pageIndex ?? 0;
    const onward: NoteAction = currentId !== ownId ? { id: 'back', label: formatMessage(m.backToPage, { page: ownPage + 1 }), primary: true }
      : coveredIds.has(ownId) ? next : cover;
    return {
      text: covered < total ? formatMessage(done.some, { n: covered, total }) : total === 2 ? done.both : formatMessage(done.all, { total }),
      actions: [onward, ...here],
    };
  }
  if (coveredIds.has(currentId)) return { text: formatMessage(done.position, { n: index + 1, total }), actions: [next, ...here] };
  if (skippedIds.has(currentId)) return { text: formatMessage(m.positionSkipped, { n: index + 1, total }), actions: [cover, { id: 'next', label: m.next }] };
  return {
    text: formatMessage(alone && !alone.has(currentId) ? m.positionInLine : m.position, { n: index + 1, total }),
    actions: [
      cover,
      { id: 'skip', label: m.skip },
      ...(waiting.length > 1 && allAtOnce(input, waiting) ? [{ id: 'coverAll' as const, label: allLabel(waiting.length, tool, m) }] : []),
    ],
  };
}

/** PDK-186: how many places are left, over everything covered (placesLeft.ts). */
const placesLeftText = (count: number, { places }: RedactMessages) => (count === 1 ? places.leftOne : formatMessage(places.leftMany, { count }));

/** What Download says about them. */
export const placesLeftBadge = (count: number | undefined, t: RedactMessages) => (count ? { badge: formatMessage(t.places.left, { count }), badgeDescription: placesLeftText(count, t) } : {});
