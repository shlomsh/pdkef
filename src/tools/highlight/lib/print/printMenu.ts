import { isComment } from '#editor/comments/anchors.ts';
import type { EditorElement } from '#editor/model/editorModel.ts';
import type { PrintMessages } from '../../messages.ts';

/** What Print puts beside or after the pages: nothing, the notes in the margin, or the notes as a list at the end. */
export type PrintNotes = 'none' | 'beside' | 'end';

interface PrintMenuItem {
  notes: PrintNotes;
  name: string;
  /** What comes out of the printer, or what this layout still needs. */
  detail: string;
  ready: boolean;
}

/** Whether the document has a comment, which the two layouts with notes need. */
export function hasComments(elements: readonly EditorElement[]): boolean {
  return elements.some(isComment);
}

/**
 * The ways to print, notes first: a PDF viewer leaves comments off the paper, so they are the reason to print from here.
 * With no comment yet the margin layout stays in the list, not ready, and says how to get one.
 */
export function printMenuItems(withComments: boolean, words: PrintMessages): PrintMenuItem[] {
  const plain = { notes: 'none', ...words.plain, ready: true } as const;
  if (!withComments) return [{ notes: 'beside', name: words.beside.name, detail: words.noComments, ready: false }, plain];
  return [{ notes: 'beside', ...words.beside, ready: true }, { notes: 'end', ...words.end, ready: true }, plain];
}
