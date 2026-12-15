import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { openPdfDoc } from './openPdfDoc';
import { getPdfLib } from './pdfLib.js';
import { readFileSync } from 'node:fs';
import { reportError } from '../telemetry/errorReport';
import { reportMaintenanceEvent } from '../telemetry/maintenanceTelemetry';
import { PDF_REPAIRS } from './pdfRepairs';
import { noPagesKey, twoRoots } from '../../test/support/pdfPageTreeFixtures';
import { pointAtLegacyWorker } from '../../test/support/realPdfjs.ts';

vi.mock('../telemetry/errorReport', { spy: true });
vi.mock('../telemetry/maintenanceTelemetry', { spy: true });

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

  it('never reports a repair for a healthy file, and no repair ran', async () => {
    vi.mocked(reportError).mockClear();
    const spies = PDF_REPAIRS.map((repair) => vi.spyOn(repair, 'apply'));
    const opened = await openPdfDoc(latin1(await twoPages()), { repair: true });
    expect(opened.repaired).toBe(false);
    expect(vi.mocked(reportError)).not.toHaveBeenCalled();
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('does not repair an error that is not a parse failure, even when a repair would apply', async () => {
    vi.mocked(reportError).mockClear();
    const spies = PDF_REPAIRS.map((repair) => vi.spyOn(repair, 'apply'));
    // No header at all (MissingPDFHeaderError, not a parse error), and a bare `startxref` line the startxref repair WOULD mend.
    await expect(openPdfDoc(latin1('junk\nstartxref\n'))).rejects.toMatchObject({ name: 'MissingPDFHeaderError' });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(vi.mocked(reportError).mock.calls.filter(([, , step]) => step === 'pdf_repaired')).toHaveLength(0);
    vi.restoreAllMocks();
  });

  it('after a repair, an encrypted file gives the encryption error, not PdfParseFailed (the needs-unlock path)', async () => {
    // A header that lost its version AND a file that is encrypted: pdf-lib cannot parse the header first.
    const broken = latin1(noVersion(asText(encryptedFixture())));
    const error = await openPdfDoc(broken).catch((e: unknown) => e) as Error;
    expect(error.name).toBe('EncryptedPDFError');
  });

  it('keeps the page-tree-recovered bytes after a header repair plus a page-tree recovery', async () => {
    const opened = await openPdfDoc(latin1(noVersion(asText(noPagesKey()))), { repair: true });
    expect(opened.repaired).toBe(true);
    expect(opened.pageCount).toBe(3);
    const reopened = await openPdfDoc(opened.bytes, { repair: true });
    expect(reopened.pageCount).toBe(3);
    expect(reopened.doc.getPageCount()).toBe(3);
    // The returned bytes carry the page tree itself: no second recovery was needed to read them.
    expect(asText(opened.bytes)).toMatch(/\/Pages \d+ 0 R/);
  });

  it('sends the page-tree failure event at most once for a file the repairs cannot finish', async () => {
    vi.mocked(reportMaintenanceEvent).mockClear();
    // Versionless header, two page-tree roots (cannot be told apart), and a startxref with no number.
    const broken = latin1(noOffset(noVersion(asText(twoRoots()))));
    await expect(openPdfDoc(broken, { repair: true })).rejects.toThrow();
    const failed = vi.mocked(reportMaintenanceEvent).mock.calls.filter(([event]) => event.properties.outcome === 'failed');
    expect(failed.length).toBeLessThanOrEqual(1);
  });
});

const encryptedFixture = () => new Uint8Array(readFileSync(new URL('../__fixtures__/encrypted/owner-only.pdf', import.meta.url)));

describe('the header repair looks only at the first %PDF-', () => {
  it('leaves a good header alone when a later %PDF- sits in a comment, even though the file fails to parse', async () => {
    const spy = vi.spyOn(PDF_REPAIRS[0], 'apply');
    const text = '%PDF-1.7\n% see %PDF-\n1 0 obj\n<<>>\nendobj\nstartxref\nendobj\nstartxref\n0\n%%EOF';
    await expect(openPdfDoc(latin1(text))).rejects.toMatchObject({ name: 'PdfParseFailed' });
    expect(spy).toHaveBeenCalled();
    expect(spy.mock.results[0]!.value).toBeNull();
    vi.restoreAllMocks();
  });

  it('completes a partial version: %PDF-1 then a line end becomes %PDF-1.7', async () => {
    const opened = await expectRepaired(twoPagesPartial(await twoPages()), 'header_version');
    expect(asText(opened.bytes.subarray(0, 9))).toBe('%PDF-1.7\n');
  });
});

const twoPagesPartial = (text: string) => text.replace(/^%PDF-\d\.\d\n/, '%PDF-1\n');

describe('the startxref repair only touches the trailer keyword', () => {
  const apply = (text: string) => PDF_REPAIRS[1].apply(latin1(text));
  it('ignores startxref inside a string or a comment', () => {
    expect(apply('1 0 obj\n(startxref)\nendobj\n%%EOF')).toBeNull();
    expect(apply('1 0 obj\nendobj\n%startxref\n%%EOF')).toBeNull();
  });
  it('still mends a real trailer keyword with no number', () => {
    expect(asText(apply('x\nstartxref\n%%EOF')!)).toBe('x\nstartxref\n0\n%%EOF');
  });
});
