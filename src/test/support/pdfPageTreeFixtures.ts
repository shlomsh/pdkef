/**
 * Raw-byte PDFs whose catalog lost its page list (DEBT-54), for the tests of
 * pdfPageTree and loadPdfPages (src/lib). Hand-built rather than saved by pdf-lib, because
 * pdf-lib would write a healthy file. Pages are told apart by MediaBox width.
 */

type Obj = string;

/** Latin-1 bytes: every character here is ASCII, and Node's Buffer is not in the browser types. */
const latin1 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

/** Classic xref table file, every object written inline. */
export function buildPdf(objs: Record<number, Obj>): Uint8Array {
  let text = '%PDF-1.5\n';
  const offs: Record<number, number> = {};
  const nums = Object.keys(objs).map(Number).sort((a, b) => a - b);
  for (const n of nums) {
    offs[n] = text.length;
    text += `${n} 0 obj\n${objs[n]}\nendobj\n`;
  }
  const size = Math.max(...nums) + 1;
  let x = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let i = 1; i < size; i++) {
    x += offs[i] !== undefined ? `${String(offs[i]).padStart(10, '0')} 00000 n \n` : '0000000000 00000 f \n';
  }
  x += `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${text.length}\n%%EOF\n`;
  return latin1(text + x);
}

const pg = (w: number, parent: number) => `<< /Type /Page /Parent ${parent} 0 R /MediaBox [0 0 ${w} 500] >>`;
const base = (over: Record<number, Obj> = {}): Record<number, Obj> => ({
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>',
  3: pg(200, 2),
  4: pg(300, 2),
  5: pg(400, 2),
  ...over,
});

export const ORIGINAL_WIDTHS = [200, 300, 400];

export const healthy = () => buildPdf(base());
/** Catalog without /Pages. */
export const noPagesKey = () => buildPdf(base({ 1: '<< /Type /Catalog >>' }));

/** A catalog that forgot its /Type: pdf.js opens it, pdf-lib reads it as a plain dict (Compress, 2026-12-15). */
export const catalogWithoutType = () => buildPdf(base({ 1: '<< /Pages 2 0 R >>' }));
/** /Pages points at an object that does not exist. */
export const pagesRefMissing = () => buildPdf(base({ 1: '<< /Type /Catalog /Pages 99 0 R >>' }));
/** /Pages points at a number. */
export const pagesWrongType = () => buildPdf(base({ 1: '<< /Type /Catalog /Pages 6 0 R >>', 6: '42' }));
/** Root survives under a nested node; the pages inherit MediaBox and Rotate from it. */
export const inheritedBox = () =>
  buildPdf({
    1: '<< /Type /Catalog /Pages 99 0 R >>',
    2: '<< /Type /Pages /Kids [6 0 R 5 0 R] /Count 3 >>',
    6: '<< /Type /Pages /Parent 2 0 R /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 250 500] /Rotate 90 >>',
    3: '<< /Type /Page /Parent 6 0 R >>',
    4: pg(300, 6),
    5: pg(400, 2),
  });
/** Two parentless page-tree roots: we cannot tell which one is the document's. */
export const twoRoots = () =>
  buildPdf(
    base({
      1: '<< /Type /Catalog /Pages 99 0 R >>',
      6: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    }),
  );
/**
 * The shape production sends (Sign 2026-11-17, Merge 2026-12-16): a later revision writes a new catalog object without
 * /Pages and makes it the Root. pdf.js falls back to the earlier revision's catalog and shows every page; pdf-lib
 * reads the latest Root and throws at `getPageCount()`. Appends that revision to any PDF's bytes, carrying the last
 * trailer's /Encrypt and /ID, so an encrypted file stays encrypted.
 */
export function withLaterRevisionLostPages(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  // One char per byte: TextDecoder('latin1') is windows-1252 and would rewrite 0x80-0x9F inside binary streams.
  const first = Array.from(bytes, (b) => String.fromCharCode(b)).join('');
  const last = (re: RegExp) => [...first.matchAll(re)].at(-1);
  const prev = Number(last(/startxref\s+(\d+)/g)![1]);
  const num = Number(last(/\/Size\s+(\d+)/g)![1]);
  const carried = [last(/\/Encrypt\s+\d+\s+\d+\s+R/g)?.[0], last(/\/ID\s*\[[^\]]*\]/g)?.[0]].filter(Boolean).join(' ');
  const head = first.endsWith('\n') ? first : `${first}\n`;
  const body = `${head}${num} 0 obj\n<< /Type /Catalog >>\nendobj\n`;
  const xref = `xref\n${num} 1\n${String(head.length).padStart(10, '0')} 00000 n \ntrailer\n<< /Size ${num + 1} /Root ${num} 0 R /Prev ${prev} ${carried} >>\nstartxref\n${body.length}\n%%EOF\n`;
  return latin1(body + xref);
}

/** Three pages, each saying its own number ("Page 1"...) so a test can tell which page an export changed, whose latest revision lost its page list. */
export const laterRevisionLostPages = () => {
  const text = (n: number) => `BT /F1 24 Tf 40 200 Td (Page ${n}) Tj ET`;
  const stream = (content: string) => `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  const page = (w: number, contents: number) =>
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} 500] /Resources << /Font << /F1 6 0 R >> >> /Contents ${contents} 0 R >>`;
  return withLaterRevisionLostPages(
    buildPdf({
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>',
      3: page(200, 7),
      4: page(300, 8),
      5: page(400, 9),
      6: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      7: stream(text(1)),
      8: stream(text(2)),
      9: stream(text(3)),
    }),
  );
};

/** The page tree object is gone (e.g. its object stream was unreadable): only loose /Page objects remain. */
export const noRoot = () => {
  const o = base({ 1: '<< /Type /Catalog /Pages 2 0 R >>' });
  delete o[2];
  return buildPdf(o);
};

