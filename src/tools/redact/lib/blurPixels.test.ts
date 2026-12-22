import { describe, expect, it } from 'vitest';
import { blurPixels } from './blurPixels.ts';

/** An opaque grey picture, one value per pixel from `shade`. */
function picture(width: number, height: number, shade: (x: number, y: number) => number) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    data.fill(shade(i % width, Math.floor(i / width)), i * 4, i * 4 + 3);
    data[i * 4 + 3] = 255;
  }
  return { data, width, height };
}

const shadeAt = ({ data, width }: ReturnType<typeof picture>, x: number, y: number) => data[(y * width + x) * 4];
const row = (image: ReturnType<typeof picture>, y: number) => Array.from({ length: image.width }, (_, x) => shadeAt(image, x, y));

describe('blurPixels', () => {
  it.each([3, 10.8, 40])('softens a hard edge the way a CSS blur of %spx does, across and down', (radius) => {
    const size = 2 * Math.ceil(radius * 4);
    const across = picture(size, 8, (x) => (x < size / 2 ? 0 : 255));
    const down = picture(8, size, (_, y) => (y < size / 2 ? 0 : 255));
    blurPixels(across, radius);
    blurPixels(down, radius);

    const line = row(across, 4);
    // A Gaussian edge: half way at the edge itself, 15.9% one deviation before it, 84.1% one after.
    const at = (deviations: number) => line[Math.round(size / 2 + deviations * radius - 0.5)] / 255;
    expect(at(-1)).toBeCloseTo(0.159, 1);
    expect((line[size / 2 - 1] + line[size / 2]) / 2 / 255).toBeCloseTo(0.5, 2);
    expect(at(1)).toBeCloseTo(0.841, 1);
    expect(Array.from({ length: size }, (_, y) => shadeAt(down, 4, y))).toEqual(line);
  });

  it('leaves nothing to read of strokes finer than its radius', () => {
    const data = picture(200, 20, (x) => (x % 10 < 4 ? 0 : 255));
    blurPixels(data, 10.8);
    const inner = row(data, 10).slice(40, 160);
    expect(Math.max(...inner) - Math.min(...inner)).toBeLessThanOrEqual(3);
  });

  it('never hands a picture back as it was, however small the radius', () => {
    const data = picture(20, 20, (x) => (x < 10 ? 0 : 255));
    blurPixels(data, 0.2);
    expect(shadeAt(data, 9, 10)).toBeGreaterThan(0);
  });

  it('keeps a flat colour flat up to the edges, each channel its own, and opaque', () => {
    const data = new Uint8ClampedArray(Array.from({ length: 12 * 9 }, () => [200, 30, 90, 255]).flat());
    const before = data.slice();
    blurPixels({ data, width: 12, height: 9 }, 30);
    expect(data).toEqual(before);
  });
});
