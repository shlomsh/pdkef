import { describe, expect, it } from 'vitest';
import { emptiedBy } from './emptied.ts';
import { initialRedactStateFromPreferences } from './initialRedactState.ts';
import type { RedactElement } from './redactElements.ts';
import { redactReducer, type RedactAction, type RedactState } from '../state/redactState.ts';

const mark = (id: string) => ({ id, pageIndex: 0, type: 'blackout', left: 1, top: 1, width: 5, height: 5 }) as unknown as RedactElement;
type Entry = NonNullable<Extract<RedactAction, { type: 'EDIT_COMMITTED' }>['entry']>;
const add = (id: string): RedactAction => ({
  type: 'EDIT_COMMITTED', edit: { kind: 'add', additions: [mark(id)] },
  entry: { id: `add-${id}`, operation: 'add', type: 'ADD_ELEMENT', description: '', pageIndex: 0, timestamp: 0, elements: [{ element: mark(id), index: 0 }] } as unknown as Entry,
});
const remove = (type: string, ...ids: string[]): RedactAction => ({
  type: 'EDIT_COMMITTED', edit: { kind: 'remove', ids: new Set(ids) },
  entry: { id: `gone-${ids}`, operation: 'delete', type, description: '', pageIndex: 0, timestamp: 0, elements: ids.map((id, index) => ({ element: mark(id), index })) } as unknown as Entry,
});

/** What the last of these actions says, over the real reducer. */
function after(...actions: RedactAction[]) {
  let before: RedactState = initialRedactStateFromPreferences();
  let now = before;
  for (const action of actions) {
    before = now;
    now = redactReducer(now, action);
  }
  return emptiedBy(before.edits, now.edits);
}

describe('emptiedBy', () => {
  it.each<[string, RedactAction[], string | null]>([
    ['the last mark undone', [add('a'), { type: 'UNDO' }], 'undo'],
    ['the last mark undone over an older step', [add('a'), remove('DELETE_ELEMENT', 'a'), add('b'), { type: 'UNDO' }], 'undo'],
    ['the last mark deleted', [add('a'), remove('DELETE_ELEMENT', 'a')], 'delete'],
    ['a repeated mark taken off every page', [add('a'), remove('REMOVE_REPEAT_GROUP', 'a')], 'delete'],
    ['the page cleared', [add('a'), add('b'), remove('CLEAR_PAGE', 'a', 'b')], 'clear_page'],
    ['the page cleared by a step with the id of a restored one', [add('a'), { ...remove('CLEAR_PAGE', 'a'), entry: { ...(remove('CLEAR_PAGE', 'a') as { entry: Entry }).entry, id: 'add-a' } } as RedactAction], 'clear_page'],
    ['a clearing done again', [add('a'), remove('CLEAR_PAGE', 'a'), { type: 'UNDO' }, { type: 'REDO' }], 'clear_page'],
    ['a mark still there', [add('a'), add('b'), remove('DELETE_ELEMENT', 'a')], null],
    ['an edit with nothing to take', [add('a'), { type: 'UNDO' }, { type: 'DETAILS_COMMITTED' }], null],
  ])('%s', (_l, actions, by) => {
    expect(after(...actions)).toBe(by);
  });
});
