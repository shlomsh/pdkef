import { describe, expect, it } from 'vitest';
import { englishRedactMessages } from '../messages.ts';
import { noteEnding, placesNoteView } from './placesNote.ts';

/** `own` sits on page index `ownPage`; the others are p1, p2... on the given page indexes. */
const places = (others: number[], ownPage = 0) => [
  { id: 'own', pageIndex: ownPage },
  ...others.map((pageIndex, i) => ({ id: `p${i + 1}`, pageIndex })),
];

type PlacesNoteInput = Parameters<typeof placesNoteView>[0];
interface Case extends Partial<Omit<PlacesNoteInput, 'walk'>> { places: PlacesNoteInput['places']; walk?: Partial<PlacesNoteInput['walk']> }
const view = ({ walk = {}, ...input }: Case) => placesNoteView(
  { ownId: 'own', coveredIds: new Set(['own']), skippedIds: new Set(), everyPage: false, canUndo: false, tool: 'Blackout', ...input, walk: { markId: 'mark', offering: true, currentId: null, checking: false, settled: false, ...walk } },
  englishRedactMessages,
);
const at = (currentId: string, others: number[], covered: string[] = [], more: Partial<Case> = {}) => (
  view({ places: places(others), coveredIds: new Set(['own', ...covered]), ...more, walk: { offering: false, currentId, ...more.walk } })
);

const show = { id: 'show', label: 'Show me', primary: true };
const peek = { id: 'peek', label: 'Peek' };

describe('placesNoteView, the note', () => {
  it('says nothing when the words are nowhere else', () => {
    expect(view({ places: places([]) })).toBeNull();
  });

  it('says so when a box covers the last place, even for words on every page', () => {
    expect(view({ places: places([1]), coveredIds: new Set(['own', 'p1']), everyPage: true })).toEqual({
      text: 'Both covered', actions: [{ id: 'next', label: 'Next', primary: true }, peek],
    });
  });

  it.each(['Blur', 'Whiteout'])('names its buttons after the tool that was used: %s', (tool) => {
    expect(view({ places: places([2]), tool })!.actions[1]!.label).toBe(tool);
    expect(view({ places: places([2, 6]), tool })!.actions[1]!.label).toBe(`${tool} both`);
    expect(at('p1', [1, 2, 3], [], { tool })!.actions.map((a) => a.label)).toEqual([tool, 'Skip', `${tool} all 3`]);
  });

  it('offers to cover them all in one spot when the words are on every page', () => {
    expect(view({ places: places([1, 2]), everyPage: true })).toEqual({
      text: 'On every page, in the same spot',
      actions: [{ id: 'repeat', label: 'Blackout both', primary: true }, { id: 'show', label: 'Show me' }],
    });
    expect(view({ places: places([1, 2, 3]), everyPage: true })!.actions[0]!.label).toBe('Blackout all 3');
    expect(view({ places: places([1, 2]), everyPage: true, coveredIds: new Set(['own', 'p1']) })!.actions[0]!.label).toBe('Blackout');
  });

  it('names the one other page', () => {
    expect(view({ places: places([2]) })).toEqual({
      text: 'Also on page 3',
      actions: [show, { id: 'coverAll', label: 'Blackout' }],
    });
  });

  it('lists two or three other pages, one place each', () => {
    expect(view({ places: places([2, 6]) })).toEqual({
      text: 'Also on pages 3 and 7',
      actions: [show, { id: 'coverAll', label: 'Blackout both' }],
    });
    expect(view({ places: places([1, 4, 8]) })).toEqual({
      text: 'Also on pages 2, 5 and 9',
      actions: [show, { id: 'coverAll', label: 'Blackout all 3' }],
    });
  });

  it('counts places past three pages, two on a page, or one on the own page', () => {
    expect(view({ places: places([1, 2, 3, 4]) })!.text).toBe('Also in 4 other places');
    expect(view({ places: places([2, 2]) })!.text).toBe('Also in 2 other places');
    expect(view({ places: places([0, 2]) })!.text).toBe('Also in 2 other places');
    expect(view({ places: places([0]) })).toEqual({
      text: 'Also in 1 other place',
      actions: [show, { id: 'coverAll', label: 'Blackout' }],
    });
  });

  it('with more than three places open, offers only to show them', () => {
    expect(view({ places: places([1, 2, 3, 4]) })!.actions).toEqual([show]);
    expect(view({ places: places([1, 2, 3, 4]), coveredIds: new Set(['own', 'p1']) })!.actions.map((a) => a.id)).toEqual(['show', 'coverAll']);
  });

  it('keeps the offers for words on every page, however many there are', () => {
    const many = places([1, 2, 3, 4]);
    expect(view({ places: many, everyPage: true })!.actions.map((a) => a.id)).toEqual(['repeat', 'show']);
    expect(view({ places: many, everyPage: true, tool: 'Delete', alone: new Set(many.map((p) => p.id)) })!.actions.map((a) => a.id)).toEqual(['show', 'coverAll']);
  });

  it('counts only the open places', () => {
    expect(view({ places: places([1, 2]), coveredIds: new Set(['own', 'p1']) })!.text).toBe('Also on page 3');
  });
});

