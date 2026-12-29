// @vitest-environment jsdom
/**
 * Which saved pages the check reads from their own JPEG and which pdf.js draws. jsdom has no JPEG decoder, so one is
 * handed in; `pictureRoute.browser.test.ts` runs the real one and compares the pixels of both routes.
 */
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from '@cantoo/pdf-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';
import { buildImageOnlyPage } from '#editor/adapters/pdf/rasterPage.js';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { boxAroundLine, buildPdf, openOriginal } from '../../../../test/support/redactCheckPdfs.test-helper.ts';
import './paintPicture.ts';
import type { DecodePicture } from './paintPicture.ts';
import { runSavedFileCheck } from './runCheck.ts';
import type { CheckBox } from './types.ts';

const [WIDTH, HEIGHT, PIXELS_W, PIXELS_H] = [400, 200, 1000, 500];
const box: CheckBox = { pageIndex: 0, type: 'blackout', ...boxAroundLine(0) };
const N = PDFName.of;

const canvasOf = (colour: string, width = PIXELS_W, height = PIXELS_H) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, width, height);
  return canvas;
};
const decoded = (colour: string, height = PIXELS_H, close?: () => void) => ({ source: canvasOf(colour, PIXELS_W, height), width: PIXELS_W, height, close });
const jpeg = Uint8Array.from(atob(canvasOf('#000000').toDataURL('image/jpeg').split(',')[1]!), (c) => c.charCodeAt(0));

/** A marker segment put right after the JPEG's start. */
const segment = (marker: number, payload: string) => [0xff, marker, 0, payload.length + 2, ...[...payload].map((c) => c.charCodeAt(0))];
const withSegment = (marker: number, payload: string) =>
  Uint8Array.from([0xff, 0xd8, ...segment(marker, payload), ...jpeg.subarray(2)]);
/** The same just before the picture data, after the frame and the tables. */
const withLateSegment = (marker: number, payload: string) => {
  const scan = jpeg.findIndex((byte, i) => byte === 0xff && jpeg[i + 1] === 0xda);
  return Uint8Array.from([...jpeg.subarray(0, scan), ...segment(marker, payload), ...jpeg.subarray(scan)]);
};

interface Saved { doc: PDFDocument; page: ReturnType<PDFDocument['getPage']>; image: PDFRawStream; name: string }

async function savedCopy(change: (saved: Saved) => void = () => {}, bytes: Uint8Array = jpeg, pages = 1): Promise<Uint8Array> {
  const made = await PDFDocument.create({ updateMetadata: false });
  for (let i = 0; i < pages; i += 1) await buildImageOnlyPage(made, bytes, WIDTH, HEIGHT);
  const doc = await PDFDocument.load(await made.save(), { updateMetadata: false });
  const page = doc.getPage(0);
  const xobjects = page.node.Resources()!.lookup(N('XObject'), PDFDict);
  const [key] = xobjects.keys();
  change({ doc, page, image: xobjects.lookup(key!) as PDFRawStream, name: key!.decodeText() });
  return doc.save();
}

const content = (draw: (name: string) => string) => ({ doc, page, name }: Saved) => {
  page.node.set(N('Contents'), doc.context.register(doc.context.flateStream(draw(name))));
};
const place = (name: string) => `q ${WIDTH} 0 0 ${HEIGHT} 0 0 cm /${name} Do Q`;

/** A decoder that answers `picture` and keeps what it was given. */
function decoder(picture = decoded('#000000')) {
  const given: Uint8Array[] = [];
  const decode: DecodePicture = async (bytes) => {
    given.push(bytes);
    return picture;
  };
  return { decode, given };
}

