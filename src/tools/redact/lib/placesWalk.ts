/**
 * PDK-227: going through the other places a covered phrase is, from the note under the box. Pure: which place the note
 * is at, where it goes next, and which of the island's actions end it.
 */
export interface PlacesWalk {
  /** The box the person drew: the words are read from under it, and its look is the one copied. */
  markId: string;
  /** The place the note is at; null while it only offers, under the drawn box. */
  currentId: string | null;
  skipped: readonly string[];
  /** Gone through once; from here Next goes round every place, to look again. */
  checking: boolean;
}

export type PlacesWalkAction =
  | { type: 'PLACES_OFFERED'; markId: string }
  | { type: 'PLACE_REACHED'; id: string; skipped?: string; checking?: boolean }
  | { type: 'PLACES_CLOSED' };

/** The other things a person does next. Each says they moved on, so the note goes. */
const MOVED_ON = new Set(['PLACES_CLOSED', 'FILE_INITIALIZED', 'TOOL_ARMED', 'DRAW_STARTED', 'SELECTION_CLEARED', 'ESCAPED', 'EXPORT_STARTED']);

/** The walk after one of the island's actions: gone too once the drawn box is. */
export function placesAfter(walk: PlacesWalk | null, action: { type: string } | PlacesWalkAction, elements: readonly { id: string }[]): PlacesWalk | null {
  if (action.type === 'PLACES_OFFERED' && 'markId' in action) return { markId: action.markId, currentId: null, skipped: [], checking: false };
  if (walk === null || MOVED_ON.has(action.type) || !elements.some(({ id }) => id === walk.markId)) return null;
  if (action.type !== 'PLACE_REACHED' || !('id' in action)) return walk;
  const checking = action.checking ?? walk.checking;
  const skipped = checking ? [] : action.skipped === undefined ? walk.skipped : [...walk.skipped, action.skipped];
  return { ...walk, currentId: action.id, skipped, checking };
}

export interface WalkedPlaces {
  /** Every place in page then reading order, the drawn box's own included. */
  places: readonly { id: string; pageIndex: number }[];
  ownId: string;
  /** The places a box hides. The own place is one only when the drawn box hides all of its words. */
  coveredIds: ReadonlySet<string>;
  walk: PlacesWalk;
}

/** The places still to decide on: never the own one, which the person has already dealt with. */
export function waitingPlaces({ places, ownId, coveredIds, walk }: WalkedPlaces) {
  return places.filter(({ id }) => id !== ownId && !coveredIds.has(id) && !walk.skipped.includes(id));
}

/** Where Show me, Skip and Next go: the next place still waiting, or the next place of all when looking again. */
export function nextStop(walked: WalkedPlaces, leaving?: string): string | null {
  const { places, ownId, walk } = walked;
  const at = places.findIndex(({ id }) => id === (walk.currentId ?? ownId));
  const ahead = [...places.slice(at + 1), ...places.slice(0, Math.max(0, at))];
  const waiting = new Set(waitingPlaces(walked).map(({ id }) => id));
  return ahead.find(({ id }) => id !== leaving && (walk.checking || waiting.has(id)))?.id ?? null;
}
