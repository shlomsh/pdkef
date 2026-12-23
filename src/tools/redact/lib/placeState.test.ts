import { describe, expect, it } from 'vitest';
import type { ActionHistoryEntry } from '#editor/model/actionHistory.ts';
import type { FindMatch } from './find/types.ts';
import { boxOver, deletionOf, glyphPage, pieceAt, strokeOver } from './glyphPages.test-helper.ts';
import { placeLookup } from './placesLeft.ts';
import { isCoveredState, placeStates, type PlaceState } from './placeState.ts';
import type { RedactElement } from './redactElements.ts';

const NAME = 'Dana Example';
const lookup = placeLookup([glyphPage(0, { str: NAME }), glyphPage(1, { str: NAME }), glyphPage(2, { str: NAME })]);
const [, second] = lookup.search(NAME) as [FindMatch, FindMatch, FindMatch];
const sized = (id: string, after: object) => [{ operation: 'update', updates: [{ id, before: {}, after }] }] as unknown as ActionHistoryEntry<RedactElement>[];
const stateOf = (elements: RedactElement[], more: Partial<Parameters<typeof placeStates>[0]> = {}) => (
  placeStates({ elements, past: [], skipped: [], deletedIds: new Set(), isHidden: lookup.isHidden, around: lookup.around, ...more }));
const own = boxOver('own', 0, 12);
const piece = pieceAt('p', 1, NAME);

describe('placeStates: what has been done about a place (PDK-233)', () => {
  it.each<[string, RedactElement[], Partial<Parameters<typeof placeStates>[0]>, PlaceState]>([
    ['nothing', [], {}, 'open'],
    ['a box over all of it', [boxOver('b', 1, 12)], {}, 'hidden'],
    ['a brush stroke over all of it', [strokeOver('b', 1, 12)], {}, 'hidden'],
    ['a box over most of it', [boxOver('b', 1, 10)], {}, 'mostly'],
    ['a box over one word of it: the rest can still be read', [boxOver('b', 1, 4)], {}, 'open'],
    ['a box over half of it, made that size by hand', [boxOver('b', 1, 7)], { past: sized('b', { width: 8 }) }, 'sized'],
    ['a box over half of it, moved by hand', [boxOver('b', 1, 7)], { past: sized('b', { left: 16 }) }, 'sized'],
    ['a box over a little of it, made that size by hand', [boxOver('b', 1, 4)], { past: sized('b', { width: 5 }) }, 'open'],
    ['a box over half of it, whose colour was changed', [boxOver('b', 1, 7)], { past: sized('b', { color: '#ffffff' }) }, 'open'],
    ['a box over half of it, with another box sized by hand', [boxOver('b', 1, 7)], { past: sized('own', { width: 8 }) }, 'open'],
    ['a deletion', [deletionOf(piece)], {}, 'deleted'],
    ['a deletion under a box', [deletionOf(piece), boxOver('b', 1, 12)], {}, 'hidden'],
    ['Skip', [], { skipped: [second.id] }, 'skipped'],
    ['Skip, and a box after all', [boxOver('b', 1, 12)], { skipped: [second.id] }, 'hidden'],
    ['the same on another page', [boxOver('b', 2, 12), deletionOf(pieceAt('p', 2, NAME))], { past: sized('b', { width: 20 }), skipped: ['2:0-12'] }, 'open'],
  ])('after %s', (_done, elements, more, state) => {
    expect(stateOf([own, ...elements], more)(second)).toBe(state);
  });

  it('a box\'s own words sticking out are still said for that box, unless it was sized by hand', () => {
    const most = boxOver('b', 1, 10);
    expect(stateOf([most])(second, { markId: 'b' })).toBe('open');
    expect(stateOf([most], { past: sized('b', { width: 11 }) })(second, { markId: 'b' })).toBe('sized');
  });

  it('is mostly covered by a box whose own words are more than the place', () => {
    const longer = `${NAME} Street`;
    const pages = placeLookup([glyphPage(0, { str: longer }), glyphPage(1, { str: longer })]);
    const name = pages.search(NAME).find(({ pageIndex }) => pageIndex === 1)!;
    const states = placeStates({ elements: [boxOver('a', 0, 19), boxOver('b', 1, 17)], past: [], skipped: [], deletedIds: new Set(), isHidden: () => false, around: pages.around });
    expect(states(name)).toBe('mostly');
  });

  it('is deleted once everything a deletion would take out there is', () => {
    const [name, more] = [pieceAt('p', 1, 'Dana Exam'), pieceAt('q', 1, 'ple')];
    const at = (...deletedIds: string[]) => stateOf([deletionOf(name)], { deletedIds: new Set(deletedIds) })(second, { pieces: [name, more] });
    expect([at('p'), at('p', 'q')]).toEqual(['open', 'deleted']);
  });

  describe('a picture, which holds no words', () => {
    const logo: FindMatch = { id: 'logo', pageIndex: 1, start: 0, end: 0, text: '', boxes: [{ left: 10, top: 10, width: 20, height: 10 }] };
    const over = (more: object) => stateOf([boxOver('b', 1, 12, 700, { left: 10, top: 10, width: 20, height: 10, ...more })])(logo);

    it('is hidden once no more than a hairline of it shows', () => {
      expect([over({}), over({ width: 19.7 }), over({ width: 18 })]).toEqual(['hidden', 'hidden', 'open']);
    });

    it('is not dealt with by a box over the first words of its page, nor by words deleted from on top of it', () => {
      expect(stateOf([boxOver('b', 1, 12)])(logo)).toBe('open');
      expect(stateOf([{ ...deletionOf(piece), left: 0, top: 0, width: 100, height: 100 } as RedactElement])(logo)).toBe('open');
    });
  });

  it('covered is hidden, or settled by the person\'s own box', () => {
    const all: PlaceState[] = ['hidden', 'deleted', 'sized', 'mostly', 'skipped', 'open'];
    expect(all.filter(isCoveredState)).toEqual(['hidden', 'sized', 'mostly']);
  });
});
