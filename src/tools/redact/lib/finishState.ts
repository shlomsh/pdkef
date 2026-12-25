import { formatFileSize } from '#lib/text/format.js';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { englishRedactMessages } from '../messages.ts';
import type { RedactMessages } from '../messages.ts';
import { unreadNote } from './check/checkCopy.ts';
import type { RedactHandoffTarget } from '#lib/app/toolIds.ts';
import type { UnreadParts } from './check/types.ts';
import type { SavedExport, UncheckedReason } from './saveStep.ts';

// All wording for Redact's finish area, as pure functions of a few facts.
export type FinishPhase = 'empty' | 'ready' | 'exporting' | 'checking' | 'held' | 'saved' | 'cancelled';

export interface FinishFacts {
  phase: FinishPhase;
  /** PDK-238: the saved copy carries an attached file, which nothing reads inside. */
  attachedFile?: boolean;
  /** 0..1 */
  progress: number;
  fileName: string;
  pageCount: number;
  boxCount: number;
  deletionCount: number;
  /** Bytes of the saved file; null until saved. */
  fileSize: number | null;
  /** RED-77: the saved file is a picture, so the lines say nothing about pages. */
  picture?: boolean;
  /** Redact took file details that had the covered words out of the saved copy (cleanDetails.ts). */
  cleaned?: 'title' | 'details';
  unchecked?: UncheckedReason | undefined;
  /** PDK-251: the check ran, but could not read these parts of the copy. */
  unread?: UnreadParts | null;
  /** The copy was made for this tool and stopped here, so the person can read what the check could not. */
  waitsFor?: RedactHandoffTarget | undefined;
}

/** Each next tool as its button names it. */
export const handoffLabels = ({ compressIt, signIt, makeItPdf }: RedactMessages): Record<RedactHandoffTarget, string> => ({ compress: compressIt, sign: signIt, 'image-to-pdf': makeItPdf });


export function finishStatusText(f: FinishFacts, messages: RedactMessages = englishRedactMessages): string | null {
  const m = messages.finish;
  switch (f.phase) {
    case 'exporting': {
      const pct = Math.round(Math.min(1, Math.max(0, f.progress)) * 100);
      return formatMessage(m.saving, { name: f.fileName, pct });
    }
    case 'checking':
      return formatMessage(m.checking, { name: f.fileName, pct: Math.round(Math.min(1, Math.max(0, f.progress)) * 100) });
    case 'held':
      return formatMessage(m.held, { name: f.fileName });
    case 'saved': {
      if (f.waitsFor) return formatMessage(messages.handoffWaits, { action: handoffLabels(messages)[f.waitsFor] });
      const base = f.picture
        ? formatMessage(m.savedPicture, { name: f.fileName })
        : formatMessage(m.saved, { name: f.fileName, pages: f.pageCount === 1 ? m.pageOne : formatMessage(m.pageMany, { count: f.pageCount }) });
      return typeof f.fileSize === 'number' ? `${base} · ${formatFileSize(f.fileSize)}` : base;
    }
    case 'cancelled':
      return m.cancelled;
    default:
      return null;
  }
}

export function finishCountText(f: FinishFacts, messages: RedactMessages = englishRedactMessages): string | null {
  const m = messages.finish;
  const parts: string[] = [];
  if (f.boxCount > 0) parts.push(f.boxCount === 1 ? m.boxOne : formatMessage(m.boxMany, { count: f.boxCount }));
  if (f.deletionCount > 0) parts.push(f.deletionCount === 1 ? m.deletionOne : formatMessage(m.deletionMany, { count: f.deletionCount }));
  if (parts.length === 0) return null;
  return formatMessage(m.savesWith, { parts: parts.length === 2 ? formatMessage(m.and, { head: parts[0], last: parts[1] }) : parts[0] });
}

/** What to do with the saved copy: look, always, for the check reads text only. */
export function finishLookText(f: Pick<FinishFacts, 'phase' | 'unchecked'>, messages: RedactMessages = englishRedactMessages): string | null {
  if (f.phase !== 'saved') return null;
  return f.unchecked ? messages.check[f.unchecked] : messages.finish.lookOver;
}

/** What the check could not read, before the line that asks for a look. */
export function finishUnreadText(f: Pick<FinishFacts, 'phase' | 'unread'>, messages: RedactMessages = englishRedactMessages): string | null {
  return f.phase === 'saved' && f.unread ? unreadNote(f.unread, messages) : null;
}

/** Why a copy was let go without a full check, in the words its line shows; null when everything was read. */
export function notFullyCheckedText({ unread, unchecked }: Pick<SavedExport, 'unread' | 'unchecked'>, messages: RedactMessages = englishRedactMessages): string | null {
  if (unchecked) return messages.check[unchecked];
  return unread ? unreadNote(unread, messages) : null;
}

export function finishAttachmentText(f: Pick<FinishFacts, 'phase' | 'attachedFile'>, messages: RedactMessages = englishRedactMessages): string | null {
  return f.phase === 'saved' && f.attachedFile ? messages.finish.attachedFile : null;
}

export function finishCleanedText(f: Pick<FinishFacts, 'phase' | 'cleaned'>, messages: RedactMessages = englishRedactMessages): string | null {
  if (f.phase !== 'saved' || !f.cleaned) return null;
  return f.cleaned === 'title' ? messages.finish.cleanedTitle : messages.finish.cleanedDetails;
}
