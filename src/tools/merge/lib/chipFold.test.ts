import { describe, expect, it } from 'vitest';
import { visibleChipCount } from './chipFold.ts';

// Shlomi, 2026-12-17: on a phone the file chips get two rows at most; past
// that, "+N more" opens the rest. The shown chips, then "+N more" when some
// are folded, then the items after them (Add files, Download) flow in one
// wrapping row of the given width.
describe('visibleChipCount', () => {
  const fit = (chips: number[], width = 335) => visibleChipCount({ chips, more: 80, after: [70], width, gap: 6, rows: 2 });

  it('shows every chip when they and the items after them fit in two rows', () => {
    expect(fit([100, 100, 100, 100, 100])).toBe(5);
  });

  it('folds the rest behind "+N more", keeping "+N more" and the items after it inside two rows', () => {
    // Row 1: 100 100 100. Row 2: 100 + 80 + 70 with gaps fits; a fifth chip would push Add to row 3.
    expect(fit([100, 100, 100, 100, 100, 100, 100])).toBe(4);
  });

  it('never shows fewer than one chip, however narrow the row', () => {
    expect(fit([300, 300, 300], 120)).toBe(1);
  });

  it('gives a chip wider than the row a row of its own', () => {
    expect(fit([400, 100])).toBe(2);
  });

  it('has nothing to fold for no chips', () => {
    expect(fit([])).toBe(0);
  });

  it('shows every chip before the row has been laid out', () => {
    expect(fit([100, 100, 100, 100, 100, 100, 100], 0)).toBe(7);
  });
});
