/**
 * PDK-233: where a save is, one step at a time: made, checked before it leaves the page, held when the check found
 * something, saved. Every part that shows a save reads this one step, so no two of them can disagree. Pure.
 */

import type { RedactHandoffTarget } from '#lib/app/toolIds.ts';
import type { UnreadParts } from './check/types.ts';

/** What the person asked for. */
export type HeldAction = 'download' | 'share' | 'handoff';

/** Why the check of a copy could not run, when the person is told: it failed, or PDkef was updated while the page was open. */
export type UncheckedReason = 'failed' | 'updated';

export interface SavedExport {
  blob: Blob;
  name: string;
  /** Redact took file details that had the covered words out of this copy by itself (cleanDetails.ts). */
  cleaned?: 'title' | 'details';
  /** PDK-251: what the check could not read of this copy, set once it is let go. */
  unread?: UnreadParts;
  /** Set, like `unread`, once a copy the check could not run on is let go. */
  unchecked?: UncheckedReason;
  /** Set, like `unread`, on a copy let go with words left in it, which a note beside it tells. */
  wordsLeft?: true;
}

export type SaveStep =
  /** Nothing made for the document as it is. */
  | { at: 'idle' }
  | { at: 'making' }
  | { at: 'checking'; copy: SavedExport }
  /** The check found something: the copy waits for the person's answer. */
  | { at: 'held'; copy: SavedExport; action: HeldAction }
  /** `anyway`: what a copy the check had stopped, or found words left in, was let go for. Any other use of it makes and checks a new one.
   * `waitsFor`: the tool it was made for, when the person has something to read before going there. */
  | { at: 'saved'; copy: SavedExport; anyway: HeldAction | null; waitsFor?: RedactHandoffTarget }
  /** The document changed while a copy was being made or checked. */
  | { at: 'cancelled' }
  /** The person can try again; `detail` is empty where something else on screen says what happened. */
  | { at: 'failed'; detail: string }
  /** pdf-lib cannot read this PDF: what to do again, as pictures, once the person agrees. */
  | { at: 'pictures'; action: 'download' | 'share' };

export type SaveAction =
  | { type: 'EXPORT_STARTED'; announcement: string }
  /** The copy is made, and its check starts. */
  | { type: 'EXPORT_MADE'; copy: SavedExport }
  | { type: 'EXPORT_HELD'; copy: SavedExport; action: HeldAction; announcement: string }
  /** The person chose a fix, or to leave it: that copy goes nowhere. */
  | { type: 'EXPORT_HOLD_RELEASED' }
  /** The copy left the page, or is ready for whoever asked for it. `wordsLeft`: it has words left in it, so this is what may be said about it, and what it was let go for. */
  | { type: 'EXPORT_DELIVERED'; wordsLeft?: { copy: SavedExport; anyway: HeldAction }; announcement: string }
  /** The person closed the sheet the copy was to be saved through (PDK-200): a copy saved before stays saved. */
  | { type: 'EXPORT_DECLINED'; announcement: string }
  | { type: 'HANDOFF_WAITS'; tool: RedactHandoffTarget; announcement: string }
  | { type: 'EXPORT_FAILED'; detail: string; announcement: string }
  | { type: 'EXPORT_ERROR_CLEARED' }
  /** The document, or the name to save it under, is not the one the last copy was made from. Announced only when that stopped a save. */
  | { type: 'EXPORT_OUTDATED'; announcement: string }
  | { type: 'EXPORT_PICTURES_OFFERED'; action: 'download' | 'share'; announcement: string }
  | { type: 'EXPORT_PICTURES_DECLINED' };

export const NOTHING_SAVED: SaveStep = { at: 'idle' };

/** Made or checked right now: the pages wait. */
export const isSaving = ({ at }: SaveStep) => at === 'making' || at === 'checking';

/** The copy of the document as it is, from the moment it is made. */
export const copyOf = (step: SaveStep): SavedExport | null => ('copy' in step ? step.copy : null);

const leave = (step: SaveStep, at: SaveStep['at']) => (step.at === at ? NOTHING_SAVED : step);

export function saveAfter(step: SaveStep, action: SaveAction): SaveStep {
  switch (action.type) {
    case 'EXPORT_STARTED':
      return { at: 'making' };
    case 'EXPORT_MADE':
      return { at: 'checking', copy: action.copy };
    case 'EXPORT_HELD':
      return { at: 'held', copy: action.copy, action: action.action };
    case 'EXPORT_HOLD_RELEASED':
      return leave(step, 'held');
    case 'EXPORT_DELIVERED':
      if (step.at === 'checking') return { at: 'saved', copy: step.copy, anyway: null, ...action.wordsLeft };
      return step.at === 'held' ? { at: 'saved', copy: step.copy, anyway: step.action } : step;
    case 'EXPORT_DECLINED':
      return step.at === 'saved' ? step : NOTHING_SAVED;
    case 'HANDOFF_WAITS':
      return step.at === 'saved' ? { ...step, waitsFor: action.tool } : step;
    case 'EXPORT_FAILED':
      return { at: 'failed', detail: action.detail };
    case 'EXPORT_ERROR_CLEARED':
      return leave(step, 'failed');
    case 'EXPORT_OUTDATED':
      if (isSaving(step)) return { at: 'cancelled' };
      return copyOf(step) ? NOTHING_SAVED : step;
    case 'EXPORT_PICTURES_OFFERED':
      return { at: 'pictures', action: action.action };
    case 'EXPORT_PICTURES_DECLINED':
      return leave(step, 'pictures');
  }
}
