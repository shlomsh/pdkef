import { describe, expect, it } from 'vitest';
import { revealScroll } from './revealPage.ts';

// Shlomi, 2026-12-17: a tap on a file chip brings that file's first page up,
// just under the pinned name line and chips, with its file caption above it.
describe('revealScroll', () => {
  const view = { pinnedBottom: 190, viewportHeight: 844, caption: 32 };

  it('scrolls down to a first page below the screen', () => {
    expect(revealScroll({ top: 1500, bottom: 1660 }, view)).toBe(1500 - 190 - 32);
  });

  it('scrolls back up to a first page hidden under the pinned rows', () => {
    expect(revealScroll({ top: 100, bottom: 260 }, view)).toBe(100 - 190 - 32);
  });

  it('leaves a first page that is already in full view where it is', () => {
    expect(revealScroll({ top: 400, bottom: 560 }, view)).toBe(0);
  });

  it('scrolls a page that is cut at the bottom of the screen', () => {
    expect(revealScroll({ top: 760, bottom: 920 }, view)).toBe(760 - 190 - 32);
  });
});
