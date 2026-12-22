import { describe, expect, it } from 'vitest';
import { isMostlySolid } from './solidPicture.ts';

/** RGBA pixels whose alpha is given one by one. */
const pixels = (alphas: number[]) => new Uint8ClampedArray(alphas.flatMap((alpha) => [0, 0, 0, alpha]));
const share = (solid: number) => pixels(Array.from({ length: 100 }, (_, i) => (i < solid ? 255 : 0)));

describe('isMostlySolid', () => {
  it('a photo that kept its paper is solid, and ink on a clear ground is not', () => {
    expect(isMostlySolid(share(100))).toBe(true);
    expect(isMostlySolid(share(80))).toBe(true);
    expect(isMostlySolid(share(30))).toBe(false);
    expect(isMostlySolid(share(0))).toBe(false);
  });

  it('a picture you can see through is not solid', () => {
    expect(isMostlySolid(pixels(Array.from({ length: 100 }, () => 60)))).toBe(false);
  });
});
