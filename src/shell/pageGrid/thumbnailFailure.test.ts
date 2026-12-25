import { describe, expect, it } from 'vitest';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { thumbnailFailure } from './thumbnailFailure.ts';

const entry = (size: number, pageCount: number | null) => ({ file: { size } as File, pageCount });

describe('thumbnailFailure', () => {
  it('says how big the file was and how many pages it had', () => {
    const failure = thumbnailFailure('SplitDrawThumbnail', new Error('Invalid page request.'), entry(3 * 1024 ** 2, 12), 2);
    expect(failure).toMatchObject({ name: 'SplitDrawThumbnailFailed', cause: { message: 'Invalid page request.' } });
    expect(diagnosisOf(failure)?.facts).toMatchObject({ failed_with: 'Error', pages: '11_50', page: '2_10' });
    expect(Object.keys(diagnosisOf(failure)?.facts ?? {})).toContain('bytes');
  });

  it('says unknown when the file was not read that far', () => {
    expect(diagnosisOf(thumbnailFailure('SplitDrawThumbnail', new Error('x'), entry(10, null), 0))?.facts).toMatchObject({ pages: 'unknown' });
  });
});
