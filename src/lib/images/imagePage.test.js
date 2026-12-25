import fs from 'fs';
import path from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { addImagePage, jpegOrientation, jpegAsStored, pngAsStored, placeImage, PAGE_SIZES, UnreadableImageError, UnsupportedImageError } from './imagePage.js';
import { redrawAsPng } from './pngRedraw.ts';

// The damaged-PNG cases that need the browser's redraw run in src/test/cross-tool/pngRedraw.browser.test.ts; here the spy only sees it is not called.
vi.mock('./pngRedraw.ts', { spy: true });

const fixture = (name) => new Uint8Array(fs.readFileSync(path.resolve(__dirname, '../__fixtures__', name)));

describe('addImagePage', () => {
  it('adds one page sized to a JPEG pixel for pixel (60x40 photo)', async () => {
    const doc = await PDFDocument.create();
    const page = await addImagePage(doc, fixture('photo-1.jpg'), 'image/jpeg');
    expect(doc.getPageCount()).toBe(1);
    expect(page.getSize()).toEqual({ width: 60, height: 40 });
  });

  it('adds one page sized to a PNG pixel for pixel (40x80 photo)', async () => {
    const doc = await PDFDocument.create();
    const page = await addImagePage(doc, fixture('photo-2.png'), 'image/png');
    expect(page.getSize()).toEqual({ width: 40, height: 80 });
  });

  describe('a PNG pdf-lib cannot decode (DEBT-75)', () => {
    beforeEach(() => { vi.mocked(redrawAsPng).mockReset(); });

    it('leaves a good PNG alone', async () => {
      const doc = await PDFDocument.create();
      await addImagePage(doc, fixture('photo-2.png'), 'image/png');
      expect(redrawAsPng).not.toHaveBeenCalled();
    });

    it('is a kind of UnsupportedImageError, so a caller that skips unsupported files skips it too', () => {
      expect(new UnreadableImageError('x.png')).toBeInstanceOf(UnsupportedImageError);
    });
  });

  it('names a JPEG nothing can read, and adds no page for it (PDK-253)', async () => {
    const doc = await PDFDocument.create();
    await expect(addImagePage(doc, new Uint8Array([1, 2, 3]), 'image/jpeg', 'kitchen.jpg')).rejects.toMatchObject({ name: 'UnreadableImageError', fileName: 'kitchen.jpg' });
    expect(doc.getPageCount()).toBe(0);
  });

  it('throws UnsupportedImageError for any other type', async () => {
    const doc = await PDFDocument.create();
    await expect(addImagePage(doc, new Uint8Array(4), 'image/gif')).rejects.toBeInstanceOf(UnsupportedImageError);
    expect(doc.getPageCount()).toBe(0);
  });
});

// A minimal JPEG whose APP1 Exif segment carries one orientation tag.
function jpegWithOrientation(value, littleEndian) {
  const u16 = (n) => (littleEndian ? [n & 255, n >> 8] : [n >> 8, n & 255]);
  const u32 = (n) => (littleEndian ? [n, 0, 0, 0] : [0, 0, 0, n]);
  const tiff = [
    ...(littleEndian ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8),
    ...u16(1), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(value), 0, 0, ...u32(0),
  ];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = body.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 255, ...body, 0xff, 0xd9]);
}

describe('jpegOrientation', () => {
  it.each([1, 3, 6, 8])('reads orientation %i in both byte orders', (value) => {
    expect(jpegOrientation(jpegWithOrientation(value, false))).toBe(value);
    expect(jpegOrientation(jpegWithOrientation(value, true))).toBe(value);
  });

  it('reads the exif-6 fixture', () => {
    expect(jpegOrientation(fixture('photo-exif-6.jpg'))).toBe(6);
  });

  it('is 1 with no Exif, for a PNG, and for garbage', () => {
    expect(jpegOrientation(fixture('photo-1.jpg'))).toBe(1);
    expect(jpegOrientation(fixture('photo-2.png'))).toBe(1);
    expect(jpegOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 4, 1]))).toBe(1);
    expect(jpegOrientation(new Uint8Array(0))).toBe(1);
    expect(jpegOrientation(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]))).toBe(1);
  });

  it('is 1 for an out-of-range value', () => {
    expect(jpegOrientation(jpegWithOrientation(9, false))).toBe(1);
  });
});

describe('jpegAsStored', () => {
  it.each([3, 6, 8])('returns a copy whose orientation %i reads 1, in both byte orders, and leaves the source alone', (value) => {
    for (const little of [false, true]) {
      const source = jpegWithOrientation(value, little);
      const copy = jpegAsStored(source);
      expect(jpegOrientation(copy)).toBe(1);
      expect(jpegOrientation(source)).toBe(value);
      expect(copy.length).toBe(source.length);
    }
  });

  it('clears the exif-6 fixture', () => {
    expect(jpegOrientation(jpegAsStored(fixture('photo-exif-6.jpg')))).toBe(1);
  });

  it('gives back the same bytes when there is nothing to clear', () => {
    const plain = fixture('photo-1.jpg');
    expect(jpegAsStored(plain)).toEqual(new Uint8Array(plain));
  });
});

