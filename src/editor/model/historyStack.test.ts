import { describe, expect, it } from 'vitest';
import type { EditorElement } from './editorModel.ts';
import { captureAddedElement, createActionEntry, isActionHistoryEntry, type ActionHistoryEntry, type UpdateHistoryEntry } from './actionHistory.ts';
import { MAX_HISTORY_DEPTH, pushCommand, redoStep, revertCommands, undoStep } from './historyStack.ts';

const shape: EditorElement = {
  id: 'shape', type: 'rectangle', pageIndex: 0, left: 10, top: 10, width: 20, height: 20,
};

function makeEntry(id: string): ActionHistoryEntry<EditorElement> {
  return {
    ...createActionEntry({
      operation: 'add', type: 'ADD_SHAPE', pageIndex: 0, description: id,
      elements: [captureAddedElement(shape, 0)],
    }),
    id,
  };
}

function makeUpdateEntry(
  overrides: Partial<UpdateHistoryEntry<EditorElement>> = {},
): UpdateHistoryEntry<EditorElement> {
  return {
    ...createActionEntry<EditorElement>({
      operation: 'update',
      type: 'MOVE_ELEMENT',
      pageIndex: 0,
      description: 'Moved',
      updates: [{ id: shape.id, before: { left: 10 }, after: { left: 20 } }],
    }),
    ...overrides,
  } as UpdateHistoryEntry<EditorElement>;
}

describe('historyStack', () => {
  it('pushCommand puts the new entry newest-first and always empties future', () => {
    const first = makeEntry('a');
    const second = makeEntry('b');

    const afterFirst = pushCommand([], [], first);
    expect(afterFirst).toEqual({ past: [first], future: [] });

    // Pushing while a future exists (from a prior undo) discards it: new work
    // makes any undone-and-not-yet-redone command stale.
    const afterSecond = pushCommand(afterFirst.past, [makeEntry('stale-redo')], second);
    expect(afterSecond).toEqual({ past: [second, first], future: [] });
  });

  it('undoStep moves the most recent past entry to the front of future', () => {
    const a = makeEntry('a');
    const b = makeEntry('b');

    const step = undoStep([b, a], []);
    expect(step).toEqual({ past: [a], future: [b], entry: b });
  });

  it('undoStep returns null when past is empty', () => {
    expect(undoStep([], [])).toBeNull();
  });

  it('redoStep moves the most recently undone entry back onto past', () => {
    const a = makeEntry('a');
    const b = makeEntry('b');

    const step = redoStep([a], [b]);
    expect(step).toEqual({ past: [b, a], future: [], entry: b });
  });

  it('redoStep returns null when future is empty', () => {
    expect(redoStep([makeEntry('a')], [])).toBeNull();
  });

  it('undo then redo is a lossless round trip that preserves exact stacking order', () => {
    const a = makeEntry('a');
    const b = makeEntry('b');
    const c = makeEntry('c');
    const past = [c, b, a];

    const undone = undoStep(past, []);
    expect(undone).not.toBeNull();
    const redone = redoStep(undone!.past, undone!.future);
    expect(redone).not.toBeNull();
    expect(redone!.past).toEqual(past);
    expect(redone!.future).toEqual([]);
  });

  it('revertCommands drops a command from the middle of past and empties future', () => {
    const [a, b, c] = [makeEntry('a'), makeEntry('b'), makeEntry('c')];
    const result = revertCommands([c, b, a], [makeEntry('stale-redo')], new Set(['b']));
    expect(result.past).toEqual([c, a]);
    expect(result.future).toEqual([]);
  });

  it('revertCommands empties future even when nothing in past actually matched', () => {
    const a = makeEntry('a');
    const result = revertCommands([a], [makeEntry('stale-redo')], new Set(['not-present']));
    expect(result.past).toEqual([a]);
    expect(result.future).toEqual([]);
  });

  // Redact's undo chip reverts one named entry, and while that entry is still
  // the newest, that is a plain undo - so it has to leave a redo exactly as
  // Cmd+Z would.
  it('revertCommands keeps a redo when the newest command is the one reverted', () => {
    const [a, b, c] = [makeEntry('a'), makeEntry('b'), makeEntry('c')];
    const result = revertCommands([c, b, a], [], new Set(['c']));
    expect(result.past).toEqual([b, a]);
    expect(result.future).toEqual([c]);
  });

  // Reverting the newest few together is several undos at once, so redoing
  // twice must replay them in the order they would have been done singly.
  it('revertCommands keeps a redo for a contiguous run at the top, oldest replayed first', () => {
    const [a, b, c] = [makeEntry('a'), makeEntry('b'), makeEntry('c')];
    const result = revertCommands([c, b, a], [], new Set(['c', 'b']));
    expect(result.past).toEqual([a]);
    expect(result.future).toEqual([b, c]);

    const first = redoStep(result.past, result.future);
    expect(first?.entry).toBe(b);
    const second = redoStep(first!.past, first!.future);
    expect(second?.entry).toBe(c);
    expect(second?.past).toEqual([c, b, a]);
  });

  it('revertCommands drops the future when the run includes a command below the top', () => {
    const [a, b, c] = [makeEntry('a'), makeEntry('b'), makeEntry('c')];
    const result = revertCommands([c, b, a], [], new Set(['c', 'a']));
    expect(result.past).toEqual([b]);
    expect(result.future).toEqual([]);
  });

  it('pushCommand folds a coalescable update into the top, past length unchanged and id kept', () => {
    const top = makeUpdateEntry({ id: 'top-id', timestamp: 1000 });
    const incoming = makeUpdateEntry({ id: 'incoming-id', timestamp: 1200 });

    const result = pushCommand([top], [], incoming);
    expect(result.past).toHaveLength(1);
    expect(result.past[0].id).toBe('top-id');
    expect(result.future).toEqual([]);
  });

  it('pushCommand removes the top when the fold nets to nothing', () => {
    const top = makeUpdateEntry({
      timestamp: 1000,
      updates: [{ id: shape.id, before: { left: 10 }, after: { left: 30 } }],
    });
    const incoming = makeUpdateEntry({
      timestamp: 1200,
      updates: [{ id: shape.id, before: { left: 30 }, after: { left: 10 } }],
    });

    const result = pushCommand([top], [], incoming);
    expect(result.past).toEqual([]);
    expect(result.future).toEqual([]);
  });

  it('pushCommand does not fold when future is non-empty, and still clears future', () => {
    const top = makeUpdateEntry({ id: 'top-id', timestamp: 1000 });
    const incoming = makeUpdateEntry({ id: 'incoming-id', timestamp: 1200 });

    const result = pushCommand([top], [makeEntry('stale-redo')], incoming);
    expect(result.past).toEqual([incoming, top]);
    expect(result.future).toEqual([]);
  });

  it('pushCommand caps past at MAX_HISTORY_DEPTH, dropping the oldest', () => {
    let past: ActionHistoryEntry<EditorElement>[] = [];
    for (let i = 0; i < 101; i += 1) {
      ({ past } = pushCommand(past, [], makeEntry(`entry-${i}`)));
    }
    expect(past).toHaveLength(MAX_HISTORY_DEPTH);
    expect(past[0].id).toBe('entry-100');
    expect(past[past.length - 1].id).toBe('entry-1');
    expect(past.some((entry) => entry.id === 'entry-0')).toBe(false);
  });
});

