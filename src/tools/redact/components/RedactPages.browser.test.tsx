import { render } from 'preact';
import { useReducer, useRef } from 'preact/hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument, rgb } from '@cantoo/pdf-lib';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { getPdfjs } from '#lib/pdf/loadPdfjs.js';
import { waitUntil } from '../../../test/support/waitUntil.ts';
import PdfPageCanvas from '#editor-ui/PdfPageCanvas.tsx';
import PagePaper from './PagePaper.tsx';
import useDrawnPages, { type DrawnPages } from '../hooks/useDrawnPages.ts';
import usePageColours from '../hooks/usePageColours.ts';
import usePageSizesPt from '../hooks/usePageSizesPt.ts';
import type { RedactElement } from '../lib/redactElements.ts';
import { initialRedactState, redactReducer } from '../state/redactState.ts';

// One browser test: real pages, real scrolling and real canvases are what the layers below cannot show.
const PAGES = 30;
const LANDSCAPE = 12;
const MB = 1024 ** 2;

async function openDocument(blue = 100) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < PAGES; i += 1) {
    const page = pdf.addPage(i === LANDSCAPE ? [842, 595] : [595, 842]);
    const { width, height } = page.getSize();
    page.drawRectangle({ x: 0, y: 0, width, height, color: rgb(i / 255, 200 / 255, blue / 255) });
  }
  return (await getPdfjs()).getDocument({ data: await pdf.save() }).promise;
}

/** A whiteout repeated onto the last page, which is not drawn when the file opens. */
const farWhiteout = { id: 'far', pageIndex: PAGES - 1, type: 'whiteout', left: 40, top: 40, width: 20, height: 5, colorMode: 'auto' } as RedactElement;

let drawing: DrawnPages;
let elements: readonly RedactElement[];

function Column({ pdf, limit }: { pdf: PDFDocumentProxy; limit: number }) {
  const [state, dispatch] = useReducer(redactReducer, undefined, () => {
    const start = initialRedactState({ activeColor: '#ffffff', activeBlurStrength: 0.3, brush: { mode: 'box', size: 12 } });
    return { ...start, edits: { ...start.edits, elements: [farWhiteout] } };
  });
  elements = state.edits.elements;
  const pageWrapperRefs = useRef<(HTMLElement | null)[]>([]);
  const sizes = usePageSizesPt(pdf, PAGES);
  const colours = usePageColours({ elements, dispatch, pageWrapperRefs });
  drawing = useDrawnPages({ pdfDocument: pdf, numPages: PAGES, pageSizes: sizes, pageWrapperRefs, limit });
  return (
    <div data-sized={sizes.length === PAGES}>
      {Array.from({ length: PAGES }, (_, i) => (
        <div key={i} data-page={i} ref={(el) => { pageWrapperRefs.current[i] = el; }}>
          <PagePaper
            index={i} shape={drawing.shapeOf(i)} pdfDocument={pdf} look={pdf} drawn={drawing.drawn.has(i)} copyPixels={drawing.copyPixels}
            onPainted={(index) => { drawing.handlePainted(index); colours.handlePagePainted(index); }}
            onReleased={(index) => { drawing.handleReleased(index); colours.handlePageReleased(index); }}
          >
            {drawing.drawn.has(i) && <PdfPageCanvas pdfDocument={pdf} pageNum={i + 1} softer={drawing.softer.has(i)} onPaintFailed={(error) => drawing.handlePaintFailed(i, error)} />}
          </PagePaper>
        </div>
      ))}
    </div>
  );
}

