/**
 * RED-17: every sentence the saved-file check shows. Pure, so the one rule
 * that matters is testable: nothing here says a term is absent from the file.
 *
 * ARCH-35: the words live in `messages.ts` (`check`, `details`). Each function takes the
 * messages as its last argument, so a second edition needs no change here.
 */
import { formatMessage } from '#lib/text/formatMessage.ts';
import { englishRedactMessages } from '../../messages.ts';
import type { RedactMessages } from '../../messages.ts';
import type { Finding, PlaceKind, SavedPlace, SavedStructure, UnreadParts } from './types.ts';

/** "3", "3 and 7", "2, 5 and 9", from zero-based indexes. */
export function pageList(pages: readonly number[], messages: RedactMessages = englishRedactMessages): string {
  const oneBased = pages.map((page) => String(page + 1));
  if (oneBased.length <= 1) return oneBased.join('');
  return formatMessage(messages.check.listAnd, { head: oneBased.slice(0, -1).join(', '), last: oneBased[oneBased.length - 1] });
}

export function findingText(finding: Finding, messages: RedactMessages = englishRedactMessages): string {
  const m = messages.check;
  switch (finding.kind) {
    case 'visible-in-picture':
      return formatMessage(m.visibleInPicture, { page: finding.pageIndex + 1 });
    case 'in-text':
      return formatMessage(m.inText, { page: finding.pageIndex + 1 });
    case 'in-place': {
      if (finding.place === 'field' && finding.removable === false) {
        return finding.pageIndex === undefined ? m.fieldName : formatMessage(m.fieldNameOnPage, { page: finding.pageIndex + 1 });
      }
      const place: PlaceKind = finding.place;
      if (finding.pageIndex !== undefined && (place === 'field' || place === 'comment' || place === 'link')) {
        return formatMessage(m.placeOnPage[place], { page: finding.pageIndex + 1 });
      }
      return m.place[place];
    }
  }
}

/** Whether a box can be put over this finding from the editor. */
export function canCover(finding: Finding): finding is Extract<Finding, { pageIndex: number; kind: 'visible-in-picture' | 'in-text' }> {
  return finding.kind === 'visible-in-picture' || finding.kind === 'in-text';
}

type InPlaceFinding = Extract<Finding, { kind: 'in-place' }>;

/** Whether Remove it can take this finding out of the saved file. */
export function canRemove(finding: Finding): finding is InPlaceFinding {
  return finding.kind === 'in-place' && finding.removable !== false;
}

function truncated(text: string, max = 40): string {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
}

/** A place taken out of the file, as the undo step says it. */
export function removedMessage(place: Pick<SavedPlace, 'kind' | 'text'>, messages: RedactMessages = englishRedactMessages): string {
  const m = messages.check;
  const removed: Record<SavedPlace['kind'], string> = {
    bookmark: formatMessage(m.removedBookmark, { text: truncated(place.text) }),
    attachment: formatMessage(m.removedAttachment, { text: truncated(place.text) }),
    field: m.removedField,
    comment: m.removedComment,
    link: m.removedLink,
    title: m.removedTitle,
    author: m.removedAuthor,
    subject: m.removedSubject,
    keywords: m.removedKeywords,
    metadata: m.removedMetadata,
    unused: m.removedUnused,
  };
  return removed[place.kind];
}

export function unsolidNote(pages: readonly number[], messages: RedactMessages = englishRedactMessages): string | null {
  if (pages.length === 0) return null;
  return formatMessage(pages.length === 1 ? messages.check.unsolidOne : messages.check.unsolidMany, { pages: pageList(pages, messages) });
}

/** PDK-176: one line per way the saved file's shape is wrong; none for a file Redact wrote right. */
export function structureNotes(structure: SavedStructure, messages: RedactMessages = englishRedactMessages): string[] {
  const notes: string[] = [];
  if (structure.hiddenPages > 0) notes.push(messages.check.hiddenPage);
  const pages = structure.notOnlyPicture;
  if (pages.length > 0) notes.push(formatMessage(pages.length === 1 ? messages.check.notOnlyPictureOne : messages.check.notOnlyPictureMany, { pages: pageList(pages, messages) }));
  const kept = structure.undrawnParts;
  if (kept.length > 0) notes.push(formatMessage(kept.length === 1 ? messages.check.undrawnPartsOne : messages.check.undrawnPartsMany, { pages: pageList(kept, messages) }));
  if (structure.unshownFormParts.length > 0) notes.push(messages.check.unshownForm);
  return notes;
}

/** Whether the saved file's shape is wrong in any way `structureNotes` names. */
export const hasStructureFinding = (structure: SavedStructure): boolean =>
  structure.hiddenPages > 0 || structure.notOnlyPicture.length > 0 || structure.undrawnParts.length > 0 || structure.unshownFormParts.length > 0;

/** PDK-251: names each part of the copy the check could not read. */
export function unreadNote({ structure, unusedParts, coveredWords }: UnreadParts, messages: RedactMessages = englishRedactMessages): string {
  const m = messages.check.unread;
  return [
    m.lead,
    structure ? m.structure : null,
    unusedParts ? m.unused : null,
    coveredWords.length > 0 ? formatMessage(coveredWords.length === 1 ? m.coveredOne : m.coveredMany, { pages: pageList(coveredWords, messages) }) : null,
  ].filter((line) => line !== null).join(' ');
}

/** RED-59: the file's details are the person's to keep, alter or delete. These four take a summary or labels. */
export const detailsSurvivedText = (labels: string, messages: RedactMessages = englishRedactMessages) => formatMessage(messages.details.survived, { labels });

export const detailsChangedAnnouncement = (summary: string, messages: RedactMessages = englishRedactMessages) => formatMessage(messages.details.changedAnnouncement, { summary });

export const detailsSurvivedAnnouncement = (labels: string, messages: RedactMessages = englishRedactMessages) => formatMessage(messages.details.survivedAnnouncement, { labels });
