import { describe, expect, it } from 'vitest';
import type { ActionHistoryEntry } from '#editor/model/actionHistory.ts';
import type { FindMatch } from './find/types.ts';
import type { RedactCoverElement, RedactElement } from './redactElements.ts';
import { settledPlaces } from './settledPlaces.ts';

const place = (pageIndex: number, start: number, end: number): FindMatch => ({
  id: `${pageIndex}:${start}-${end}`, pageIndex, start, end, text: '', boxes: [{ left: 10, top: 10, width: 20, height: 2 }],
});
const box = (id: string, pageIndex: number, width: number) => ({ id, type: 'blackout', pageIndex, left: 10, top: 9, width, height: 4 }) as RedactCoverElement;
const changed = (id: string, after: object) => [{ operation: 'update', updates: [{ id, before: {}, after }] }] as unknown as ActionHistoryEntry<RedactElement>[];

describe('settledPlaces', () => {
  const at = place(1, 0, 12);
  const nowhere = () => null;

  it('is a place half under a box that was moved or resized by hand', () => {
    const settled = (width: number, after: object, id = 'b') => settledPlaces({ covers: [box('b', 1, width)], past: changed(id, after), around: nowhere })(at);
    expect(settled(12, { width: 12 })).toBe(true);
    expect(settled(12, { left: 10 })).toBe(true);
    expect(settled(8, { width: 8 })).toBe(false);
    expect(settled(12, { color: '#ffffff' })).toBe(false);
    expect(settled(12, { width: 12 }, 'other')).toBe(false);
  });

  it('is a place whose words another box is over, but not for the box the note is about', () => {
    const over = (own: FindMatch, markId?: string) => settledPlaces({
      covers: [box('b', 1, 12)], past: [], around: () => ({ places: [place(0, 0, 12), own], ownId: own.id, everyPage: false }), markId,
    })(at);
    expect(over(at)).toBe(true);
    expect(over(place(1, 0, 20))).toBe(true);
    // Over a part of the words only: the rest can still be read.
    expect(over(place(1, 0, 4))).toBe(false);
    expect(over(at, 'b')).toBe(false);
  });

  it('is never a logo, which holds no words, because of a box over the first words on its page', () => {
    const logo = { ...place(1, 0, 0), id: 'picture' };
    const name = place(1, 0, 12);
    expect(settledPlaces({
      covers: [box('b', 1, 12)], past: [], around: () => ({ places: [place(0, 0, 12), name], ownId: name.id, everyPage: false }),
    })(logo)).toBe(false);
  });

  it('is never one on another page', () => {
    expect(settledPlaces({ covers: [box('b', 0, 20)], past: changed('b', { width: 20 }), around: nowhere })(at)).toBe(false);
  });
});
