import { commentPatch, type CommentPatch } from '#editor/highlight/commentCommit.ts';

/** READ-19: the note the phone's sheet is writing: the comment's id, its saved text, and whether it is new (saved blank, not yet logged). */
export interface NoteTarget { id: string; comment: string; isNew: boolean }

/** What Save does: a blank draft on an old note is blocked, a changed draft saves, a blank new note is dropped. */
export function writerSave(target: NoteTarget, draft: string, now: number):
  { kind: 'save'; patch: CommentPatch } | { kind: 'discard' } | { kind: 'none' } | { kind: 'blocked' } {
  const blank = !draft.trim();
  if (blank && !target.isNew) return { kind: 'blocked' };
  const patch = commentPatch(draft, target.comment, now);
  if (patch) return { kind: 'save', patch };
  return blank ? { kind: 'discard' } : { kind: 'none' };
}

/** PDK-229: what a person typed that closing would lose: null when the draft is blank or says what is already saved. */
export function unsavedWords(target: NoteTarget, draft: string): string | null {
  return draft.trim() && draft !== target.comment ? draft : null;
}

/**
 * Where the box that carries the sheet sits: over the visible slice of the screen, so the sheet at its foot rests on the
 * keyboard. iOS scrolls the page under a fixed element when the keyboard rises, so the top moves by however far its
 * measured top is from the slice's top, and is stable once placed (READ-15).
 */
export function sheetFrame(v: { rectTop: number; styleTop: number; originTop: number; height: number; room: number }): { top: number; height: number } {
  const origin = Math.max(0, Math.min(v.originTop, v.room - v.height));
  return { top: v.styleTop + origin - v.rectTop, height: v.height };
}

interface Span { start: number; end: number }

/** PDK-229: how far to scroll so the passage shows in the band the toolbar and the sheet leave: nothing when it already does, its middle to the band's, a long one from its start. */
export function passageScroll(passage: Span, band: Span): number {
  const room = band.end - band.start;
  if (room <= 0 || (passage.start >= band.start && passage.end <= band.end)) return 0;
  if (passage.end - passage.start > room) return passage.start - band.start;
  return (passage.start + passage.end - band.start - band.end) / 2;
}
