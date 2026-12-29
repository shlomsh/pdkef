// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildPdf, openOriginal } from '../../../../test/support/redactCheckPdfs.test-helper.ts';
import { watchSlices } from '../../../../test/support/renderSlices.ts';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { paintPage } from './renderBoxes.ts';

describe('paintPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // The check's pages are never on screen, so no animation frame is worth waiting for.
  it('steps the render on tasks, never on animation frames', async () => {
    const { doc, close } = await openOriginal(await buildPdf([{ lines: ['Dana Levi'] }]), PDFJS_WASM_URL);
    const page = await doc.getPage(1);
    const { frames, seen, closedPorts } = watchSlices(page);
    await paintPage(page, () => document.createElement('canvas'));
    expect(frames).not.toHaveBeenCalled();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((slice) => slice.afterTask)).toBe(true);
    expect(closedPorts).toHaveBeenCalledTimes(2);
    await close();
  });
});
