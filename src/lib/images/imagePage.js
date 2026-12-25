import { redrawAsPng } from './pngRedraw.ts';
import { reportError } from '../telemetry/errorReport.ts';
import { documentFailed } from '../telemetry/failed.ts';

export class UnsupportedImageError extends Error {
  constructor(fileName) {
    // The name stays out of the message, which an error report carries.
    super('Unsupported image type');
    this.name = 'UnsupportedImageError';
    this.fileName = fileName;
  }
}

// A picture of a supported type that neither pdf-lib nor the browser can decode (a file cut short
// that the browser cannot show either). A kind of UnsupportedImageError: callers leave it out.
export class UnreadableImageError extends UnsupportedImageError {
  constructor(fileName) {
    super(fileName);
    this.name = 'UnreadableImageError';
  }
}

const startsWith = (bytes, signature) => signature.every((b, i) => bytes[i] === b);
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// Cheap "is this really a JPEG/PNG" check on the leading bytes, for callers
// that must not pay for a full decode just to validate a photo.
export function hasImageSignature(bytes, mimeType) {
  const head = new Uint8Array(bytes.buffer ?? bytes, bytes.byteOffset ?? 0, Math.min(8, bytes.byteLength));
  if (mimeType === 'image/jpeg') return startsWith(head, JPEG_SIGNATURE);
  if (mimeType === 'image/png') return startsWith(head, PNG_SIGNATURE);
  return false;
}

// EXIF orientation (1-8) of a JPEG, read from the APP1 Exif segment's TIFF
// IFD0 tag 0x0112. 1 (upright) when absent, unreadable, or not a JPEG.
/** @testSeam */
export function jpegOrientation(input) {
  return orientationEntry(input)?.value ?? 1;
}

/**
 * A copy of a JPEG whose EXIF orientation reads 1, so any decoder draws the pixels as stored whatever its
 * `imageOrientation` handling (Chrome now treats 'none' as 'from-image'). The same bytes when there is no tag.
 * @param {Uint8Array|ArrayBuffer} input
 * @returns {Uint8Array<ArrayBuffer>}
 */
export function jpegAsStored(input) {
  const bytes = new Uint8Array(input instanceof Uint8Array ? input : new Uint8Array(input)); // a fresh copy, never the caller's
  const entry = orientationEntry(bytes);
  if (entry) new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint16(entry.at, 1, entry.little);
  return bytes;
}

/**
 * A copy of a PNG without its eXIf chunk, so a browser draws the pixels as stored: Chrome turns a PNG by that chunk's
 * orientation, while pdf-lib's PNG page never does. The same bytes when there is none, or for anything not a PNG.
 * @param {Uint8Array|ArrayBuffer} input
 * @returns {Uint8Array<ArrayBuffer>}
 */
export function pngAsStored(input) {
  const bytes = new Uint8Array(input instanceof Uint8Array ? input : new Uint8Array(input)); // a fresh copy, never the caller's
  if (!startsWith(bytes, PNG_SIGNATURE)) return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kept = [bytes.subarray(0, PNG_SIGNATURE.length)];
  let dropped = false;
  let pos = PNG_SIGNATURE.length;
  while (pos + 12 <= bytes.length) {
    const end = pos + 12 + view.getUint32(pos);
    if (end > bytes.length) break;
    const isExif = bytes[pos + 4] === 0x65 && bytes[pos + 5] === 0x58 && bytes[pos + 6] === 0x49 && bytes[pos + 7] === 0x66;
    if (isExif) dropped = true;
    else kept.push(bytes.subarray(pos, end));
    pos = end;
  }
  if (!dropped) return bytes;
  kept.push(bytes.subarray(pos));
  const out = new Uint8Array(kept.reduce((n, part) => n + part.length, 0));
  kept.reduce((at, part) => (out.set(part, at), at + part.length), 0);
  return out;
}

// Where the orientation value sits (its offset from the first byte), its byte order and value; null when there is none.
function orientationEntry(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!startsWith(bytes, JPEG_SIGNATURE)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 2;
  while (pos + 4 <= bytes.length && bytes[pos] === 0xff) {
    const marker = bytes[pos + 1];
    if (marker === 0xda || marker === 0xd9) break; // image data starts, no Exif before it
    const length = view.getUint16(pos + 2);
    if (marker === 0xe1 && length >= 8 && pos + 2 + length <= bytes.length) {
      const entry = tiffOrientation(view, pos + 4, pos + 2 + length);
      if (entry) return entry;
    }
    pos += 2 + length;
  }
  return null;
}

function tiffOrientation(view, start, end) {
  // "Exif\0\0" then the TIFF header.
  if (end - start < 14 || view.getUint32(start) !== 0x45786966 || view.getUint16(start + 4) !== 0) return null;
  const tiff = start + 6;
  const little = view.getUint16(tiff) === 0x4949;
  if (!little && view.getUint16(tiff) !== 0x4d4d) return null;
  const u16 = (o) => view.getUint16(o, little);
  const u32 = (o) => view.getUint32(o, little);
  if (u16(tiff + 2) !== 42) return null;
  const ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > end) return null;
  const count = u16(ifd);
  for (let i = 0; i < count; i += 1) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > end) return null;
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? { value, at: entry + 8, little } : null;
    }
  }
  return null;
}

