/**
 * What a person did in Redact, said plainly: one fact for each thing done, with nothing worked out from it. Whether it means
 * "tried it", "gave up" or "was only looking" is for the query on the analytics host to say, so a new question needs no
 * new event. The fields are in docs/maintenance-telemetry.md. Never a word, a file name, a page number or a place.
 */
import type { ActionHistoryEntry } from '#editor/model/actionHistory.ts';
import type { ReviewDid } from '#shell/ReviewWindow.tsx';
import type { UnsupportedBrowser } from '#lib/app/browserSupport.ts';
import type { FileSource, MarkKind } from '#lib/telemetry/usageEventSchema.ts';
import type { CardButton, CardMoment } from '../components/DidYouKnow.tsx';
import type { LeaveReason } from '../components/WhyLeave.tsx';
import type { RedactAction, RedactState } from '../state/redactState.ts';
import type { FileButtons } from './fileButtons.ts';
import type { RedactElement } from './redactElements.ts';
import type { HeldAction } from './saveStep.ts';
import { isSaving } from './saveStep.ts';
import { usedMarks, type MarkWay } from './usedMarks.ts';

/** How a mark was made; anything else was drawn or picked on the page. */
const ADDED_BY: Record<string, 'find' | 'every_page' | 'copy'> = { FIND_AND_REDACT: 'find', REPEAT_ON_EVERY_PAGE: 'every_page', DUPLICATE_ELEMENT: 'copy', DUPLICATE_REPEAT_GROUP: 'copy' };
/** What was removed at once; anything else is one mark. */
const REMOVED_AS: Record<string, 'every_page' | 'find' | 'other_pages' | 'page'> = {
  REMOVE_REPEAT_GROUP: 'every_page', REMOVE_FIND_SET: 'find', KEEP_ON_THIS_PAGE_ONLY: 'other_pages', CLEAR_PAGE: 'page',
};
const CHANGED: Record<string, 'move' | 'resize'> = { MOVE_ELEMENT: 'move', RESIZE_ELEMENT: 'resize' };
const DONE = { add: 'add', delete: 'remove', update: 'change' } as const;

type Exit = HeldAction | 'drive';

interface Marks { kind: MarkKind; way?: MarkWay | 'mixed'; count: number }

export type PlainAction =
  /** Of the file itself only how long and how big it is, in bands: the exact numbers could tell one file from another. */
  | { action: 'open_file'; source?: FileSource; pages?: string; size?: string }
  /** The notice that this browser is too old, under the file just chosen; `browser` is the one it names. */
  | { action: 'see_old_browser_notice'; browser: UnsupportedBrowser['browser'] }
  | { action: 'pick_type'; kind: MarkKind }
  | { action: 'draw_nothing'; kind: MarkKind }
  | ({ action: 'add'; by: 'hand' | 'find' | 'every_page' | 'copy' } & Marks)
  | ({ action: 'remove'; as: 'one' | 'every_page' | 'find' | 'other_pages' | 'page' } & Marks)
  | { action: 'change'; what: 'move' | 'resize' | 'style'; count: number }
  /** `of`: what was taken back or done again. */
  | { action: 'undo' | 'redo'; of: 'add' | 'remove' | 'change' | 'detail'; count?: number }
  /** Something the file carries outside its pages, as its title, was taken out. */
  | { action: 'remove_detail' }
  /** `asked`: the press was answered with the question about words still elsewhere. */
  | { action: 'press_download'; to: Exit; asked?: true }
  | { action: 'get_file'; to: Exit }
  | { action: 'no_file'; why: 'check' | 'closed' | 'error' | 'unreadable' | 'edited' }
  | { action: 'hide_page' | 'show_page' }
  /** Which two buttons about the whole file this browser has (fileButtons.ts), once for each file that opens. */
  | { action: 'see_file_buttons'; buttons: FileButtons }
  /** Replace and Clear, which ask first, or Next file and Erase file, where only the second asks, over unsaved work. */
  | { action: 'press_replace' | 'press_clear' | 'press_open_another' | 'press_erase' }
  /** The question after Clear or Erase file was closed. */
  | { action: 'cancel_clear' }
  /** The file is gone from Redact. */
  | { action: 'clear_file' }
  /** The "Did you know?" card opened by itself. `asks`: it also asked what got in the way. */
  | { action: 'see_did_you_know'; after: CardMoment; asks: boolean }
  | { action: 'tap_did_you_know'; after: CardMoment; button: CardButton }
  /** A ready answer that was sent, one of these for each. Words sent beside them go only to the feedback list. */
  | { action: 'answer_did_you_know'; after: CardMoment; reason: LeaveReason }
  /** The rating window opened after a file was taken, or words were sent from it (PDK-303). */
  | ReviewDid;