async function check(savedBytes: Uint8Array, decodePicture?: DecodePicture, boxes: CheckBox[] = [box]) {
  const originalBytes = await buildPdf([{ lines: ['Secret Alpha'] }]);
  const { doc, close } = await openOriginal(originalBytes, PDFJS_WASM_URL);
  const pdfjs = await getPdfjs();
  const task = pdfjs.getDocument({ data: savedBytes.slice(), wasmUrl: PDFJS_WASM_URL });
  const proto = Object.getPrototypeOf(await (await task.promise).getPage(1));
  const render = vi.spyOn(proto, 'render');
  try {
    const out = await runSavedFileCheck({ originalDoc: doc, originalBytes, savedBytes, boxes, extraTerms: [], picturePages: [0], decodePicture });
    return { unsolid: out.unsolidPages, renders: render.mock.calls.length };
  } finally {
    render.mockRestore();
    await task.destroy();
    await close();
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a saved page that is one picture', () => {
  it('is read from its JPEG, and pdf.js never draws it', async () => {
    const { decode, given } = decoder();
    expect(await check(await savedCopy(), decode)).toEqual({ unsolid: [], renders: 0 });
    expect(given).toEqual([jpeg]);
  });

  it('is never failed from its picture alone: pdf.js draws it and gives the verdict', async () => {
    // The file's own picture is black; what was decoded is not.
    expect(await check(await savedCopy(), async () => decoded('#ffffff'))).toEqual({ unsolid: [], renders: 1 });
  });

  it('is flagged when its picture is not one colour under the box', async () => {
    const white = Uint8Array.from(atob(canvasOf('#ffffff').toDataURL('image/jpeg').split(',')[1]!), (c) => c.charCodeAt(0));
    expect(await check(await savedCopy(undefined, white), async () => decoded('#ffffff'))).toEqual({ unsolid: [0], renders: 1 });
  });

  it.each([
    ['passes a colour 16 levels off', 'rgb(16,16,16)', 0],
    ['leaves 17 levels to pdf.js', 'rgb(17,17,17)', 1],
  ])('%s', async (_name, colour, renders) => {
    expect((await check(await savedCopy(), async () => decoded(colour))).renders).toBe(renders);
  });

  it('is left to pdf.js in a window zoomed out past where it stops smoothing', async () => {
    const ratio = window.devicePixelRatio;
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot zoom a window; this is the value zooming out changes
    window.devicePixelRatio = 0.5;
    const { decode, given } = decoder();
    expect((await check(await savedCopy(), decode)).renders).toBe(1);
    expect(given).toEqual([]);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot zoom a window; this is the value zooming out changes
    window.devicePixelRatio = ratio;
  });

  const over: CheckBox = { ...box, left: box.left + 1 };
  const brush: CheckBox = { pageIndex: 0, type: 'blur', left: 80, top: 80, width: 5, height: 5, stroke: { color: '#ffffff', points: [[81, 81]], sizePt: 4 } };
  it.each<[string, CheckBox[]]>([
    ['one box lies over another', [box, over]],
    ['it has a brush stroke', [box, brush]],
  ])('is left to pdf.js when %s', async (_name, boxes) => {
    const { decode, given } = decoder();
    expect((await check(await savedCopy(), decode, boxes)).renders).toBe(1);
    expect(given).toEqual([]);
  });

  it('is read from its JPEG with boxes apart from each other, a blur among them', async () => {
    const apart: CheckBox[] = [box, { ...box, top: box.top + 40 }, { ...box, type: 'blur' }];
    expect((await check(await savedCopy(), decoder().decode, apart)).renders).toBe(0);
  });

  it('decodes one page ahead and closes every picture it decoded', async () => {
    let open = 0;
    let most = 0;
    const close = () => { open -= 1; };
    const decode = async () => { most = Math.max(most, ++open); return decoded('#000000', PIXELS_H, close); };
    const boxes = [0, 1, 2, 3].map((pageIndex) => ({ ...box, pageIndex }));
    expect((await check(await savedCopy(undefined, jpeg, 4), decode, boxes)).renders).toBe(0);
    expect([open, most]).toEqual([0, 2]);
  });

  it('is read the same with a placement split over several matrices', async () => {
    const split = content((name) => `q 1 0 0 1 0 0 cm q ${WIDTH} 0 0 ${HEIGHT} 0 0 cm /${name} Do Q Q`);
    expect((await check(await savedCopy(split), async () => decoded('#000000'))).renders).toBe(0);
  });

  it('hands the decoder a JPEG with its Exif block blanked, as pdf.js does', async () => {
    const exif = withSegment(0xe1, 'Exif\0\0MM\0*orientation');
    const { decode, given } = decoder();
    expect((await check(await savedCopy(undefined, exif), decode)).renders).toBe(0);
    const [blanked] = given;
    expect(blanked!.length).toBe(exif.length);
    expect([...blanked!.subarray(10, 10 + 'MM\0*orientation'.length)].every((byte) => byte === 0)).toBe(true);
  });
});

const set = (key: string, value: unknown) => ({ doc, image }: Saved) => image.dict.set(N(key), doc.context.obj(value as never));
const onPage = (key: string, value: unknown) => ({ doc, page }: Saved) => page.node.set(N(key), doc.context.obj(value as never));

