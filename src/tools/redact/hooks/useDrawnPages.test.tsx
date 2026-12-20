import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { onReportedError } from '#lib/telemetry/errorReport.ts';
import { isDeviceTrouble } from '../lib/pageLimit.ts';
import useDrawnPages, { type DrawnPages } from './useDrawnPages.ts';

// Which pages are drawn is pageBudget.test.ts and RedactPages.browser.test.tsx. This is the watch for drawing that stops.
describe('drawing that stops', () => {
  const host = document.createElement('div');
  const pdfDocument = {} as PDFDocumentProxy;
  const pageWrapperRefs = { current: [host] as (HTMLElement | null)[] };
  let drawing: DrawnPages;
  let heard: unknown[];
  let stop: () => void;

  function Probe({ file = pdfDocument }: { file?: PDFDocumentProxy }) {
    drawing = useDrawnPages({ pdfDocument: file, numPages: 3, pageSizes: [], pageWrapperRefs, limit: 1024 ** 3 });
    return null;
  }
  const show = (file?: PDFDocumentProxy) => act(() => render(<Probe file={file} />, host));
  const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

  beforeEach(() => {
    vi.useFakeTimers();
    class Observer { observe() {} disconnect() {} }
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no IntersectionObserver; the real one is RedactPages.browser.test.tsx.
    vi.stubGlobal('IntersectionObserver', Observer);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no ResizeObserver.
    vi.stubGlobal('ResizeObserver', Observer);
    heard = [];
    stop = onReportedError((error) => heard.push(error));
  });
  afterEach(() => {
    stop();
    act(() => render(null, host));
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('is told once, as a sign the device is struggling, after 30 seconds without a page', () => {
    show();
    pass(29_000);
    show(); // a render in between does not start the wait again
    expect(heard).toEqual([]);
    pass(1_500);
    expect(heard.map((error) => (error as Error).name)).toEqual(['RedactPagesStalled']);
    expect(isDeviceTrouble(heard[0])).toBe(true);
    pass(120_000);
    expect(heard).toHaveLength(1);
  });

  it('waits afresh for another file opened while pages were still being drawn', () => {
    show();
    pass(20_000);
    show({} as PDFDocumentProxy);
    pass(20_000);
    expect(heard).toEqual([]);
  });

  it('draws a page the browser refused a canvas once more, less sharply, and only once', () => {
    show();
    const refused = () => Object.assign(new Error('no canvas'), { name: 'PageCanvasRefused' });
    act(() => drawing.handlePaintFailed(1, refused()));
    expect([...drawing.softer]).toEqual([1]);
    act(() => drawing.handlePaintFailed(1, refused()));
    expect([...drawing.softer], 'a second refusal is not tried again').toEqual([1]);
  });

  it('is not slow work that keeps moving, nor work that is done', () => {
    show();
    for (const page of [0, 1]) {
      pass(25_000);
      act(() => drawing.handlePainted(page));
    }
    pass(25_000);
    act(() => drawing.handlePaintFailed(2, new Error('bad page')));
    pass(120_000);
    expect(heard).toEqual([]);
    expect(drawing.softer.size, 'a page its own file spoils is not tried again').toBe(0);
  });
});