function marksOf(elements: readonly RedactElement[]): Marks {
  const used = usedMarks(elements);
  const only = <T>(values: readonly T[]): T | 'mixed' => (new Set(values).size === 1 ? values[0] : 'mixed');
  const way = only(used.map((mark) => mark.way));
  return { kind: only(used.map(({ kind }) => kind)), ...(way ? { way } : {}), count: elements.length };
}

type Entry = ActionHistoryEntry<RedactElement>;

function edited(entry: Entry): PlainAction | null {
  if (entry.operation === 'update') return { action: 'change', what: CHANGED[entry.type] ?? 'style', count: entry.updates.length };
  if (entry.operation !== 'add' && entry.operation !== 'delete') return null;
  const marks = marksOf(entry.elements.map(({ element }) => element));
  return entry.operation === 'add'
    ? { action: 'add', by: ADDED_BY[entry.type] ?? 'hand', ...marks }
    : { action: 'remove', as: REMOVED_AS[entry.type] ?? 'one', ...marks };
}

function takenBack(action: 'undo' | 'redo', entry: Entry | undefined): PlainAction | null {
  if (!entry) return null;
  if (entry.operation === 'update') return { action, of: 'change', count: entry.updates.length };
  if (entry.operation !== 'add' && entry.operation !== 'delete') return { action, of: 'detail' };
  return { action, of: DONE[entry.operation], count: entry.elements.length };
}

/** The entry that is in one list and not in the other. */
const gone = (from: readonly Entry[], to: readonly Entry[]) => from.find(({ id }) => !to.some((entry) => entry.id === id));

/** What one step of the island's state says the person did; null when that is nothing of theirs. Pure. */
export function plainAction(step: RedactAction, before: RedactState, after: RedactState): PlainAction | null {
  switch (step.type) {
    case 'FILE_LOADED':
      return before.document.status === 'editing' ? null : { action: 'open_file' };
    // Keeping the type that is already picked on, or letting it go after one, picks nothing.
    case 'TOOL_ARMED':
      return before.tool.activeStyle === step.tool ? null : { action: 'pick_type', kind: step.tool };
    case 'NOTED':
      return step.did;
    case 'PLACE_REMOVED':
      return { action: 'remove_detail' };
    case 'EDIT_COMMITTED':
      return step.entry && edited(step.entry);
    case 'UNDO':
      return takenBack('undo', gone(before.edits.history.past, after.edits.history.past));
    case 'REDO':
      return takenBack('redo', gone(after.edits.history.past, before.edits.history.past));
    case 'SAVE_ASKED':
      return { action: 'press_download', to: step.asking.action, asked: true };
    case 'EXPORT_HELD':
      return { action: 'no_file', why: 'check' };
    case 'EXPORT_DECLINED':
      return { action: 'no_file', why: 'closed' };
    case 'EXPORT_FAILED':
      return { action: 'no_file', why: 'error' };
    case 'EXPORT_PICTURES_OFFERED':
      return { action: 'no_file', why: 'unreadable' };
    case 'EXPORT_OUTDATED':
      return isSaving(before.save) ? { action: 'no_file', why: 'edited' } : null;
    default:
      return null;
  }
}