describe('addImagePage rotation', () => {
  it('sets /Rotate 90 for an orientation-6 photo and keeps the stored pixel size', async () => {
    const doc = await PDFDocument.create();
    const page = await addImagePage(doc, fixture('photo-exif-6.jpg'), 'image/jpeg');
    expect(page.getRotation().angle).toBe(90);
    expect(page.getSize()).toEqual({ width: 60, height: 40 });
  });

  it('leaves a photo without Exif and a PNG unrotated', async () => {
    const doc = await PDFDocument.create();
    expect((await addImagePage(doc, fixture('photo-1.jpg'), 'image/jpeg')).getRotation().angle).toBe(0);
    expect((await addImagePage(doc, fixture('photo-2.png'), 'image/png')).getRotation().angle).toBe(0);
  });
});

describe('placeImage', () => {
  it("an unknown page size falls back to 'fit'", () => {
    expect(placeImage(60, 40, 'a3')).toEqual(placeImage(60, 40, 'fit'));
  });

  it("'fit' makes the page the image's pixel size with the image filling it", () => {
    expect(placeImage(60, 40, 'fit')).toEqual({ pageWidth: 60, pageHeight: 40, x: 0, y: 0, width: 60, height: 40 });
  });

  it("'fit' at a set density sizes the page in points per pixel, so a downscaled scan keeps its paper size", () => {
    expect(placeImage(2400, 1800, 'fit', 72 / 200)).toEqual({ pageWidth: 864, pageHeight: 648, x: 0, y: 0, width: 864, height: 648 });
    expect(placeImage(720, 540, 'fit', 72 / 60)).toEqual({ pageWidth: 864, pageHeight: 648, x: 0, y: 0, width: 864, height: 648 });
  });

  it('centres a portrait image on A4, scaled to fit', () => {
    const [w, h] = PAGE_SIZES.a4;
    const p = placeImage(1000, 2000, 'a4'); // narrower than the page's aspect: height-bound
    expect(p.pageWidth).toBe(w);
    expect(p.pageHeight).toBe(h);
    expect(p.height).toBeCloseTo(h);
    expect(p.width).toBeCloseTo(h / 2);
    expect(p.x).toBeCloseTo((w - p.width) / 2);
    expect(p.y).toBeCloseTo(0);
  });

  it('turns the page landscape for a wide image and scales a small one up', () => {
    const [w, h] = PAGE_SIZES.letter;
    const p = placeImage(100, 50, 'letter');
    expect([p.pageWidth, p.pageHeight]).toEqual([h, w]);
    expect(p.width).toBeCloseTo(h);
    expect(p.height).toBeCloseTo(h / 2);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo((w - p.height) / 2);
  });

  it('keeps the aspect ratio', () => {
    const p = placeImage(3000, 4000, 'a4');
    expect(p.width / p.height).toBeCloseTo(0.75);
  });
});

describe('addImagePage with a page size', () => {
  it('lays a JPEG on an A4 page', async () => {
    const doc = await PDFDocument.create();
    const page = await addImagePage(doc, fixture('photo-1.jpg'), 'image/jpeg', 'photo-1.jpg', { pageSize: 'a4' }); // 60x40, wide
    expect(page.getSize().width).toBeCloseTo(PAGE_SIZES.a4[1]);
    expect(page.getSize().height).toBeCloseTo(PAGE_SIZES.a4[0]);
  });
});

describe('pngAsStored', () => {
  // A PNG chunk: length, type, data, then a CRC this module never reads.
  const chunk = (type, data) => [0, 0, 0, data.length, ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const png = (...chunks) => new Uint8Array([...SIGNATURE, ...chunks.flat()]);
  const ihdr = chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
  const idat = chunk('IDAT', [1, 2, 3]);
  const iend = chunk('IEND', []);

  it('drops an eXIf chunk, which a browser would turn the picture by, and keeps every other byte in order', () => {
    const exif = chunk('eXIf', [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]);
    expect(pngAsStored(png(ihdr, exif, idat, iend))).toEqual(png(ihdr, idat, iend));
  });

  it('gives back the same bytes when there is no eXIf chunk, and for a non-PNG', () => {
    expect(pngAsStored(png(ihdr, idat, iend))).toEqual(png(ihdr, idat, iend));
    const real = fixture('photo-2.png');
    expect(pngAsStored(real)).toEqual(new Uint8Array(real));
    expect(pngAsStored(new Uint8Array([1, 2, 3]))).toEqual(new Uint8Array([1, 2, 3]));
  });
});
