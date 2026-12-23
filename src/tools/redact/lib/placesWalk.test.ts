import { describe, expect, it } from 'vitest';
import { nextStop, placesAfter, waitingPlaces, type PlacesWalk, type PlacesWalkAction } from './placesWalk.ts';

const elements = [{ id: 'mark' }];
const offered: PlacesWalk = { markId: 'mark', currentId: null, skipped: [], checking: false };
const run = (walk: PlacesWalk | null, ...actions: ({ type: string } | PlacesWalkAction)[]) => (
  actions.reduce<PlacesWalk | null>((at, action) => placesAfter(at, action, elements), walk)
);

describe('placesAfter', () => {
  it('starts under the drawn box', () => {
    expect(run(null, { type: 'PLACES_OFFERED', markId: 'mark' })).toEqual(offered);
  });

  it('a second drawn box starts over', () => {
    const second = placesAfter({ ...offered, currentId: 'b', checking: true }, { type: 'PLACES_OFFERED', markId: 'other' }, [...elements, { id: 'other' }]);
    expect(second).toEqual({ ...offered, markId: 'other' });
  });

  it.each(['PLACES_CLOSED', 'FILE_INITIALIZED', 'TOOL_ARMED', 'DRAW_STARTED', 'SELECTION_CLEARED', 'ESCAPED', 'EXPORT_STARTED'])('%s ends it', (type) => {
    expect(run(offered, { type })).toBeNull();
  });

  it.each(['EDIT_COMMITTED', 'BOX_SELECTED', 'ANNOUNCED', 'FULLSCREEN_CHANGED', 'UNDO'])('%s leaves it as it is', (type) => {
    expect(run(offered, { type })).toBe(offered);
  });

  it('ends once the drawn box is gone', () => {
    expect(placesAfter(offered, { type: 'UNDO' }, [])).toBeNull();
  });

  it('remembers what was skipped, until it goes round again', () => {
    const skipped = run(offered, { type: 'PLACE_REACHED', id: 'b' }, { type: 'PLACE_REACHED', id: 'c', skipped: 'b' });
    expect(skipped).toEqual({ ...offered, currentId: 'c', skipped: ['b'] });
    expect(run(skipped, { type: 'PLACE_REACHED', id: 'a', checking: true })).toEqual({ ...offered, currentId: 'a', checking: true });
  });

  it('a step with no note on screen does nothing', () => {
    expect(run(null, { type: 'PLACE_REACHED', id: 'b' })).toBeNull();
  });
});

describe('nextStop', () => {
  // The drawn box is the middle one, so the way round passes the end of the document.
  const places = ['a', 'own', 'b', 'c'].map((id, pageIndex) => ({ id, pageIndex }));
  const from = (walk: Partial<PlacesWalk>, covered: string[] = []) => ({ places, ownId: 'own', coveredIds: new Set(covered), walk: { ...offered, ...walk } });

  it('goes on from the drawn box, then round to the pages before it', () => {
    expect(nextStop(from({}))).toBe('b');
    expect(nextStop(from({ currentId: 'c' }, ['b', 'c']))).toBe('a');
  });

  it('passes what is covered or skipped, and never stops at the drawn box', () => {
    expect(nextStop(from({ currentId: 'b', skipped: ['c'] }, ['b']))).toBe('a');
    expect(nextStop(from({ currentId: 'b' }, ['a', 'b', 'c']))).toBeNull();
  });

  it('Skip never lands on the place it leaves', () => {
    expect(nextStop(from({ currentId: 'c' }, ['a', 'b']), 'c')).toBeNull();
  });

  it('looking again stops at every place, the drawn box included', () => {
    expect(nextStop(from({ currentId: 'a', checking: true }, ['a', 'b', 'c']))).toBe('own');
    expect(nextStop(from({ currentId: 'c', checking: true }, ['a', 'b', 'c']))).toBe('a');
  });

  it('counts only what is still to decide on', () => {
    expect(waitingPlaces(from({ skipped: ['a'] }, ['b'])).map(({ id }) => id)).toEqual(['c']);
  });
});
