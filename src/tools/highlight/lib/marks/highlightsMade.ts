import type { ActionHistoryEntry } from '#editor/model/actionHistory.ts';
import type { EditorElement } from '#editor/model/editorModel.ts';

/** How many highlights the person made in this document, on any visit: the undo history is kept with the draft, and holds none of those the file came with. */
export const highlightsMade = (history: readonly ActionHistoryEntry<EditorElement>[]): number =>
  history.reduce((made, entry) => made + (entry.operation === 'add' ? entry.elements.filter(({ element }) => element.type === 'highlight').length : 0), 0);
