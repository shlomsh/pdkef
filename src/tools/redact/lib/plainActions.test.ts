// @vitest-environment jsdom
// The steps of the island's state that say nothing of the person, or say it in a way the hook's own test does not reach.
import { describe, expect, it } from 'vitest';
import type { RedactElement } from './redactElements.ts';
import { initialRedactStateFromPreferences } from './initialRedactState.ts';
import { plainAction } from './plainActions.ts';
import { redactReducer, type RedactAction, type RedactState } from '../state/redactState.ts';

const start = initialRedactStateFromPreferences();
const editing: RedactState = { ...start, document: { ...start.document, status: 'editing' } };
const says = (step: RedactAction, before: RedactState = editing) => plainAction(step, before, redactReducer(before, step));
const deleted = { id: 'x', pageIndex: 0, type: 'delete', left: 0, top: 0, width: 1, height: 1, kind: 'text', preview: 'secret word' } as unknown as RedactElement;

describe('plainAction', () => {
  it('says a file opened only when it was not open yet', () => {
    expect(says({ type: 'FILE_LOADED' }, start)).toEqual({ action: 'open_file' });
    expect(says({ type: 'FILE_LOADED' })).toBeNull();
  });

  it('never carries the words of what Delete took away, nor a way for it', () => {
    const entry = { id: 'e', type: 'ADD_DELETE', operation: 'add', pageIndex: 0, description: 'secret word', timestamp: 0, elements: [{ element: deleted, index: 0 }] } as const;
    expect(says({ type: 'EDIT_COMMITTED', edit: { kind: 'add', additions: [deleted] }, entry: entry as never })).toEqual({ action: 'add', by: 'hand', kind: 'delete', count: 1 });
  });

  it('says a detail outside the pages was taken out and brought back, never which', () => {
    const entry = { id: 'p', type: 'REMOVE_PLACE', operation: 'remove-place', pageIndex: 0, description: 'secret', timestamp: 0, place: { kind: 'title', text: 'secret' } } as const;
    expect(says({ type: 'PLACE_REMOVED', entry })).toEqual({ action: 'remove_detail' });
    const after = redactReducer(editing, { type: 'PLACE_REMOVED', entry });
    expect(says({ type: 'UNDO' }, after)).toEqual({ action: 'undo', of: 'detail' });
  });

  it('says a type was picked only when it was not the one picked already', () => {
    const armed = redactReducer(editing, { type: 'TOOL_ARMED', tool: 'blur', locked: false });
    expect(says({ type: 'TOOL_ARMED', tool: 'blur', locked: true }, armed)).toBeNull();
    expect(says({ type: 'TOOL_ARMED', tool: 'whiteout', locked: false }, armed)).toEqual({ action: 'pick_type', kind: 'whiteout' });
  });

  it('says nothing of an edit that changed nothing, or of moving the pointer', () => {
    expect(says({ type: 'EDIT_COMMITTED', edit: { kind: 'update', changesById: new Map() }, entry: null })).toBeNull();
    expect(says({ type: 'BOX_HOVERED', id: 'a' })).toBeNull();
  });
});
