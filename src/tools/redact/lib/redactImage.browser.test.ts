import { describe, expect, it } from 'vitest';
import exif6Url from '../../../lib/__fixtures__/photo-exif-6.jpg?url';
import { redactImage } from './redactImage.ts';
import type { RedactElement } from './redactElements.ts';

const W = 40;
const H = 20;

/** A W x H PNG: left half red, right half blue. */
async function sourcePng() {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, W / 2, H);
  ctx.fillStyle = '#0000ff';
  ctx.fillRect(W / 2, 0, W / 2, H);
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'));
  return blob.arrayBuffer();
}

const box = (type: string, left: number, top: number, width: number, height: number, extra: object = {}) =>
  ({ id: type, pageIndex: 0, type, left, top, width, height, ...extra }) as unknown as RedactElement;

async function pixels(blob: Blob) {
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  return { width: bitmap.width, height: bitmap.height, data: ctx.getImageData(0, 0, bitmap.width, bitmap.height).data };
}
const at = (p: { width: number; data: Uint8ClampedArray }, x: number, y: number) => [...p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)];

describe('redactImage', () => {
  it('returns a PNG of the same size, boxes painted, every other pixel byte-identical to the source', async () => {
    const bytes = await sourcePng();
    const before = await pixels(new Blob([bytes], { type: 'image/png' }));
    // Blackout over x 10..20, y 5..15 (25%..50% across, 25%..75% down).
    const out = await redactImage({ bytes, type: 'image/png' }, [box('blackout', 25, 25, 25, 50)]);
    expect(out.type).toBe('image/png');
    const after = await pixels(out);
    expect([after.width, after.height]).toEqual([W, H]);
    expect(at(after, 15, 10)).toEqual([0, 0, 0, 255]);
    let changed = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const inside = x >= 10 && x < 20 && y >= 5 && y < 15;
        if (inside) continue;
        if (at(after, x, y).join() !== at(before, x, y).join()) changed++;
      }
    }
    expect(changed, 'pixels outside the box that differ').toBe(0);
  });

  it('a Whiteout box paints its colour', async () => {
    const bytes = await sourcePng();
    const out = await redactImage({ bytes, type: 'image/png' }, [box('whiteout', 0, 0, 50, 100, { color: '#00ff00' })]);
    expect(at(await pixels(out), 5, 5)).toEqual([0, 255, 0, 255]);
  });

  it('a Delete element changes nothing', async () => {
    const bytes = await sourcePng();
    const before = await pixels(new Blob([bytes], { type: 'image/png' }));
    const out = await redactImage({ bytes, type: 'image/png' }, [box('delete', 0, 0, 100, 100)]);
    const after = await pixels(out);
    expect(Array.from(after.data)).toEqual(Array.from(before.data));
  });

  it('a JPEG comes back as a JPEG of the same size', async () => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    canvas.getContext('2d')!.fillRect(0, 0, W, H);
    const jpeg = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/jpeg'));
    const out = await redactImage({ bytes: await jpeg.arrayBuffer(), type: 'image/jpeg' }, [box('blackout', 0, 0, 10, 10)]);
    expect(out.type).toBe('image/jpeg');
    const after = await pixels(out);
    expect([after.width, after.height]).toEqual([W, H]);
  });

  it('a JPEG with EXIF orientation 6 is saved the way it was shown: width and height swapped', async () => {
    const bytes = await (await fetch(exif6Url)).arrayBuffer();
    const stored = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }), { imageOrientation: 'none' });
    const out = await redactImage({ bytes, type: 'image/jpeg' }, []);
    const after = await pixels(out);
    expect([after.width, after.height]).toEqual([stored.height, stored.width]);
  });
});
