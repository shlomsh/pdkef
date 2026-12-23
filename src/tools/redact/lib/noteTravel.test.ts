import { describe, expect, it } from 'vitest';
import { eased, restTop, travelMs, underBar } from './noteTravel.ts';

const room = { top: 130, bottom: 800, noteHeight: 48, placeHeight: 40 };

describe('restTop', () => {
  it('keeps the note where it is on the screen', () => {
    expect(restTop(400, room)).toBe(400);
  });

  it('comes down when the words above it would sit under the toolbar', () => {
    expect(restTop(100, room)).toBe(170);
  });

  it('comes up when it would hang over the bottom edge', () => {
    expect(restTop(790, room)).toBe(752);
  });

  it('puts the words first where there is no room for both', () => {
    expect(restTop(400, { ...room, bottom: 150 })).toBe(170);
  });
});

describe('underBar', () => {
  it.each([
    ['clear of it', { top: 400, bottom: 420 }, false],
    ['reaching under it', { top: 690, bottom: 710 }, true],
    ['wholly under it', { top: 750, bottom: 770 }, true],
    ['scrolled away above', { top: -90, bottom: -70 }, false],
    ['further down, off the screen', { top: 900, bottom: 920 }, false],
  ])('words %s', (_where, words, hidden) => {
    expect(underBar(words, 700, 800)).toBe(hidden);
  });
});

describe('the pace', () => {
  it('grows with the distance, either way, up to a second', () => {
    expect(travelMs(-400)).toBe(travelMs(400));
    expect(travelMs(400)).toBeLessThan(travelMs(1200));
    expect(travelMs(50_000)).toBe(900);
  });

  it('starts and ends at rest', () => {
    expect([eased(0), eased(0.5), eased(1)]).toEqual([0, 0.5, 1]);
  });
});
