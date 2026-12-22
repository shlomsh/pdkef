import { describe, expect, it } from 'vitest';
import { otsu } from './brightRegion.ts';

describe('otsu', () => {
  it('splits two levels between them', () => {
    const threshold = otsu(Float32Array.from([50, 50, 50, 200, 200, 200]));
    expect(threshold).toBeGreaterThanOrEqual(50);
    expect(threshold).toBeLessThan(200);
  });

  it('says -1 for an image with a single level', () => {
    expect(otsu(new Float32Array(16).fill(128))).toBe(-1);
  });
});
