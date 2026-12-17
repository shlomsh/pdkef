import { describe, expect, it } from 'vitest';
import { twoRowWidth } from './chipRows.ts';

// Shlomi, 2026-12-17: on a phone the file chips take two rows, never more.
// When they fit the card, the rows look as they always did; past that, the
// two rows grow wider than the card and slide sideways, still reading left to
// right, row by row. The chips, then Add, flow in one wrapping row.
describe('twoRowWidth', () => {
  const rows = (chips: number[], width = 335) => twoRowWidth({ chips, after: [70], width, gap: 6, rows: 2 });

  it('keeps the card width when every chip and Add fit in two rows', () => {
    expect(rows([100, 100, 100, 100, 100])).toBe(335);
  });

  it('widens the rows just enough for two of them when they do not fit', () => {
    // 7 chips + Add = 770 + 7 gaps; two rows of four: 100x4 + 3 gaps = 418,
    // and the second row 100x3 + 70 + 3 gaps = 388.
    expect(rows([100, 100, 100, 100, 100, 100, 100])).toBe(418);
  });

  it('never takes more than two rows, however many chips there are', () => {
    const width = rows(Array.from({ length: 100 }, () => 100));
    expect(width).toBeGreaterThan(335 * 10);
    expect(width).toBeLessThanOrEqual(50 * 106 + 70);
  });

  it('keeps the card width for no chips, and before layout', () => {
    expect(rows([])).toBe(335);
    expect(rows([100, 100, 100, 100, 100, 100, 100], 0)).toBe(0);
  });
});
