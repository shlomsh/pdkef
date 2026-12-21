import { describe, expect, it } from 'vitest';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { thumbnailFailure } from './thumbnailFailure.ts';

const entry = (size: number, pageCount: number | null) => ({ file: { size } as File, pageCount });

describe('thumbnailFailure', () => {
  it('says how big the file was and how many pages it had', () => {
    const failure = thumbnailFailure(new Error('Invalid page request.'), entry(3 * 1024 ** 2, 12));
    expect(failure).toMatchObject({ name: 'PdfReadFailed', cause: { message: 'Invalid page request.' } });
    expect(diagnosisOf(failure)?.facts).toMatchObject({ failed_with: 'Error', pages: '11_50' });
    expect(Object.keys(diagnosisOf(failure)?.facts ?? {})).toContain('bytes');
  });

  it('leaves the page count out when the file was not read that far', () => {
    expect(Object.keys(diagnosisOf(thumbnailFailure(new Error('x'), entry(10, null)))?.facts ?? {})).not.toContain('pages');
  });
});
