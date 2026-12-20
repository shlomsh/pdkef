import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pointAtLegacyWorker } from '../../../test/support/realPdfjs.ts';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import usePageTexts from './usePageTexts.ts';
import { buildPdf, openOriginal } from '../../../test/support/redactCheckPdfs.test-helper.ts';
import { waitUntil } from '../../../test/support/waitUntil.ts';

pointAtLegacyWorker(pdfjs);

describe('usePageTexts releases its pages (PDK-165)', () => {
  let container: HTMLDivElement;
  let close: (() => Promise<void>) | null = null;
  afterEach(async () => {
    act(() => { render(null, container); });
    container.remove();
    vi.restoreAllMocks();
    await close?.();
  });

  it('cleans up every page it read, once each', async () => {
    const bytes = await buildPdf([{ lines: ['one'] }, { lines: ['two'] }, { lines: ['three'] }]);
    const opened = await openOriginal(bytes, PDFJS_WASM_URL);
    close = opened.close;
    // Observe only: the real cleanup still runs.
    const cleanup = vi.spyOn(Object.getPrototypeOf(await opened.doc.getPage(1)) as { cleanup(): void }, 'cleanup');
    const seen: { status: string } = { status: 'idle' };
    container = document.createElement('div');
    function Harness() {
      seen.status = usePageTexts(opened.doc, 3, true).status;
      return null;
    }
    act(() => { render(h(Harness, {}), container); });
    await waitUntil(() => seen.status === 'ready');
    expect(cleanup).toHaveBeenCalledTimes(3);
    expect(new Set(cleanup.mock.contexts.map((page) => (page as { pageNumber: number }).pageNumber))).toEqual(new Set([1, 2, 3]));
  });
});
