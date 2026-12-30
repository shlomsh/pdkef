import type { MarkBand, StayBand } from '#lib/telemetry/usageEventSchema.ts';
import type { RedactState } from '../state/redactState.ts';

export const EMPTIED = ['undo', 'delete', 'clear_page'] as const;
type Emptied = (typeof EMPTIED)[number];

/** What a document left with every mark taken back says of it, all three or none. */
export interface TakenBack {
  /** How the last mark went. */
  emptied: Emptied;
  /** The most placed at one time. */
  had: MarkBand;
  /** The time in view since the last one went. */
  empty_for: StayBand;
}

type Edits = Pick<RedactState['edits'], 'elements' | 'history'>;

/** How the last mark went, between two states of one file; null when it did not just go. An undo adds no step to the history, a removal does: told by the step itself, as a restored one can share a new one's id. Pure. */
export function emptiedBy(before: Edits, after: Edits): Emptied | null {
  if (!before.elements.length || after.elements.length) return null;
  const [newest] = after.history.past;
  if (!newest || before.history.past.includes(newest)) return 'undo';
  return newest.type === 'CLEAR_PAGE' ? 'clear_page' : 'delete';
}
