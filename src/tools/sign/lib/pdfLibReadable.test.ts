// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { isPdfLibUnreadable, PdfLibProbeTimedOut, unreadableWithin } from './pdfLibReadable.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { pdfLibCannotParse } from '../../../test/support/pdfLibCannotParse.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });
beforeEach(() => { vi.mocked(reportError).mockClear(); }); // a returned mock would run as cleanup, with no error

async function build(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([200, 300]);
  return doc.save({ useObjectStreams: false });
}

describe('isPdfLibUnreadable', () => {
  it('is true for a file pdf-lib cannot parse', async () => {
    expect(await isPdfLibUnreadable(pdfLibCannotParse(await build()))).toBe(true);
  });
  // Every fallback still reports the failure it works around, with the file's shape, so new repairs can follow.
  it('reports the parse failure once, with the file shape, when it says unreadable', async () => {
    expect(await isPdfLibUnreadable(pdfLibCannotParse(await build()))).toBe(true);
    expect(reportError).toHaveBeenCalledTimes(1);
    const [area, error, step] = vi.mocked(reportError).mock.calls[0]!;
    expect(area).toBe('pdf_tool_run');
    expect(step).toBe('pdf_lib_unreadable');
    expect(error).toMatchObject({ name: 'PdfParseFailed', facts: expect.objectContaining({ version: expect.stringMatching(/^1\.\d$/), library_error: 'NumberParsingError' }) });
  });
  it('is false for a file pdf-lib opens', async () => {
    expect(await isPdfLibUnreadable(await build())).toBe(false);
  });
  it('rethrows a failure that is not a parse failure', async () => {
    await expect(isPdfLibUnreadable(new Uint8Array(0))).rejects.toBeDefined();
    await expect(isPdfLibUnreadable(new Uint8Array(0))).rejects.not.toMatchObject({ name: 'PdfParseFailed' });
  });
});

describe('the probe deadline', () => {
  it('names itself and carries its limit', () => {
    const error = new PdfLibProbeTimedOut({ limitMs: 20_000, bytes: 5 });
    expect(error.name).toBe('PdfLibProbeTimedOut');
    expect(error.limitMs).toBe(20_000);
  });
  it('counts a probe that never answers as readable', async () => {
    expect(await unreadableWithin(new Promise<never>(() => {}), 5, 100)).toBe(false);
  });
  it('still reports a parse failure that arrives in time', async () => {
    const open = isPdfLibUnreadable(pdfLibCannotParse(await build()));
    expect(await open).toBe(true);
  });
});
