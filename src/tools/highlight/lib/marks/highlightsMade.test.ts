import { expect, it } from 'vitest';
import type { ActionHistoryEntry } from '#editor/model/actionHistory.ts';
import type { EditorElement } from '#editor/model/editorModel.ts';
import { highlightsMade } from './highlightsMade.ts';

const entry = (operation: 'add' | 'delete', ...types: string[]) =>
  ({ operation, elements: types.map((type, index) => ({ index, element: { id: String(index), type } })) }) as unknown as ActionHistoryEntry<EditorElement>;

it('counts the highlights a person added, not removals or edits', () => {
  const update = { operation: 'update', updates: [] } as unknown as ActionHistoryEntry<EditorElement>;
  expect(highlightsMade([entry('add', 'highlight'), entry('add', 'highlight', 'highlight', 'text'), entry('delete', 'highlight'), update])).toBe(3);
  expect(highlightsMade([])).toBe(0);
});
