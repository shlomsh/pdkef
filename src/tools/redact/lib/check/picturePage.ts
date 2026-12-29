/**
 * Proves that a saved page is exactly what `buildImageOnlyPage` writes: one JPEG laid over the whole page box, and
 * nothing that would make a viewer show it any other way. Such a page is what its JPEG decodes to, so the check can
 * look at its pixels without pdf.js decoding and drawing the page again (`paintPicture.ts`).
 *
 * Stricter than `savedStructure.ts`'s `isPictureOnly`, which asks what a page holds, not where it lands: every key,
 * filter and number here is one the export writes, and anything else returns null, so the page is drawn by pdf.js.
 *
 * Pure over a pdf-lib document the caller opened.
 */
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, type PDFContext, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { isPictureOnly, pageContent } from './savedStructure.ts';

export interface PagePicture {
  /** The JPEG as the file holds it, its Exif block blanked as pdf.js blanks it before decoding. */
  jpeg: Uint8Array;
  /** Pixels. */
  width: number;
  height: number;
  /** Points. */
  pageWidth: number;
  pageHeight: number;
}

const N = PDFName.of;
const IMAGE_KEYS = new Set(['Type', 'Subtype', 'Width', 'Height', 'ColorSpace', 'BitsPerComponent', 'Filter', 'Length', 'Name']);
/** How far a placement may stray from the page box, in points: rounding, never a visible gap. */
const SLACK = 1e-4;

type Matrix = [number, number, number, number, number, number];

/** `m` applied first, then `ctm`, as the `cm` operator composes. */
const compose = ([a, b, c, d, e, f]: Matrix, [A, B, C, D, E, F]: Matrix): Matrix =>
  [a * A + b * C, a * B + b * D, c * A + d * C, c * B + d * D, e * A + f * C + E, e * B + f * D + F];

/** The matrix in force where the content draws its picture; null for anything but q, Q, cm and one Do. */
function placement(content: string): Matrix | null {
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  let at: Matrix | null = null;
  const stack: Matrix[] = [];
  let operands: string[] = [];
  for (const token of content.split(/[\0\t\n\f\r ]+/).filter(Boolean)) {
    if (token === 'q' && operands.length === 0) stack.push(ctm);
    else if (token === 'Q' && operands.length === 0) {
      const saved = stack.pop();
      if (!saved) return null;
      ctm = saved;
    } else if (token === 'cm') {
      const numbers = operands.map(Number);
      if (numbers.length !== 6 || !numbers.every(Number.isFinite)) return null;
      ctm = compose(numbers as Matrix, ctm);
      operands = [];
    } else if (token === 'Do') {
      if (at || operands.length !== 1 || !operands[0]!.startsWith('/')) return null;
      at = ctm;
      operands = [];
    } else operands.push(token);
  }
  return operands.length === 0 && stack.length === 0 ? at : null;
}

const numbersOf = (context: PDFContext, value: PDFObject | undefined): number[] | null => {
  const array = value === undefined ? undefined : context.lookup(value);
  if (!(array instanceof PDFArray)) return null;
  const numbers = array.asArray().map((item) => context.lookup(item));
  return numbers.length === 4 && numbers.every((item) => item instanceof PDFNumber) ? numbers.map((item) => (item as PDFNumber).asNumber()) : null;
};

/**
 * The frame of a JPEG as the export's canvas writes one (8 bit, three YCbCr parts), with any Exif block blanked in a
 * copy: pdf.js does that before the browser decodes, so an orientation in it never turns the picture. Null for any
 * other shape, an Adobe marker (which changes what the three parts mean) or an Exif block after the frame included.
 */