// The rotation part of an EXIF orientation. Mirrored values (2, 4, 5, 7) keep
// only their rotation: the page is never flipped.
const ORIENTATION_ROTATION = { 1: 0, 2: 0, 3: 180, 4: 180, 5: 90, 6: 90, 7: 270, 8: 270 };

/**
 * The clockwise rotation a picture is shown at: a JPEG's EXIF orientation as the page /Rotate it gets (0 for a PNG).
 * @param {Uint8Array|ArrayBuffer} bytes
 * @param {string} type
 * @returns {0|90|180|270}
 */
export function imageRotation(bytes, type) {
  return type === 'image/jpeg' ? ORIENTATION_ROTATION[jpegOrientation(bytes)] : 0;
}

// Page sizes in PDF points (portrait). Scan lays its pages on these.
/** @testSeam */
export const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792] };

// Where an image sits on its page, in PDF points. 'fit' is the pixel-for-pixel
// rule below, or `pointsPerPixel` points a pixel when the caller fixes a density
// (Scan: when a size limit scales the pixels down, the scan keeps its printed size, the same points per original pixel). A named size turns landscape when the image is wider than tall,
// then scales the image (up or down) to fit inside the page, centred, aspect kept.
export function placeImage(imageWidth, imageHeight, pageSize = 'fit', pointsPerPixel = 1) {
  if (pageSize === 'fit' || !PAGE_SIZES[pageSize]) { // an unknown size is 'fit'
    const width = imageWidth * pointsPerPixel;
    const height = imageHeight * pointsPerPixel;
    return { pageWidth: width, pageHeight: height, x: 0, y: 0, width, height };
  }
  const [short, long] = PAGE_SIZES[pageSize];
  const [pageWidth, pageHeight] = imageWidth > imageHeight ? [long, short] : [short, long];
  const scale = Math.min(pageWidth / imageWidth, pageHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return { pageWidth, pageHeight, x: (pageWidth - width) / 2, y: (pageHeight - height) / 2, width, height };
}

// pdf-lib throws on a file the browser still shows (a PNG whose compressed data ends early, DEBT-75;
// a WebP saved as ".jpg"). Such a file is redrawn through the browser and embedded from that; when the
// browser cannot decode it either, the file is unreadable. Files in the wild are malformed, so
// neither throw is reported.
async function embedOrRedraw(pdfDoc, bytes, mimeType, label) {
  try {
    return await (mimeType === 'image/png' ? pdfDoc.embedPng(bytes) : pdfDoc.embedJpg(bytes));
  } catch {
    // expected: the person's file, which the browser may still decode; redrawn below
  }
  try {
    // A JPEG's page is turned by its EXIF orientation below, so its pixels are redrawn as stored.
    return await pdfDoc.embedPng(await redrawAsPng(mimeType === 'image/jpeg' ? jpegAsStored(bytes) : bytes));
  } catch (error) {
    // EncodingError: the browser cannot decode the person's file either. Anything else (memory, a canvas) is ours to know.
    if (error?.name !== 'EncodingError') {
      reportError('pdf_tool_run', documentFailed('PictureRedraw', error, { bytes: bytes.byteLength, pages: 'unknown' }), 'redraw_png');
    }
    // The caller leaves the picture out.
    throw new UnreadableImageError(label);
  }
}

// The one rule for turning a photo into a PDF page, shared by Image to PDF
// and Merge: the page is exactly the image's pixel size (1 image pixel = 1 PDF
// point) and the image fills it edge to edge, no distortion or letterboxing.
// A JPEG's EXIF orientation becomes the page's /Rotate, so a phone photo comes
// out upright, as browsers show it; the MediaBox stays the stored pixel size.
// `label` is what an UnsupportedImageError names (defaults to the MIME type).
// `pageSize` other than 'fit' lays the image on a named page instead (see placeImage).
export async function addImagePage(pdfDoc, bytes, mimeType, label = mimeType, { pageSize = 'fit', pointsPerPixel = 1 } = {}) {
  if (mimeType !== 'image/png' && mimeType !== 'image/jpeg') throw new UnsupportedImageError(label);
  const image = await embedOrRedraw(pdfDoc, bytes, mimeType, label);
  const { pageWidth, pageHeight, x, y, width, height } = placeImage(image.width, image.height, pageSize, pointsPerPixel);
  const page = pdfDoc.addPage([pageWidth, pageHeight]);
  page.drawImage(image, { x, y, width, height });
  // A sized page skips /Rotate: Scan only sends canvas-encoded JPEGs, which carry no EXIF.
  if (pageSize === 'fit' && mimeType === 'image/jpeg') {
    const angle = ORIENTATION_ROTATION[jpegOrientation(bytes)];
    if (angle) page.setRotation({ type: 'degrees', angle }); // same shape as pdf-lib's degrees(), without a static pdf-lib import
  }
  return page;
}
