import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { onReportedError } from '#lib/telemetry/errorReport.ts';
import { isDeviceTrouble } from './pageLimit.ts';
import useDrawnPages, { type DrawnPages } from './useDrawnPages.ts';

// Which pages are drawn is pageBudget.test.ts and RedactPages.browser.test.tsx. This is the watch for drawing that stops.
describe('drawing that stops', () => {
  const host = document.createElement('div');
  const pdfDocument = {} as PDFDocumentProxy;
  const pageWrapperRefs = { current: [host] as (HTMLElement | null)[] };
  const sizesRead = { current: 0 };
  let drawing: DrawnPages;
  let heard: unknown[];
  let stop: () => void;

  function Probe({ file = pdfDocument, limit = 1024 ** 3 }: { file?: PDFDocumentProxy; limit?: number }) {
    drawing = useDrawnPages({ tool: 'redact', pdfDocument: file, numPages: 3, pageSizes: [], sizesRead, pageWrapperRefs, limit });
    return null;
  }
  const show = (file?: PDFDocumentProxy, limit?: number) => act(() => render(<Probe file={file} limit={limit} />, host));
  const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

  beforeEach(() => {
    vi.useFakeTimers();
    class Observer { observe() {} disconnect() {} }
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no IntersectionObserver; the real one is RedactPages.browser.test.tsx.
    vi.stubGlobal('IntersectionObserver', Observer);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no ResizeObserver.
    vi.stubGlobal('ResizeObserver', Observer);
    heard = [];
    sizesRead.current = 0;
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

  it('says what the drawing looked like when it stopped, as it was then, not as it was when the file opened', () => {
    show();
    act(() => drawing.handlePainted(0));
    act(() => drawing.handlePaintFailed(1, Object.assign(new Error('no canvas'), { name: 'PageCanvasRefused' })));
    show(undefined, 512 * 1024 ** 2); // the limit the device learnt after the file opened
    pass(30_500);
    const { facts } = heard[0] as { facts: Record<string, unknown> };
    expect(Object.values(facts).filter((value) => typeof value === 'number' && value > 2), 'no exact page count or position').toEqual([30_000, 30_000, 512]);
    expect(facts).toMatchObject({
      pages: '2_10',
      wanted_pages: '2_10',
      done_pages: '2_10',
      waiting_pages: '1',
      softer_pages: '1',
      before_view_pages: '0',
      in_view_pages: '1',
      in_view_waiting_pages: '0',
      sizes_read_pages: '0',
      // jsdom's observers never answer: no width yet, so the page sizes cannot be costed (a hang in our code, not a slow device).
      width_css: 0,
      sized: false,
      dpr: 1,
      limit_mb: 512,
    });
  });

  it('says how many page sizes had been read by then, while the hook itself has none yet', () => {
    show();
    sizesRead.current = 2; // read after the last render: the hook is handed the sizes only once every page has answered
    pass(30_500);
    expect((heard[0] as { facts: Record<string, unknown> }).facts).toMatchObject({ sized: false, sizes_read_pages: '2_10' });
  });

  it('says the page on screen was one of those waiting', () => {
    show();
    pass(30_500);
    expect((heard[0] as { facts: Record<string, unknown> }).facts).toMatchObject({ in_view_waiting_pages: '1', waiting_pages: '2_10' });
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

  it('says a page is painted only once its drawing is done', () => {
    show();
    expect(drawing.isPainted(0)).toBe(false);
    act(() => drawing.handlePainted(0));
    expect(drawing.isPainted(0)).toBe(true);
    act(() => drawing.handleReleased(0));
    expect(drawing.isPainted(0)).toBe(false);
  });
});

describe('pages of different widths', () => {
  const host = document.createElement('div');
  const pdfDocument = {} as PDFDocumentProxy;
  const pageWrapperRefs = { current: [host] as (HTMLElement | null)[] };
  const sizesRead = { current: 8 };
  const pageSizes = Array.from({ length: 8 }, () => ({ width: 100, height: 100 }));
  // At dpr 1 a narrow page costs well under a megabyte and a wide one several, so only a wide page breaks this limit.
  const limit = 6 * 1024 ** 2;
  let drawing: DrawnPages;

  function Probe({ widths }: { widths: number[] }) {
    drawing = useDrawnPages({ tool: 'highlight', pdfDocument, numPages: 8, pageSizes, sizesRead, pageWrapperRefs, limit, widths });
    return null;
  }
  const show = (widths: number[]) => act(() => render(<Probe widths={widths} />, host));
  const narrow = Array.from({ length: 8 }, () => 100);
  /** Every page that is started gets done, until no other starts. */
  const drawAll = () => {
    for (let page; (page = [...drawing.drawn].find((index) => !drawing.isPainted(index))) !== undefined;) {
      const next = page;
      act(() => drawing.handlePainted(next));
    }
  };

  beforeEach(() => {
    class Observer { observe() {} disconnect() {} }
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no IntersectionObserver; the real one is RedactPages.browser.test.tsx.
    vi.stubGlobal('IntersectionObserver', Observer);
  });
  afterEach(() => {
    act(() => render(null, host));
    vi.unstubAllGlobals();
  });

  it('costs each page at its own width, with no page measured on screen', () => {
    show(narrow);
    drawAll();
    expect(drawing.drawn.size).toBe(8);
    show(narrow.map((width, index) => (index === 7 ? 1000 : width)));
    expect(drawing.drawn.has(7)).toBe(false);
  });

  it('gives each page the shape of a drawing at its own width', () => {
    show(narrow.map((width, index) => (index === 1 ? 333 : width)));
    expect(drawing.shapeOf(0)).not.toBe(drawing.shapeOf(1));
  });

  it('costs nothing until every page has a width', () => {
    show(narrow.map((width, index) => (index === 7 ? 0 : width)));
    drawAll();
    expect([...drawing.drawn]).toEqual([0, 1, 2]);
    expect(drawing.shapeOf(7)).toBe('100 / 100');
  });
});

describe('the order pages are drawn in, where all of them fit', () => {
  const host = document.createElement('div');
  const wrappers = Array.from({ length: 18 }, () => document.createElement('div'));
  const sizes = wrappers.map(() => ({ width: 600, height: 800 }));
  const widths = wrappers.map(() => 600);
  let drawing: DrawnPages;
  let scrollTo: (index: number) => void = () => {};
  function Probe({ file }: { file: PDFDocumentProxy }) {
    drawing = useDrawnPages({ tool: 'redact', pdfDocument: file, numPages: 18, pageSizes: sizes, sizesRead: { current: 18 }, pageWrapperRefs: { current: wrappers }, limit: 1024 ** 3, widths });
    return null;
  }
  const open = () => act(() => render(<Probe file={{} as PDFDocumentProxy} />, host));
  const started = () => [...drawing.drawn].filter((page) => !drawing.isPainted(page)).sort((a, b) => a - b);
  beforeEach(() => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no IntersectionObserver.
    vi.stubGlobal('IntersectionObserver', class {
      constructor(tell: (entries: object[]) => void) {
        scrollTo = (index) => act(() => tell(wrappers.map((target, at) => ({ target, isIntersecting: at === index }))));
      }
      observe() {}
      disconnect() {}
    });
    open();
  });
  afterEach(() => { act(() => render(null, host)); vi.unstubAllGlobals(); });

  it('starts two pages, and another as each one is done', () => {
    expect(started()).toEqual([0, 1]);
    act(() => drawing.handlePainted(0));
    expect(started()).toEqual([1, 2]);
    act(() => drawing.handlePainted(1));
    expect(started()).toEqual([2, 3]);
    expect(drawing.isPainted(0) && drawing.drawn.has(0), 'a page done stays').toBe(true);
  });

  it('gives the turn to the page scrolled to', () => {
    scrollTo(9);
    expect(started()).toEqual([9, 10]);
  });

  it('starts another file from two pages too, however many of the one before were done', () => {
    for (let page = 0; page < 18; page += 1) act(() => drawing.handlePainted(page));
    open();
    expect(started()).toEqual([0, 1]);
    expect(drawing.drawn.size).toBe(2);
  });
});

describe('pages the view passes', () => {
  const host = document.createElement('div');
  const wrappers = Array.from({ length: 30 }, () => document.createElement('div'));
  const file = {} as PDFDocumentProxy;
  const sizes = wrappers.map(() => ({ width: 600, height: 800 }));
  const widths = wrappers.map(() => 600);
  let drawing: DrawnPages;
  let scrollTo: (index: number) => void = () => {};
  function Probe() {
    drawing = useDrawnPages({ tool: 'highlight', pdfDocument: file, numPages: 30, pageSizes: sizes, sizesRead: { current: 30 }, pageWrapperRefs: { current: wrappers }, limit: 1, widths });
    return null;
  }
  /** The view has been still long enough to draw what it shows. */
  const settle = () => act(() => { vi.advanceTimersByTime(200); });
  beforeEach(() => {
    vi.useFakeTimers();
    let shown = 0;
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no IntersectionObserver.
    vi.stubGlobal('IntersectionObserver', class {
      constructor(private tell: (entries: object[]) => void) {
        scrollTo = (index) => act(() => { this.tell([{ target: wrappers[shown], isIntersecting: false }, { target: wrappers[index], isIntersecting: true }]); shown = index; });
      }
      observe() {}
      disconnect() {}
    });
    act(() => render(<Probe />, host));
  });
  afterEach(() => { act(() => render(null, host)); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('are not drawn: only the one where it stops is, so it does not wait behind the rest', () => {
    scrollTo(0);
    act(() => drawing.handlePainted(0));
    const asked = new Set<number>();
    for (let page = 1; page <= 20; page += 1) {
      scrollTo(page);
      act(() => { vi.advanceTimersByTime(40); });
      drawing.drawn.forEach((each) => asked.add(each));
    }
    expect([...asked].filter((page) => page > 2), 'passed at 40 ms a page').toEqual([]);
    settle();
    expect(drawing.drawn.has(20)).toBe(true);
    expect([...drawing.drawn].filter((page) => page > 2 && page < 18)).toEqual([]);
  });

  it('are drawn once a second on a long scroll that never rests, so it is not blank to its end', () => {
    scrollTo(0);
    const firstAsked: number[] = [];
    for (let page = 1; page <= 29; page += 1) {
      scrollTo(page);
      act(() => { vi.advanceTimersByTime(100); });
      if (drawing.drawn.has(page)) firstAsked.push(page);
    }
    expect(firstAsked.length).toBeGreaterThanOrEqual(2);
    // Twice in 2.9 seconds, each time with the page after it: far from all 29.
    expect(firstAsked.length).toBeLessThanOrEqual(6);
  });

  it('are drawn where the view turns back to before it was still', () => {
    scrollTo(0);
    scrollTo(20);
    settle();
    scrollTo(5);
    act(() => { vi.advanceTimersByTime(80); });
    scrollTo(20);
    settle();
    expect(drawing.drawn.has(20)).toBe(true);
    expect(drawing.drawn.has(5)).toBe(false);
  });

  it('are drawn at once where the file opens', () => {
    expect(drawing.drawn.has(0)).toBe(true);
  });

  it('include the one under the pointer, which stays drawn while the press lasts, however far the scroll goes, and is let go after it', () => {
    scrollTo(0);
    act(() => drawing.handlePainted(0));
    drawing.hold(0);
    scrollTo(20);
    settle();
    expect(drawing.drawn.has(0)).toBe(true);
    window.dispatchEvent(new Event('pointerup'));
    scrollTo(21);
    settle();
    expect(drawing.drawn.has(0)).toBe(false);
  });
});
