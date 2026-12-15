import { describe, expect, it } from 'vitest';
import { PdfOpenTimedOut, PdfParseFailed, isPdfLibParseError } from './pdfErrors.ts';

describe('PdfOpenTimedOut', () => {
  it('is a document error that names itself, its limit and its purpose', () => {
    const error = new PdfOpenTimedOut({ purpose: 'compress', limitMs: 60_000, bytes: 1234 });
    expect(error.name).toBe('PdfOpenTimedOut');
    expect(error.pillar).toBe('document');
    expect(error.limitMs).toBe(60_000);
    expect(error.what).toBe('PDF open for compress hit its time limit');
    expect(error.message).toBe('PDF open for compress hit its time limit: limit_ms=60000 purpose=compress bytes=1234');
  });

  it('carries the editor stage facts when given', () => {
    const error = new PdfOpenTimedOut({ purpose: 'editor', limitMs: 20_000, bytes: 9, stage: 'parse', restored: false, taskStarted: true });
    expect(error.facts).toMatchObject({ stage: 'parse', restored: false, task_started: true });
  });
});

const latin1 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

describe('PdfParseFailed', () => {
  // Production 2026-12-15: Redact's details, object list and export failed on a file pdf.js opened, with only
  // "Failed to parse number (line:2 col:3 offset=25)". The next one says what the file looks like.
  it('keeps pdf-lib\'s error as its cause and adds the file\'s technical shape, never its content', () => {
    const cause = Object.assign(new Error('Failed to parse number (line:2 col:3 offset=25): "x"'), { name: 'NumberParsingError' });
    const bytes = latin1('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<< /Type /Catalog >>\nendobj\nxref\n0 1\ntrailer\n<<>>\nstartxref\n123\n%%EOF\n');
    const error = new PdfParseFailed({ bytes, cause });
    expect(error.name).toBe('PdfParseFailed');
    expect(error.pillar).toBe('document');
    expect(error.cause).toBe(cause);
    expect(error.facts).toEqual({
      library_error: 'NumberParsingError', at_line: 2, at_col: 3, at_offset: 25,
      bytes: bytes.byteLength, version: '1.7', binary_marker: true, xref: 'table', startxref: true, eof: true,
    });
  });

  it('says what is missing: no version, no xref, no startxref number, no end marker', () => {
    const error = new PdfParseFailed({ bytes: latin1('%PDF-\n1 0 obj\n<<>>\nendobj\nstartxref\n'), cause: new Error('Failed to parse PDF document') });
    expect(error.facts).toMatchObject({ version: 'none', binary_marker: false, xref: 'none', startxref: false, eof: false });
    expect(error.facts).not.toHaveProperty('at_line');
  });

  it('tells a cross-reference stream from a table', () => {
    const error = new PdfParseFailed({ bytes: latin1('%PDF-1.5\n9 0 obj\n<< /Type /XRef /W [1 2 1] >>\nstream\nendstream\nendobj\nstartxref\n9\n%%EOF'), cause: new Error('x') });
    expect(error.facts).toMatchObject({ version: '1.5', xref: 'stream', startxref: true, eof: true });
  });
});

describe('isPdfLibParseError', () => {
  it('knows pdf-lib\'s parse errors by name and nothing else', () => {
    for (const name of ['NumberParsingError', 'PDFParsingError', 'MissingKeywordError', 'StalledParserError']) {
      expect(isPdfLibParseError(Object.assign(new Error('x'), { name }))).toBe(true);
    }
    for (const name of ['EncryptedPDFError', 'MissingPDFHeaderError', 'TypeError']) {
      expect(isPdfLibParseError(Object.assign(new Error('x'), { name }))).toBe(false);
    }
    expect(isPdfLibParseError('x')).toBe(false);
  });
});
