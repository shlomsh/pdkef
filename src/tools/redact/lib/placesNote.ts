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

function offer(input: PlacesNoteInput, open: WalkedPlaces['places'], messages: RedactMessages): PlacesNoteView {
  const m = messages.places;
  // A repeat copies the box as it is, so only one that hides its own words.
  if (input.everyPage && input.coveredIds.has(input.ownId)) {
    return { text: m.everyPage, actions: [{ id: 'repeat', label: formatMessage(m.all, { tool: input.tool, count: open.length }), primary: true }, { id: 'show', label: m.showMe }] };
  }
  return {
    text: whereText(input, open, messages),
    actions: [{ id: 'show', label: m.showMe, primary: true }, { id: 'coverAll', label: allLabel(open.length, input.tool, m) }],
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
  const { places, ownId, coveredIds, walk, canUndo, tool } = input;
  const m = messages.places;
  const index = places.findIndex((place) => place.id === currentId);
  if (index < 0) return null;
  const waiting = waitingPlaces(input);
  const total = places.length;
  const next: NoteAction = { id: 'next', label: m.next, primary: true };
  const cover: NoteAction = { id: 'cover', label: tool, primary: true };
  const here: NoteAction[] = coveredIds.has(currentId)
    ? [{ id: 'peek', label: messages.peek }, ...(canUndo ? [{ id: 'undo' as const, label: m.undo }] : [])]
    : [];

  if (waiting.length === 0 && !walk.checking) {
    const covered = places.filter(({ id }) => coveredIds.has(id)).length;
    const ownPage = places.find((place) => place.id === ownId)?.pageIndex ?? 0;
    const onward: NoteAction = currentId !== ownId ? { id: 'back', label: formatMessage(m.backToPage, { page: ownPage + 1 }), primary: true }
      : coveredIds.has(ownId) ? next : cover;
    return {
      text: covered < total ? formatMessage(m.someCovered, { n: covered, total }) : total === 2 ? m.bothCovered : formatMessage(m.allCovered, { total }),
      actions: [onward, ...here],
    };
  }
  if (coveredIds.has(currentId)) return { text: formatMessage(m.positionCovered, { n: index + 1, total }), actions: [next, ...here] };
  return {
    text: formatMessage(m.position, { n: index + 1, total }),
    actions: [
      cover,
      { id: 'skip', label: m.skip },
      ...(waiting.length > 1 ? [{ id: 'coverAll' as const, label: formatMessage(m.all, { tool, count: waiting.length }) }] : []),
    ],
  };
}
