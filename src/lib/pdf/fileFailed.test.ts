import { describe, expect, it } from 'vitest';
import { diagnosisOf, DocumentError } from '../telemetry/diagnosedError.ts';
import { exportFailed, openFailed, readFailed } from './fileFailed.ts';

const named = (name: string, message = 'x') => Object.assign(new Error(message), { name });
const MB = 1024 * 1024;

class SampleCanvasFailed extends DocumentError {
  constructor() { super('SampleCanvasFailed', 'a canvas gave nothing', { width: 10 }); }
}

describe('a failed download or open says how big the file was', () => {
  it('keeps the original as the cause and its name as a fact, and sends size and pages as bands', () => {
    const cause = new RangeError('Array buffer allocation failed');
    const error = exportFailed(cause, { bytes: 53 * MB, pages: 40, marks: 3 }) as Error;
    expect(error.name).toBe('PdfExportFailed');
    expect(error.cause).toBe(cause);
    expect(diagnosisOf(error)).toMatchObject({ pillar: 'document', facts: { failed_with: 'RangeError', bytes: 'under_100mb', pages: '11_50', marks: 3 } });
    expect((openFailed(cause, { bytes: 1, stage: 'parse' }) as Error).name).toBe('PdfOpenFailed');
    expect((readFailed(cause, { bytes: 1, pages: 3 }) as Error).name).toBe('PdfReadFailed');
    expect(diagnosisOf(readFailed(cause, { pages: 3 }))?.facts).toEqual({ failed_with: 'RangeError', pages: '2_10' });
  });

  it('leaves out a page count nobody knows yet', () => {
    expect(diagnosisOf(exportFailed(new Error('x'), { bytes: 1, pages: 0 }))?.facts).not.toHaveProperty('pages');
  });

  it('adds the size to an error of ours instead of hiding its name', () => {
    const own = new SampleCanvasFailed();
    expect(exportFailed(own, { bytes: 1 })).toBe(own);
    expect(own.facts).toEqual({ width: 10, bytes: 'under_1mb' });
  });

  it('names a library error that never set its own name by its class', () => {
    class StreamDecodeError extends Error {}
    expect(diagnosisOf(openFailed(new StreamDecodeError('x'), { bytes: 1 }))?.facts).toMatchObject({ failed_with: 'StreamDecodeError' });
  });

  it('never replaces a fact an error of ours already has', () => {
    const own = new SampleCanvasFailed().add({ bytes: 53 * MB });
    exportFailed(own, { bytes: 1, marks: 2 });
    expect(own.facts).toEqual({ width: 10, bytes: 'under_100mb', marks: 2 });
  });

  it.each([
    ['a cancelled run', named('AbortError')],
    ['a cancelled render', named('RenderingCancelledException')],
    ['a protected PDF', named('EncryptedPDFError')],
    ['a protected PDF, minified', named('fm', 'Input document to `PDFDocument.load` is encrypted.')],
    ['a code file that did not load', new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/a.js')],
    ['something that is not an error', 'nope'],
  ])('%s stays as it is: quiet, or counted the way it was', (_, error) => {
    expect(exportFailed(error, { bytes: 1 })).toBe(error);
    expect(openFailed(error, { bytes: 1 })).toBe(error);
  });
});
