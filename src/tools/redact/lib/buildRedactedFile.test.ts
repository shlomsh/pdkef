import { describe, expect, it, vi } from 'vitest';
import { buildPdf } from '../../../test/support/redactCheckPdfs.test-helper.ts';
import { buildRedactedFile } from './buildRedactedFile.ts';

const none = { elements: [], removedPlaces: [], details: {} };

describe('buildRedactedFile', () => {
  it('builds a PDF for a PDF source and reports its progress', async () => {
    const onProgress = vi.fn();
    const source = (await buildPdf([{ lines: ['hello'] }])).slice().buffer as ArrayBuffer;
    const blob = await buildRedactedFile({ picture: null, source, ...none, onProgress });
    expect(new TextDecoder().decode((await blob.arrayBuffer()).slice(0, 5))).toBe('%PDF-');
    expect(onProgress).toHaveBeenCalled();
  });

  it('takes the picture path for a picture: bytes that are no picture fail, with no progress said', async () => {
    const onProgress = vi.fn();
    const source = new TextEncoder().encode('not a picture').buffer as ArrayBuffer;
    await expect(buildRedactedFile({ picture: 'image/png', source, ...none, onProgress })).rejects.toBeDefined();
    expect(onProgress).not.toHaveBeenCalled();
  });
});
