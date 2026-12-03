import { describe, expect, it } from 'vitest';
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

  it('a JPEG with EXIF orientation 6 is saved the way it was shown: turned clockwise, boxes where they were drawn', async () => {
    // Stored 40 x 20, red left and blue right, tagged 6: shown 20 x 40, red on top. The reference is built here, not
    // decoded, since Chrome reads `imageOrientation: 'none'` as 'from-image' and a decoded reference turns with the bug.
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, W / 2, H);
    ctx.fillStyle = '#0000ff';
    ctx.fillRect(W / 2, 0, W / 2, H);
    const plain = new Uint8Array(await (await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.95))).arrayBuffer());
    const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
    const tagged = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, exif.length + 2, ...exif, ...plain.slice(2)]);

    // Blackout over the shown bottom quarter (the blue end).
    const out = await redactImage({ bytes: tagged.buffer, type: 'image/jpeg' }, [box('blackout', 0, 75, 100, 25)]);
    const after = await pixels(out);
    expect([after.width, after.height]).toEqual([H, W]);
    const [r, g, b] = at(after, H / 2, 5);
    expect(r > 200 && g < 60 && b < 60, `top is red, got ${[r, g, b]}`).toBe(true);
    const [r2, g2, b2] = at(after, H / 2, W / 2 + 4);
    expect(b2 > 200 && r2 < 60 && g2 < 60, `below the middle is blue, got ${[r2, g2, b2]}`).toBe(true);
    expect(at(after, H / 2, W - 3).slice(0, 3).every((v) => v < 30), 'the bottom quarter is black').toBe(true);
  });

  it('a PNG with an eXIf orientation is saved as stored, the way its page showed it', async () => {
    // Chrome turns a PNG by its eXIf chunk, while the page Redact shows (pdf-lib's PNG) never does.
    const plain = new Uint8Array(await sourcePng());
    const table = Array.from({ length: 256 }, (_, n) => {
      let k = n;
      for (let j = 0; j < 8; j++) k = k & 1 ? 0xedb88320 ^ (k >>> 1) : k >>> 1;
      return k >>> 0;
    });
    const crc = (bytes: number[]) => (bytes.reduce((v, y) => table[(v ^ y) & 255] ^ (v >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;
    const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
    const body = [0x65, 0x58, 0x49, 0x66, ...tiff];
    const sum = crc(body);
    const exif = [0, 0, 0, tiff.length, ...body, sum >>> 24, (sum >>> 16) & 255, (sum >>> 8) & 255, sum & 255];
    const afterIhdr = 8 + 8 + 13 + 4;
    const tagged = new Uint8Array([...plain.slice(0, afterIhdr), ...exif, ...plain.slice(afterIhdr)]);

    const out = await redactImage({ bytes: tagged.buffer, type: 'image/png' }, []);
    const after = await pixels(out);
    expect([after.width, after.height]).toEqual([W, H]);
    expect(at(after, 5, H / 2)).toEqual([255, 0, 0, 255]);
  });
});
