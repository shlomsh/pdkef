import { describe, expect, it } from 'vitest';
import { nextStop, placesAfter, quietAfter, waitingPlaces, type PlacesWalk } from './placesWalk.ts';

const elements = [{ id: 'mark' }];
const offered: PlacesWalk = { markId: 'mark', offering: true, currentId: null, skipped: [], checking: false, settled: false };
const run = (walk: PlacesWalk | null, ...actions: Parameters<typeof placesAfter>[1][]) => (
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

  it.each(['PLACES_CLOSED', 'FILE_INITIALIZED', 'TOOL_ARMED', 'DRAW_STARTED', 'ESCAPED', 'EXPORT_STARTED'])('%s ends it', (type) => {
    expect(run(offered, { type })).toBeNull();
  });

  it.each(['EDIT_COMMITTED', 'BOX_SELECTED', 'SELECTION_CLEARED', 'ANNOUNCED', 'FULLSCREEN_CHANGED', 'UNDO'])('%s leaves it as it is', (type) => {
    expect(run(offered, { type })).toBe(offered);
  });

  it('ends with a click on the page only once nothing is left to decide', () => {
    const settled = run(offered, { type: 'PLACES_SETTLED', settled: true });
    expect(settled).toEqual({ ...offered, settled: true });
    expect(run(settled, { type: 'SELECTION_CLEARED' })).toBeNull();
    expect(run(settled, { type: 'PLACES_SETTLED', settled: false }, { type: 'SELECTION_CLEARED' })).toEqual(offered);
  });

  it('is picked up at a box that is selected when there is no note', () => {
    expect(run(null, { type: 'BOX_SELECTED', id: 'mark' })).toEqual({ ...offered, offering: false });
  });

  it('is not picked up when the keyboard lets go of a box, which selects none', () => {
    expect(run(null, { type: 'BOX_SELECTED', id: '' })).toBeNull();
  });

  it('knows when it was asked for from elsewhere, also at the place it is already at, until it is picked up at a box', () => {
    const [first, again] = [{}, {}];
    const called = run(offered, { type: 'PLACE_REACHED', id: 'b', summons: first });
    expect(called?.summons).toBe(first);
    expect(run(called, { type: 'PLACES_RESUMED', markId: 'mark' }, { type: 'PLACE_REACHED', id: 'b', summons: again })?.summons).toBe(again);
    expect(run(called, { type: 'PLACES_RESUMED', markId: 'mark' })?.summons).toBeUndefined();
  });

  it('is picked up at another box when told to', () => {
    expect(run({ ...offered, currentId: 'b', skipped: ['a'] }, { type: 'PLACES_RESUMED', markId: 'mark' })).toEqual({ ...offered, offering: false, skipped: ['a'] });
  });

  it('picked up after it was closed, still knows what was skipped; a new box starts with nothing skipped', () => {
    expect(placesAfter(null, { type: 'BOX_SELECTED', id: 'mark' }, elements, ['a'])).toEqual({ ...offered, offering: false, skipped: ['a'] });
    expect(placesAfter(null, { type: 'PLACES_OFFERED', markId: 'mark' }, elements, ['a'])).toEqual(offered);
  });

  it('is not picked up at a box it was closed at, until it is asked for again', () => {
    const quiet = quietAfter([], { type: 'PLACES_CLOSED', at: ['mark'] });
    expect(quiet).toEqual(['mark']);
    expect(placesAfter(null, { type: 'BOX_SELECTED', id: 'mark' }, elements, [], quiet)).toBeNull();
    expect(placesAfter(null, { type: 'PLACES_RESUMED', markId: 'mark' }, elements, [], quiet)).toEqual({ ...offered, offering: false });
    // Moving on, or a step of the way round, changes nothing; Show me from outside and another file do.
    for (const type of ['PLACES_CLOSED', 'PLACE_REACHED', 'BOX_SELECTED']) expect(quietAfter(quiet, { type })).toBe(quiet);
    expect(quietAfter(quiet, { type: 'PLACE_REACHED', id: 'b', summons: {} })).toEqual([]);
    expect(quietAfter(quiet, { type: 'FILE_INITIALIZED' })).toEqual([]);
  });

  it('ends once the drawn box is gone', () => {
    expect(placesAfter(offered, { type: 'UNDO' }, [])).toBeNull();
  });

  it('remembers what was skipped, also when it goes round again', () => {
    const skipped = run(offered, { type: 'PLACE_REACHED', id: 'b' }, { type: 'PLACE_REACHED', id: 'c', skipped: 'b' });
    expect(skipped).toEqual({ ...offered, offering: false, currentId: 'c', skipped: ['b'] });
    expect(run(skipped, { type: 'PLACE_REACHED', id: 'a', checking: true })).toEqual({ ...offered, offering: false, currentId: 'a', skipped: ['b'], checking: true });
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