function readJpeg(bytes: Uint8Array): { jpeg: Uint8Array; width: number; height: number } | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let jpeg = bytes;
  let exif = false;
  let frame: { width: number; height: number } | null = null;
  for (let at = 2; at + 4 <= bytes.length;) {
    const marker = bytes[at + 1]!;
    const end = at + 2 + ((bytes[at + 2]! << 8) | bytes[at + 3]!);
    if (bytes[at] !== 0xff || end > bytes.length || marker === 0xee) return null;
    // The picture itself starts here: every marker that says how to show it has been seen.
    if (marker === 0xda) return frame && { jpeg, ...frame };
    if (marker === 0xe1 && String.fromCharCode(...bytes.subarray(at + 4, at + 10)) === 'Exif\0\0') {
      if (exif || frame) return null;
      exif = true;
      jpeg = bytes.slice();
      jpeg.fill(0, at + 10, end);
    }
    // Every start-of-frame marker; C4, C8 and CC share the range and are tables.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const [precision, h1, h2, w1, w2, parts] = bytes.subarray(at + 4, at + 10);
      const ids = [bytes[at + 10], bytes[at + 13], bytes[at + 16]];
      if (frame || marker > 0xc2 || precision !== 8 || parts !== 3 || ids.join() !== '1,2,3') return null;
      frame = { width: (w1! << 8) | w2!, height: (h1! << 8) | h2! };
    }
    at = end;
  }
  return null;
}

function read(doc: PDFDocument, pageIndex: number): PagePicture | null {
  if (!isPictureOnly(doc, pageIndex)) return null;
  const { context } = doc;
  const { node } = doc.getPage(pageIndex);

  // Where the page is shown: unturned, unscaled, its box at the origin and not cut down. Rotate and the boxes may
  // come from the page tree above.
  const rotate = node.Rotate();
  if (rotate && (context.lookup(rotate) as PDFNumber).asNumber() !== 0) return null;
  const unit = node.get(N('UserUnit'));
  if (unit && (context.lookup(unit) as PDFNumber).asNumber() !== 1) return null;
  const media = numbersOf(context, node.MediaBox());
  if (!media) return null;
  const [x0, y0, pageWidth, pageHeight] = media as [number, number, number, number];
  if (x0 !== 0 || y0 !== 0 || !(pageWidth > 0) || !(pageHeight > 0)) return null;
  const crop = node.CropBox();
  if (crop && numbersOf(context, crop)?.join() !== media.join()) return null;

  const content = pageContent(doc, node.get(N('Contents')));
  const matrix = content === null ? null : placement(content);
  if (!matrix || matrix.some((value, i) => Math.abs(value - [pageWidth, 0, 0, pageHeight, 0, 0][i]!) > SLACK)) return null;

  const xobjects = context.lookup(node.Resources()!.get(N('XObject'))) as PDFDict;
  const image = context.lookup(xobjects.values()[0]);
  if (!(image instanceof PDFRawStream)) return null;
  const { dict } = image;
  if (dict.keys().some((key) => !IMAGE_KEYS.has(key.decodeText()))) return null;
  const entry = (key: string) => context.lookup(dict.get(N(key)));
  const filter = entry('Filter');
  const filters = filter instanceof PDFArray ? filter.asArray() : [filter];
  if (filters.length !== 1 || filters[0] !== N('DCTDecode')) return null;
  if (entry('ColorSpace') !== N('DeviceRGB') || (entry('BitsPerComponent') as PDFNumber | undefined)?.asNumber() !== 8) return null;

  const frame = readJpeg(image.contents);
  const declared = [entry('Width'), entry('Height')].map((value) => (value as PDFNumber | undefined)?.asNumber());
  if (!frame || frame.width !== declared[0] || frame.height !== declared[1]) return null;
  return { ...frame, pageWidth, pageHeight };
}

/** The picture that is the whole of page `pageIndex`, or null when the page is not provably that. */
export function wholePagePicture(doc: PDFDocument, pageIndex: number): PagePicture | null {
  if (pageIndex < 0 || pageIndex >= doc.getPageCount()) return null;
  try {
    return read(doc, pageIndex);
  } catch {
    // expected: an entry of a type the export never writes; the page is then drawn by pdf.js
    return null;
  }
}
