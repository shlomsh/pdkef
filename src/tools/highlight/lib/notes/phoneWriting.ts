import type { EditorElement, HighlightElement } from '#editor/model/editorModel.ts';
import { isComment } from '#editor/comments/anchors.ts';
import type { NoteTarget } from './noteWriter.ts';

/** PDK-229: words a Cancel left unsaved, and the note and highlight they were for. A new note is gone by then. */
export interface UnsavedNote { noteId: string; markId: string | null; isNew: boolean; words: string }

/**
 * READ-19: a mark's commands with phone writing added. On a narrow workspace Comment, and Edit from a pane card, open
 * the note sheet for writing inside the tap, so iOS raises the keyboard; on a wide one Comment only makes the note active.
 */
export function withPhoneWriting<C extends { comment(mark: HighlightElement): NoteTarget }>(
  commands: C, elements: readonly EditorElement[], { wide, writer }: { wide: boolean; writer: { open(target: NoteTarget, words?: string): void } },
) {
  return {
    ...commands,
    comment(mark: HighlightElement) {
      const note = commands.comment(mark);
      if (!wide) writer.open(note);
      return note;
    },
    editNote(id: string) {
      const note = elements.find((el) => el.id === id);
      if (note && isComment(note)) writer.open({ id, comment: note.comment, isNew: !note.comment.trim() });
    },
    /** The Undo after a Cancel: the sheet opens again on the words, inside the tap. */
    rewrite({ noteId, markId, isNew, words }: UnsavedNote) {
      const note = elements.find((el) => el.id === noteId);
      const mark = elements.find((el): el is HighlightElement => el.id === markId && el.type === 'highlight');
      if (note && isComment(note)) writer.open({ id: noteId, comment: note.comment, isNew }, words);
      else if (mark) writer.open(commands.comment(mark), words);
    },
  };
}
