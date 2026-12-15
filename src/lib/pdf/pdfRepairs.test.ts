import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { openPdfDoc } from './openPdfDoc';
import { getPdfLib } from './pdfLib.js';
import { reportError } from '../telemetry/errorReport';
import { pointAtLegacyWorker } from '../../test/support/realPdfjs.ts';

vi.mock('../telemetry/errorReport', { spy: true });

pointAtLegacyWorker(pdfjs);

const STANDARD_FONTS = `${resolve(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts')}/`;

const latin1 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
// Not TextDecoder('latin1'): that is windows-1252, which would not round-trip a compressed stream's bytes.
const asText = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');

/** A real two-page PDF with text on each page, classic xref table. */
async function twoPages(): Promise<string> {
  const lib = await getPdfLib();
  const doc = await lib.PDFDocument.create();
  const font = await doc.embedFont(lib.StandardFonts.Helvetica);
  for (const word of ['Alpha', 'Bravo']) doc.addPage([300, 300]).drawText(word, { x: 20, y: 150, font });
  return asText(await doc.save({ useObjectStreams: false }));
}

async function textOf(bytes: Uint8Array) {
  const task = pdfjs.getDocument({ data: bytes.slice(), standardFontDataUrl: STANDARD_FONTS });
  const pdf = await task.promise;
  const words: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const content = await (await pdf.getPage(n)).getTextContent();
    words.push(content.items.map((item) => ('str' in item ? item.str : '')).join(''));
  }
  await task.destroy();
  return words;
}

const noVersion = (text: string, eol = '\n') => text.replace(/^%PDF-\d\.\d\r?\n/, `%PDF-${eol}`);
const noOffset = (text: string) => text.replace(/startxref\s+\d+/, 'startxref\n');

async function expectRepaired(broken: string, repairedBy: string) {
  vi.mocked(reportError).mockClear();
  const opened = await openPdfDoc(latin1(broken), { repair: true });
  expect(opened.repaired).toBe(true);
  expect(opened.pageCount).toBe(2);
  expect(opened.doc.getPageCount()).toBe(2);
  expect(await textOf(opened.bytes)).toEqual(['Alpha', 'Bravo']);
  const calls = vi.mocked(reportError).mock.calls.filter(([, , step]) => step === 'pdf_repaired');
  expect(calls).toHaveLength(1);
  const [area, error] = calls[0]!;
  expect(area).toBe('pdf_tool_run');
  expect(error).toMatchObject({ name: 'PdfParseFailed', facts: { repaired_by: repairedBy } });
  expect((error as Error).message).toContain(`repaired_by=${repairedBy}`);
  return opened;
}

describe('openPdfDoc repairs a file pdf-lib cannot parse', () => {
  it('gives a header without a version one (LF)', async () => {
    const opened = await expectRepaired(noVersion(await twoPages()), 'header_version');
    expect(asText(opened.bytes.subarray(0, 9))).toBe('%PDF-1.7\n');
  });

  it('gives a header without a version one, keeping a CRLF line ending', async () => {
    const opened = await expectRepaired(noVersion(await twoPages(), '\r\n').replace(/^(%PDF-\r\n)(?!\r)/, '$1').replace(/\n(?=1 0 obj)/, '\r\n'), 'header_version');
    expect(asText(opened.bytes.subarray(0, 10))).toBe('%PDF-1.7\r\n');
  });

  it('gives a startxref with no number one', async () => {
    const opened = await expectRepaired(noOffset(await twoPages()), 'startxref');
    expect(asText(opened.bytes)).toMatch(/startxref\s+\d+/);
  });

  it('stacks repairs: a file broken in both ways opens, and one report names both', async () => {
    const opened = await expectRepaired(noOffset(noVersion(await twoPages())), 'header_version+startxref');
    expect(asText(opened.bytes.subarray(0, 9))).toBe('%PDF-1.7\n');
    expect(asText(opened.bytes)).toMatch(/startxref\s+\d+/);
  });

  it('throws the original PdfParseFailed when no repair fixes the file', async () => {
    vi.mocked(reportError).mockClear();
    // An earlier startxref with no number: the version repair applies, the startxref repair only mends the last one.
    const text = (await twoPages()).replace('xref\n0 ', 'startxref\nendobj\nxref\n0 ');
    const error = await openPdfDoc(latin1(noVersion(text))).catch((e: unknown) => e) as Error;
    expect(error.name).toBe('PdfParseFailed');
    expect(error.message).not.toContain('repaired_by');
    expect(vi.mocked(reportError).mock.calls.filter(([, , step]) => step === 'pdf_repaired')).toHaveLength(0);
  });

  it('never reports a repair for a healthy file', async () => {
    vi.mocked(reportError).mockClear();
    const opened = await openPdfDoc(latin1(await twoPages()), { repair: true });
    expect(opened.repaired).toBe(false);
    expect(vi.mocked(reportError)).not.toHaveBeenCalled();
  });

  it('does not repair an error that is not a parse failure', async () => {
    vi.mocked(reportError).mockClear();
    await expect(openPdfDoc(latin1('not a pdf at all'))).rejects.toThrow();
    expect(vi.mocked(reportError).mock.calls.filter(([, , step]) => step === 'pdf_repaired')).toHaveLength(0);
  });
});