// PDK-208: Sign's fill mode puts a field's text in the document at its first letter, and the rest
// of the typing belongs to that same step. `group` names the typing.
describe('PDK-208: a placement and the typing that made it are one step', () => {
  const typed: EditorElement = { id: 'typed', type: 'text', pageIndex: 0, left: 10, top: 10, text: 'A' };
  const other = makeEntry('other');
  const placed = createActionEntry<EditorElement>({
    operation: 'add', type: 'ADD_TEXT', pageIndex: 0, description: 'Added', group: 'typing', elements: [captureAddedElement(typed, 0)],
  });
  const letters = (group?: string) => createActionEntry<EditorElement>({
    operation: 'update', type: 'EDIT_TEXT', pageIndex: 0, description: 'Edited', ...(group ? { group } : {}),
    updates: [{ id: typed.id, before: { text: 'A' }, after: { text: 'Ann', left: 9 } }],
  });
  const emptied = (group?: string) => createActionEntry<EditorElement>({
    operation: 'delete', type: 'DELETE_ELEMENT', pageIndex: 0, description: 'Deleted', ...(group ? { group } : {}), elements: [captureAddedElement(typed, 0)],
  });

  it('folds the rest of the typing into the placement, so Redo restores all of it', () => {
    const { past, future } = pushCommand([placed, other], [], letters('typing'));
    expect(past).toEqual([
      { ...placed, elements: [{ index: 0, element: { ...typed, text: 'Ann', left: 9 } }] },
      other,
    ]);
    expect(future).toEqual([]);
  });

  it('drops the step when the typing ends with nothing typed', () => {
    expect(pushCommand([placed, other], [], emptied('typing'))).toEqual({ past: [other], future: [] });
  });

  it('keeps any later edit or delete of the placed text as its own step', () => {
    for (const later of [letters(), letters('another session'), emptied(), emptied('another session')]) {
      expect(pushCommand([placed, other], [], later).past).toEqual([later, placed, other]);
    }
  });

  it('never folds a delete or typing into an ungrouped placement', () => {
    const plain = makeEntry('plain');
    expect(pushCommand([plain], [], emptied()).past).toHaveLength(2);
    expect(pushCommand([plain], [], letters()).past).toHaveLength(2);
  });

  it('is accepted back from a saved draft, and a malformed group is not', () => {
    const isElement = (value: unknown): value is EditorElement => (value as EditorElement).id === typed.id;
    expect(isActionHistoryEntry(JSON.parse(JSON.stringify(placed)), isElement)).toBe(true);
    expect(isActionHistoryEntry({ ...placed, group: 7 }, isElement)).toBe(false);
  });
});

describe('RED-30: blur strength drags in the history stack', () => {
  const blur = { id: 'b', type: 'blur', pageIndex: 0, left: 1, top: 1, width: 10, height: 5 } as EditorElement;
  const strengthEntry = (before: number, after: number, timestamp: number) => ({
    ...createActionEntry<EditorElement>({
      operation: 'update', type: 'UPDATE_ELEMENT', pageIndex: 0, description: 'Blur strength',
      updates: [{ id: 'b', before: { strength: before }, after: { strength: after } }],
    }),
    timestamp,
  }) as UpdateHistoryEntry<EditorElement>;

  it('quick repeats within the window fold into one step; a pause makes a second', () => {
    let stack = pushCommand([], [], strengthEntry(0.4, 0.3, 1000));
    stack = pushCommand(stack.past, stack.future, strengthEntry(0.3, 0.25, 1100));
    expect(stack.past).toHaveLength(1);
    expect((stack.past[0] as UpdateHistoryEntry<EditorElement>).updates[0]).toEqual({ id: 'b', before: { strength: 0.4 }, after: { strength: 0.25 } });
    stack = pushCommand(stack.past, stack.future, strengthEntry(0.25, 0.6, 5000));
    expect(stack.past).toHaveLength(2);
    expect(blur.id).toBe('b');
  });
});
