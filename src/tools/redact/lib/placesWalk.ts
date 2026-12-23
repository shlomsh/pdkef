/**
 * PDK-227: going through the other places a covered phrase is, from the note under the box. Pure: which place the note
 * is at, where it goes next, and which of the island's actions end it.
 */
export interface PlacesWalk {
  /** The box the person drew: the words are read from under it, and its look is the one copied. */
  markId: string;
  /** The box is just drawn: the note says where else the words are. Picked up at a box later, it says which place that is. */
  offering: boolean;
  /** The place the note is at; null at the box itself, where the person came on their own. */
  currentId: string | null;
  /** Left as they are. Kept when the note is closed and picked up again. */
  skipped: readonly string[];
  /** Gone through once; from here Next goes round every place, to look again. */
  checking: boolean;
  /** No place is left to decide on, so a click on the page takes the note away. Until then it stays. */
  settled: boolean;
  /** Asked for again from outside the note: a new object each time, so the same place counts too. */
  summons?: object;
}

export type PlacesWalkAction =
  | { type: 'PLACES_OFFERED'; markId: string }
  | { type: 'PLACES_RESUMED'; markId: string }
  | { type: 'PLACES_SETTLED'; settled: boolean }
  | { type: 'PLACE_REACHED'; id: string; skipped?: string; checking?: boolean; summons?: object }
  /** `at`: the boxes the person closed it at. */
  | { type: 'PLACES_CLOSED'; at?: readonly string[] };

/** The other things a person does next. Each says they moved on, so the note goes. */
const MOVED_ON = new Set(['PLACES_CLOSED', 'FILE_INITIALIZED', 'TOOL_ARMED', 'DRAW_STARTED', 'ESCAPED', 'EXPORT_STARTED', 'SAVE_ASKED']);

const walkFrom = (markId: string, offering: boolean, skipped: readonly string[]): PlacesWalk => ({ markId, offering, currentId: null, skipped, checking: false, settled: false });

type WalkedAction = PlacesWalkAction | { type: 'BOX_SELECTED'; id: string } | { type: string };

/** The boxes the note was closed at. Selecting one is then about the box alone, until the places are asked for from outside. */
export function quietAfter(quiet: readonly string[], action: WalkedAction): readonly string[] {
  if (action.type === 'PLACES_CLOSED' && 'at' in action && action.at) return [...quiet, ...action.at];
  const isAsked = action.type === 'FILE_INITIALIZED' || (action.type === 'PLACE_REACHED' && 'summons' in action && action.summons !== undefined);
  return isAsked && quiet.length > 0 ? [] : quiet;
}

/** The walk after one of the island's actions: gone too once the drawn box is. */
export function placesAfter(walk: PlacesWalk | null, action: WalkedAction, elements: readonly { id: string }[], skippedBefore: readonly string[] = [], quiet: readonly string[] = []): PlacesWalk | null {
  if ((action.type === 'PLACES_OFFERED' || action.type === 'PLACES_RESUMED') && 'markId' in action) {
    return action.type === 'PLACES_OFFERED' ? walkFrom(action.markId, true, []) : walkFrom(action.markId, false, walk?.skipped ?? skippedBefore);
  }
  // Selecting a box picks it up again there. With the note open, usePlaces knows whether the box is the one it is at.
  const has = (markId: string) => elements.some(({ id }) => id === markId);
  if (walk === null) {
    const picksUp = action.type === 'BOX_SELECTED' && 'id' in action && has(action.id) && !quiet.includes(action.id);
    return picksUp ? walkFrom(action.id, false, skippedBefore) : null;
  }
  if (MOVED_ON.has(action.type) || (walk.settled && action.type === 'SELECTION_CLEARED') || !has(walk.markId)) return null;
  if (action.type === 'PLACES_SETTLED' && 'settled' in action) return { ...walk, settled: action.settled };
  if (action.type !== 'PLACE_REACHED' || !('id' in action)) return walk;
  const skipped = action.skipped === undefined ? walk.skipped : [...walk.skipped, action.skipped];
  return { ...walk, offering: false, currentId: action.id, skipped, checking: action.checking ?? walk.checking, ...(action.summons && { summons: action.summons }) };
}

export interface WalkedPlaces {
  /** Every place in page then reading order, the drawn box's own included. */
  places: readonly { id: string; pageIndex: number }[];
  ownId: string;
  /** The places a box hides or settles (settledPlaces.ts). The own place is one only when the drawn box hides all of its words, or was sized by hand. */
  coveredIds: ReadonlySet<string>;
  walk: PlacesWalk;
}

/** The places still to decide on: never the own one, which the person has already dealt with. */
export function waitingPlaces({ places, ownId, coveredIds, walk }: WalkedPlaces) {
  return places.filter(({ id }) => id !== ownId && !coveredIds.has(id) && !walk.skipped.includes(id));
}

/** Nothing is left to decide on. Looking again, everything has been. */
export const isSettled = (walked: WalkedPlaces) => walked.walk.checking || waitingPlaces(walked).length === 0;

/** Where Show me, Skip and Next go: the next place still waiting, or the next place of all when looking again. */
export function nextStop(walked: WalkedPlaces, leaving?: string): string | null {
  const { places, ownId, walk } = walked;
  const at = places.findIndex(({ id }) => id === (walk.currentId ?? ownId));
  const ahead = [...places.slice(at + 1), ...places.slice(0, Math.max(0, at))];
  const waiting = new Set(waitingPlaces(walked).map(({ id }) => id));
  return ahead.find(({ id }) => id !== leaving && (walk.checking || waiting.has(id)))?.id ?? null;
}