describe('placesNoteView, going through them', () => {
  const next = { id: 'next', label: 'Next', primary: true };
  const undo = { id: 'undo', label: 'Undo' };

  it('picked up again at a covered box, goes on to the next from there', () => {
    const resumed = { offering: false, currentId: null };
    expect(view({ places: places([1, 2]), coveredIds: new Set(['own', 'p1']), walk: resumed })).toEqual({ text: '1 of 3, covered', actions: [next, peek] });
    expect(view({ places: places([1, 2]), coveredIds: new Set(['own', 'p1', 'p2']), walk: resumed })).toEqual({ text: 'All 3 covered', actions: [next, peek] });
  });

  it('says nothing for a place it does not have', () => {
    expect(at('gone', [1])).toBeNull();
  });

  it('on an open place offers cover, skip and, with two or more waiting, all of them', () => {
    expect(at('p1', [1, 2])).toEqual({
      text: '2 of 3',
      actions: [
        { id: 'cover', label: 'Blackout', primary: true },
        { id: 'skip', label: 'Skip' },
        { id: 'coverAll', label: 'Blackout both' },
      ],
    });
    expect(at('p1', [1])!.actions.map((a) => a.id)).toEqual(['cover', 'skip']);
  });

  it('counts a skipped place out of the rest', () => {
    expect(at('p2', [1, 2], [], { skippedIds: new Set(['p1']) })!.actions.map((a) => a.id)).toEqual(['cover', 'skip']);
  });

  it('on a covered place with others waiting offers the next one and a look under the box', () => {
    expect(at('p1', [1, 2], ['p1'])).toEqual({ text: '2 of 3, covered', actions: [next, peek] });
  });

  it('offers Undo right after a cover, and not after anything else', () => {
    expect(at('p1', [1, 2], ['p1'], { canUndo: true })!.actions).toEqual([next, peek, undo]);
    expect(at('p1', [1], ['p1'], { canUndo: true })!.actions.at(-1)).toEqual(undo);
    // The next place is still open: Undo there would take back a box that is off the screen.
    expect(at('p2', [1, 2], ['p1'], { canUndo: true })!.actions.map((a) => a.id)).not.toContain('undo');
  });

  it('says all are covered, and leads back to the first box', () => {
    const back = { id: 'back', label: 'Back to page 2', primary: true };
    expect(at('p1', [4], ['p1'], { places: places([4], 1) })).toEqual({ text: 'Both covered', actions: [back, peek] });
    expect(at('p2', [1, 2], ['p1', 'p2'])!.text).toBe('All 3 covered');
  });

  it('says how many are covered when some were skipped, with no Peek where nothing is covered', () => {
    expect(at('p2', [1, 2], ['p1'], { skippedIds: new Set(['p2']) })).toEqual({
      text: '2 of 3 covered',
      actions: [{ id: 'back', label: 'Back to page 1', primary: true }],
    });
  });

  it('leads on, not back, when they were all covered from the first box', () => {
    expect(at('own', [1, 2], ['p1', 'p2'])).toEqual({ text: 'All 3 covered', actions: [next, peek] });
  });

  it('keeps Next and Peek while going round again', () => {
    expect(at('own', [1, 2], ['p1', 'p2'], { walk: { checking: true } })).toEqual({ text: '1 of 3, covered', actions: [next, peek] });
    expect(at('p2', [1, 2], ['p1', 'p2'], { walk: { checking: true } })).toEqual({ text: '3 of 3, covered', actions: [next, peek] });
  });

  it('says a place met again was skipped, and still offers to cover it', () => {
    expect(at('p2', [1, 2], ['p1'], { walk: { checking: true }, skippedIds: new Set(['p2']) })).toEqual({
      text: '3 of 3, skipped', actions: [{ id: 'cover', label: 'Blackout', primary: true }, { id: 'next', label: 'Next' }],
    });
    expect(at('p2', [1, 2], ['p1', 'p2'], { walk: { checking: true }, skippedIds: new Set(['p2']) })!.text).toBe('3 of 3, covered');
  });

  it('picked up at a covered box with the rest skipped, says which place it is', () => {
    expect(at('own', [1, 2], ['p1'], { walk: { currentId: null }, skippedIds: new Set(['p2']) })).toEqual({ text: '1 of 3, covered', actions: [next, peek] });
  });

  describe('when the drawn box leaves part of its own words showing', () => {
    const others = new Set(['p1', 'p2']);

    it('never says all are covered, and offers to cover those too', () => {
      expect(at('p2', [1, 2], [], { coveredIds: others })).toMatchObject({ text: '2 of 3 covered', actions: [{ id: 'back' }, peek] });
      expect(at('own', [1, 2], [], { coveredIds: others })).toEqual({ text: '2 of 3 covered', actions: [{ id: 'cover', label: 'Blackout', primary: true }] });
      expect(at('own', [1, 2], [], { coveredIds: others, walk: { checking: true } })).toMatchObject({ text: '1 of 3', actions: [{ id: 'cover' }, { id: 'skip' }] });
    });

    it('does not repeat that box on every page', () => {
      expect(view({ places: places([1, 2]), everyPage: true, coveredIds: new Set() })!.actions.map((a) => a.id)).toEqual(['show', 'coverAll']);
    });
  });
});