describe('the pages Redact keeps drawn', () => {
  let host: HTMLElement;
  let pdf: PDFDocumentProxy;
  beforeEach(async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a softer drawing differs only on a screen denser than this test browser's.
    vi.stubGlobal('devicePixelRatio', 2);
    pdf = await openDocument();
    host = document.createElement('div');
    host.style.cssText = 'width:600px;height:700px;overflow-y:auto';
    document.body.appendChild(host);
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    render(null, host);
    host.remove();
    await pdf.loadingTask.destroy();
  });

  const drawn = () => [...host.querySelectorAll<HTMLElement>('[data-page]')].map((page) => Number(page.dataset.page)).filter((index) => sharp(index));
  const tops = () => [...host.querySelectorAll<HTMLElement>('[data-page]')].map((page) => page.offsetTop);
  const pageAt = (index: number) => host.querySelector<HTMLElement>(`[data-page="${index}"]`)!;
  const colourOf = (canvas: HTMLCanvasElement | null | undefined) => (canvas?.width ? canvas.getContext('2d')!.getImageData(5, 5, 1, 1).data.slice(0, 3).join() : 'not drawn');
  const sharp = (index: number) => pageAt(index).querySelector<HTMLCanvasElement>('canvas:not([data-page-copy] canvas)');
  const copy = (index: number) => pageAt(index).querySelector<HTMLCanvasElement>('[data-page-copy] canvas');
  const green = (index: number) => colourOf(sharp(index));
  const scrollTo = (index: number) => { host.scrollTop = host.querySelector<HTMLElement>(`[data-page="${index}"]`)!.offsetTop - host.offsetTop; };

  it('draws a long file around the view, lets go of the far pages, and never moves a page', async () => {
    // Room for about six pages at this size, so the thirty do not fit.
    render(<Column pdf={pdf} limit={110 * MB} />, host);
    await waitUntil(() => host.querySelector('[data-sized="true"]') !== null && green(0) === '0,200,100');
    expect(drawn(), 'at open: the view and its neighbours').toEqual([0, 1, 2]);
    const places = tops();
    const [first] = host.querySelectorAll<HTMLCanvasElement>('canvas');

    scrollTo(LANDSCAPE);
    await waitUntil(() => green(LANDSCAPE) === `${LANDSCAPE},200,100`);
    scrollTo(PAGES - 1);
    await waitUntil(() => green(PAGES - 1) === `${PAGES - 1},200,100` && !drawn().includes(0));
    expect(drawn().length, 'within the room there is').toBeLessThanOrEqual(8);
    expect([first.width, first.height], 'a page let go gives its pixels back').toEqual([0, 0]);
    expect(tops(), 'every page stays where it was').toEqual(places);
    await waitUntil(() => (elements[0] as { color?: string }).color !== undefined);
    expect((elements[0] as { color?: string }).color, 'the far whiteout took its own page\'s colour once drawn').toBe('#1dc864');

    // Coming back: the soft copy shows until the page is drawn again, and is gone once it is.
    expect(colourOf(copy(0)), 'a page let go leaves a soft copy of itself').toBe('0,200,100');
    expect(copy(0)!.width * copy(0)!.height).toBeLessThanOrEqual(drawing.copyPixels);
    let blank = 0;
    const watch = () => { if (green(0) !== '0,200,100' && colourOf(copy(0)) !== '0,200,100') blank += 1; };
    const observer = new MutationObserver(watch);
    observer.observe(pageAt(0), { childList: true, subtree: true });
    scrollTo(0);
    await waitUntil(() => { watch(); return green(0) === '0,200,100' && copy(0) === null; });
    observer.disconnect();
    expect(blank, 'the page is never blank on the way').toBe(0);
    expect(tops(), 'and after coming back').toEqual(places);

    // The browser refuses the next page its canvas: it is tried once more, less sharply, and is there.
    const getContext = HTMLCanvasElement.prototype.getContext;
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser refuses a canvas only when the device is out of room, which a test cannot bring about.
    const refuse = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, ...args: unknown[]) {
      if (!this.closest('[data-page="20"]')) return Reflect.apply(getContext, this, args);
      refuse.mockRestore();
      return null;
    } as never);
    const usual = sharp(0)!.width;
    scrollTo(20);
    await waitUntil(() => drawing.softer.has(20) && green(20) === '20,200,100');
    expect(sharp(20)!.width).toBeLessThan(usual);

    // Another file in the same place never shows a page of the one before it.
    const other = await openDocument(50);
    expect(copy(PAGES - 1)).not.toBe(null);
    render(<Column pdf={other} limit={110 * MB} />, host);
    expect(copy(PAGES - 1)).toBe(null);
    scrollTo(0);
    await waitUntil(() => green(0) === '0,200,50');
    render(null, host);
    await other.loadingTask.destroy();

    // The same file with room to spare keeps every page, as before.
    render(null, host);
    render(<Column pdf={pdf} limit={1024 * MB} />, host);
    await waitUntil(() => drawn().length === PAGES && green(PAGES - 1) === `${PAGES - 1},200,100`);
    expect(host.querySelector('[data-page-copy] canvas'), 'and makes no soft copies').toBe(null);
  });
});
