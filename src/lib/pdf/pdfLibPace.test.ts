// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument, ParseSpeeds } from '@cantoo/pdf-lib';
import { parsePace, savePace } from './pdfLibPace.ts';
import { openPdfDoc } from './openPdfDoc.ts';

function setVisibility(state: 'hidden' | 'visible') {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot hide a page
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
}

afterEach(() => {
  vi.useRealTimers();
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: restore jsdom's own value
  delete (document as { visibilityState?: unknown }).visibilityState;
});

describe('pdf-lib pace', () => {
  it('a hidden page asks pdf-lib to stop yielding to timers', () => {
    setVisibility('hidden');
    expect(savePace()).toEqual({ objectsPerTick: Infinity });
    expect(parsePace()).toEqual({ parseSpeed: ParseSpeeds.Fastest });
  });

  it('a visible page yields only every 1500 objects, so a page hidden mid-job waits for few timer ticks', () => {
    setVisibility('visible');
    expect(savePace()).toEqual({ objectsPerTick: 1500 });
    expect(parsePace()).toEqual({ parseSpeed: ParseSpeeds.Fast });
  });

  it('a hidden page opens and saves a large document with timers that never fire', async () => {
    const source = await PDFDocument.create();
    for (let i = 0; i < 260; i++) source.addPage([100, 100]);
    const bytes = await source.save();
    expect(source.context.enumerateIndirectObjects().length).toBeGreaterThan(200);

    setVisibility('hidden');
    vi.useFakeTimers(); // never advanced: any waitForTick would hang
    const { doc } = await openPdfDoc(bytes);
    const saved = await doc.save(savePace());
    vi.useRealTimers();
    expect((await PDFDocument.load(saved)).getPageCount()).toBe(260);
  });
});