describe('noteEnding', () => {
  const ending = (others: number[], walk: Partial<PlacesNoteInput['walk']> = {}, covered: string[] = [], skipped: string[] = []) => noteEnding({
    places: places(others), ownId: 'own', coveredIds: new Set(['own', ...covered]), skippedIds: new Set(skipped),
    walk: { markId: 'mark', offering: true, currentId: null, checking: false, settled: false, ...walk },
  }, englishRedactMessages);

  it('says in words that the places still waiting are left as they are', () => {
    expect(ending([1, 2])).toEqual({ skips: 'Skip all' });
    expect(ending([1, 2, 3], { offering: false, currentId: 'p2' }, ['p1'])).toEqual({ skips: 'Skip all' });
    expect(ending([1])).toEqual({ skips: 'Skip' });
  });

  it('is nothing at the last place waiting, where Skip is there already', () => {
    expect(ending([1, 2], { offering: false, currentId: 'p2' }, ['p1'])).toBeNull();
  });

  it('is a plain close once nothing is waiting', () => {
    expect(ending([1, 2], { offering: false, currentId: 'p2' }, ['p1', 'p2'])).toBe('close');
    expect(ending([1, 2], { offering: false, currentId: 'p2' }, ['p1'], ['p2'])).toBe('close');
  });
});

describe('placesNoteView, after a deletion', () => {
  const all = new Set(['own', 'p1', 'p2']);
  const deleted = { tool: 'Delete', alone: all };

  it('offers to delete the same phrase elsewhere', () => {
    expect(view({ places: places([1]), ...deleted })).toEqual({ text: 'Also on page 2', actions: [show, { id: 'coverAll', label: 'Delete' }] });
    expect(view({ places: places([1, 2]), ...deleted })!.actions[1]!.label).toBe('Delete both');
  });

  it('deletes them all at once on every page too, never as a box in one spot', () => {
    expect(view({ places: places([1, 2]), everyPage: true, ...deleted })).toEqual({
      text: 'On every page, in the same spot', actions: [show, { id: 'coverAll', label: 'Delete both' }],
    });
  });

  it('does not offer all of them when one would take more than the phrase with it', () => {
    const some = { tool: 'Delete', alone: new Set(['own', 'p1']) };
    expect(view({ places: places([1, 2]), ...some })!.actions).toEqual([show]);
    expect(at('p1', [1, 2], [], some)).toEqual({ text: '2 of 3', actions: [{ id: 'cover', label: 'Delete', primary: true }, { id: 'skip', label: 'Skip' }] });
    expect(at('p2', [1, 2], [], some)!.text).toBe('3 of 3, takes the whole line');
  });

  it('says deleted, not covered', () => {
    expect(at('p1', [1, 2], ['p1'], deleted)!.text).toBe('2 of 3, deleted');
    expect(at('p2', [1, 2], ['p1', 'p2'], deleted)!.text).toBe('All 3 deleted');
    expect(at('p1', [1], ['p1'], deleted)!.text).toBe('Both deleted');
    expect(at('p2', [1, 2], ['p2'], { ...deleted, skippedIds: new Set(['p1']) })!.text).toBe('2 of 3 deleted');
  });
});
