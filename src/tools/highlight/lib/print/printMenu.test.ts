import { describe, expect, it } from 'vitest';
import type { EditorElement } from '#editor/model/editorModel.ts';
import { hasComments, printMenuItems } from './printMenu.ts';

const labels = {
  noComments: 'Comment first.',
  beside: { name: 'In the margin', detail: 'Beside' },
  end: { name: 'At the end', detail: 'After' },
  plain: { name: 'Pages only', detail: 'Alone' },
};

const highlight = { id: 'h1', type: 'highlight', pageIndex: 0, left: 10, top: 10, width: 20, height: 5, bands: [], color: '#FFF34D' } as unknown as EditorElement;
const comment = { id: 'c1', type: 'comment', pageIndex: 0, left: 10, top: 10, width: 5, height: 5, comment: 'Look again', anchor: { kind: 'element', elementId: 'h1' } } as unknown as EditorElement;

describe('hasComments', () => {
  it('is false for a document with highlights only', () => {
    expect(hasComments([highlight])).toBe(false);
    expect(hasComments([])).toBe(false);
  });

  it('is true once the document has a comment', () => {
    expect(hasComments([highlight, comment])).toBe(true);
  });
});

describe('printMenuItems', () => {
  it('leads with the notes, which is what a downloaded file does not print', () => {
    expect(printMenuItems(true, labels)).toEqual([
      { notes: 'beside', name: 'In the margin', detail: 'Beside', ready: true },
      { notes: 'end', name: 'At the end', detail: 'After', ready: true },
      { notes: 'none', name: 'Pages only', detail: 'Alone', ready: true },
    ]);
  });

  it('with no comment the margin layout stays, not ready, and says what it needs', () => {
    expect(printMenuItems(false, labels)).toEqual([
      { notes: 'beside', name: 'In the margin', detail: 'Comment first.', ready: false },
      { notes: 'none', name: 'Pages only', detail: 'Alone', ready: true },
    ]);
  });
});
