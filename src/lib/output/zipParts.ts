import { throwIfAborted } from './abort.js';

/* A multi-file output is saved as one zip: a browser gives a page one download per tap. Chrome holds every later
   one until the person allows "multiple downloads", and never tells the page (2026-12-23). The files are stored as
   they are, since images and PDFs are already compressed. Written here because the one zip library in the tree sits
   inside pdf-lib's chunk, which nothing may load before a file is opened. */

const UINT16_MAX = 0xffff;
const UINT32_MAX = 0xffffffff;
const UTF8_NAMES = 0x0800;
const ZIP_VERSION = 20;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(bytes: Uint8Array): number {
  let crc = UINT32_MAX;
  for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ UINT32_MAX) >>> 0;
}

/** Little-endian fields, each `[size in bytes, value]`: how every zip record is laid out. */
function record(...fields: [2 | 4, number][]): Uint8Array<ArrayBuffer> {
  const view = new DataView(new ArrayBuffer(fields.reduce((total, [size]) => total + size, 0)));
  let at = 0;
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return new Uint8Array(view.buffer);
}

/** The local time as a zip keeps it: two seconds is its finest step. */
function dosTime(now: Date): number {
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  return ((date << 16) | time) >>> 0;
}

/** Packs the parts into one zip, in order. Reads one part's bytes at a time and keeps none of them. */
export async function zipParts(parts: { blob: Blob; filename: string }[], signal?: AbortSignal): Promise<Blob> {
  const modified = dosTime(new Date());
  const files: BlobPart[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const { blob, filename } of parts) {
    throwIfAborted(signal);
    const name = new TextEncoder().encode(filename);
    const crc = crc32(new Uint8Array(await blob.arrayBuffer()));
    // Shared by the file's own header and its row in the directory: flags, method (0, stored), time, CRC, sizes, name.
    const entry: [2 | 4, number][] = [
      [2, ZIP_VERSION], [2, UTF8_NAMES], [2, 0], [4, modified], [4, crc], [4, blob.size], [4, blob.size], [2, name.length], [2, 0],
    ];
    const header = record([4, 0x04034b50], ...entry);
    files.push(header, name, blob);
    directory.push(record([4, 0x02014b50], [2, ZIP_VERSION], ...entry, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]), name);
    offset += header.length + name.length + blob.size;
  }
  throwIfAborted(signal);
  if (offset > UINT32_MAX || parts.length > UINT16_MAX) throw new Error('The files are too large for one zip.');
  const directorySize = directory.reduce((total, bytes) => total + bytes.length, 0);
  const end = record([4, 0x06054b50], [2, 0], [2, 0], [2, parts.length], [2, parts.length], [4, directorySize], [4, offset], [2, 0]);
  return new Blob([...files, ...directory, end], { type: 'application/zip' });
}