const SHAPES: [string, (saved: Saved) => void, Uint8Array?][] = [
  ['a soft mask', ({ doc, image }) => image.dict.set(N('SMask'), doc.context.register(doc.context.stream(new Uint8Array(1), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 })))],
  ['a colour key mask', set('Mask', [0, 10, 0, 10, 0, 10])],
  ['a Decode array', set('Decode', [1, 0, 1, 0, 1, 0])],
  ['decode parameters', set('DecodeParms', { ColorTransform: 0 })],
  ['a key the export never writes', set('Interpolate', true)],
  ['another colour space', set('ColorSpace', [N('CalRGB'), { WhitePoint: [1, 1, 1] }])],
  ['a second filter', ({ doc, image, name, page }) => {
    const hex = `${[...image.contents].map((byte) => byte.toString(16).padStart(2, '0')).join('')}>`;
    const stream = doc.context.stream(hex, Object.fromEntries(image.dict.entries().map(([key, value]) => [key.decodeText(), value])));
    stream.dict.set(N('Filter'), doc.context.obj([N('ASCIIHexDecode'), N('DCTDecode')]));
    page.node.Resources()!.lookup(N('XObject'), PDFDict).set(N(name), doc.context.register(stream));
  }],
  ['a declared size the JPEG does not have', set('Width', PIXELS_W + 1)],
  ['a turned page', onPage('Rotate', 90)],
  ['a turn inherited from the page tree', ({ doc }) => (doc.context.lookup(doc.catalog.get(N('Pages'))) as PDFDict).set(N('Rotate'), PDFNumber.of(180))],
  ['a cropped page', onPage('CropBox', [0, 0, WIDTH / 2, HEIGHT])],
  ['a scaled unit', onPage('UserUnit', 2)],
  ['a page larger than its picture', onPage('MediaBox', [0, 0, WIDTH + 1, HEIGHT])],
  ['a box away from the origin', ({ doc, page, name }) => {
    page.node.set(N('MediaBox'), doc.context.obj([10, 0, WIDTH + 10, HEIGHT]));
    content(() => `q ${WIDTH} 0 0 ${HEIGHT} 10 0 cm /${name} Do Q`)({ doc, page, name } as Saved);
  }],
  ['a picture placed beside the page', content((name) => `q ${WIDTH} 0 0 ${HEIGHT} 10 0 cm /${name} Do Q`)],
  ['a mirrored placement', content((name) => `q ${-WIDTH} 0 0 ${HEIGHT} ${WIDTH} 0 cm /${name} Do Q`)],
  ['other drawing', content((name) => `${place(name)} 0 0 10 10 re f`)],
  ['the picture drawn twice', content((name) => `${place(name)} ${place(name)}`)],
  ['an annotation', ({ doc, page }) => page.node.set(N('Annots'), doc.context.obj([doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Square', Rect: [0, 0, 10, 10] }))]))],
  ['a graphics state', ({ doc, page }) => page.node.Resources()!.set(N('ExtGState'), doc.context.obj({ Half: { ca: 0.5 } }))],
  ['an Adobe marker', () => {}, withSegment(0xee, 'Adobe\0d\0\0\0\0\0')],
  ['an Adobe marker after the frame', () => {}, withLateSegment(0xee, 'Adobe\0d\0\0\0\0\0')],
  ['an Exif block after the frame', () => {}, withLateSegment(0xe1, 'Exif\0\0MM\0*orientation')],
];

describe('a saved page that is anything else', () => {
  it.each(SHAPES)('is drawn by pdf.js: %s', async (_name, change, bytes) => {
    const { decode, given } = decoder();
    const { renders } = await check(await savedCopy(change, bytes), decode);
    expect(renders).toBe(1);
    expect(given).toEqual([]);
  });

  it.each<[string, DecodePicture | undefined]>([
    ['there is no decoder', undefined],
    ['the decoder refuses the JPEG', () => Promise.reject(new Error('refused'))],
    ['the decoder gives another size', async () => decoded('#000000', PIXELS_H - 1)],
  ])('is drawn by pdf.js when %s', async (_name, decode) => {
    expect((await check(await savedCopy(), decode)).renders).toBe(1);
  });

  // Safari: pdf.js decodes JPEG with its own code there, and createImageBitmap's pixels are too far from it to pass a box.
  it('is drawn by pdf.js in a browser that has createImageBitmap and no ImageDecoder', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no createImageBitmap, and the choice is made when the module loads
    vi.stubGlobal('createImageBitmap', async () => decoded('#000000').source);
    vi.resetModules();
    const { browserDecodePicture } = await import('./paintPicture.ts');
    vi.unstubAllGlobals();
    expect(browserDecodePicture).toBeUndefined();
  });

  it('still fails the check for a box on a page the saved file does not have', async () => {
    await expect(check(await savedCopy(), async () => decoded('#000000'), [{ ...box, pageIndex: 1 }])).rejects.toThrow();
  });
});

describe('a decoded picture', () => {
  it('is closed, and pdf.js is left to draw the next page as usual', async () => {
    const close = vi.fn();
    await check(await savedCopy(), async () => decoded('#000000', PIXELS_H, close));
    expect(close).toHaveBeenCalledTimes(1);
  });
});
