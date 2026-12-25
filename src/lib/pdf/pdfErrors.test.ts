import { describe, expect, it } from 'vitest';
import { PdfOpenTimedOut, PdfParseFailed, isPdfLibParseError } from './pdfErrors.ts';

describe('PdfOpenTimedOut', () => {
  it('is a document error that names itself, its limit and its purpose', () => {
    const error = new PdfOpenTimedOut({ purpose: 'compress', limitMs: 60_000, bytes: 1234 });
    expect(error.name).toBe('PdfOpenTimedOut');
    expect(error.pillar).toBe('document');
    expect(error.limitMs).toBe(60_000);
    expect(error.what).toBe('PDF open for compress hit its time limit');
    expect(error.message).toBe('PDF open for compress hit its time limit: limit_ms=60000 purpose=compress bytes=under_1mb pages=unknown');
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
      library_error: 'NumberParsingError', at_line: 2, at_offset: 25,
      bytes: 'under_1mb', version: '1.7', binary_marker: true, xref: 'table', startxref: true, eof: true, pages: 'unknown',
    });
  });

  it('gives the position as a percentage once it is past the header region, so it never reveals the file size', () => {
    const cause = Object.assign(new Error('Failed to parse number (line:900 col:3 offset=5000): "x"'), { name: 'NumberParsingError' });
    const error = new PdfParseFailed({ bytes: new Uint8Array(20_000).fill(32), cause });
    expect(error.facts).toMatchObject({ at_pct: 25 });
    expect(error.facts).not.toHaveProperty('at_offset');
    expect(error.facts).not.toHaveProperty('at_line');
    const edge = new PdfParseFailed({ bytes: new Uint8Array(20_000).fill(32), cause: Object.assign(new Error('x (line:2 col:3 offset=4095)'), { name: 'NumberParsingError' }) });
    expect(edge.facts).toMatchObject({ at_line: 2, at_offset: 4095 });
    expect(edge.facts).not.toHaveProperty('at_pct');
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

describe('PdfParseFailed producer and creator families', () => {
  const failed = (tail: string) => new PdfParseFailed({ bytes: latin1(`%PDF-\n${tail}`), cause: new Error('x') });

  it('names only the family, never a document name or a year', () => {
    const error = failed('/Producer (Acrobat Distiller 9.0 \\(Windows\\)) /Creator (Microsoft Word - Tax return 2024.docx)');
    expect(error.facts).toMatchObject({ producer_family: 'acrobat', creator_family: 'word' });
    expect(error.facts).not.toHaveProperty('producer');
    expect(error.facts).not.toHaveProperty('creator');
    for (const secret of ['Tax', 'return', '2024', 'docx', '9.0']) {
      expect(JSON.stringify(error.facts)).not.toContain(secret);
      expect(error.message).not.toContain(secret);
    }
  });

  it('files an unknown maker under other, and reads the head as well as the tail', () => {
    expect(failed('/Producer (My Own Tool 3)').facts.producer_family).toBe('other');
    expect(failed(`/Producer (Skia/PDF m120)${' '.repeat(200_000)}`).facts.producer_family).toBe('chrome');
  });

  it('picks the first family in order: Google Docs before Chrome, Adobe Scan before Acrobat', () => {
    expect(failed('/Producer (Skia/PDF m99 Google Docs Renderer)').facts.producer_family).toBe('google_docs');
    expect(failed('/Creator (Adobe Scan 24.1)').facts.creator_family).toBe('adobe_scan');
    expect(failed('/Producer (Microsoft: Print To PDF)').facts.producer_family).toBe('microsoft_print');
  });

  it('has no fact for a hex string, a string over 200 characters, or no maker at all', () => {
    const hex = failed(`/Producer <4142> /Creator (${'b'.repeat(201)})`);
    expect(hex.facts).not.toHaveProperty('producer_family');
    expect(hex.facts).not.toHaveProperty('creator_family');
    const none = failed('trailer << /Size 1 >>');
    expect(none.facts).not.toHaveProperty('producer_family');
    expect(none.facts).not.toHaveProperty('creator_family');
  });

  it('leaves room for repaired_by to be added after every other fact', () => {
    const error = new PdfParseFailed({ bytes: latin1('%PDF-\n/Producer (iText) /Creator (Word)'), cause: Object.assign(new Error('x (line:2 col:3 offset=25)'), { name: 'NumberParsingError' }) });
    error.add({ repaired_by: 'header_version+startxref' });
    expect(error.facts.repaired_by).toBe('header_version+startxref');
    expect(error.facts).toHaveProperty('creator_family');
  });
});
