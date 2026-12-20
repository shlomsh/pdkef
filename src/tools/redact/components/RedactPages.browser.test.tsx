import { render } from 'preact';
import { useReducer, useRef } from 'preact/hooks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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

async function openDocument() {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < PAGES; i += 1) {
    const page = pdf.addPage(i === LANDSCAPE ? [842, 595] : [595, 842]);
    const { width, height } = page.getSize();
    page.drawRectangle({ x: 0, y: 0, width, height, color: rgb(i / 255, 200 / 255, 100 / 255) });
  }
  return (await getPdfjs()).getDocument({ data: await pdf.save() }).promise;
}

/** A whiteout repeated onto the last page, which is not drawn when the file opens. */
const farWhiteout = { id: 'far', pageIndex: PAGES - 1, type: 'whiteout', left: 40, top: 40, width: 20, height: 5, colorMode: 'auto' } as RedactElement;

let drawing: DrawnPages;
let elements: readonly RedactElement[];

function Column({ pdf, memoryGb }: { pdf: PDFDocumentProxy; memoryGb: number }) {
  const [state, dispatch] = useReducer(redactReducer, undefined, () => {
    const start = initialRedactState({ activeColor: '#ffffff', activeBlurStrength: 0.3, brush: { mode: 'box', size: 12 } });
    return { ...start, edits: { ...start.edits, elements: [farWhiteout] } };
  });
  elements = state.edits.elements;
  const pageWrapperRefs = useRef<(HTMLElement | null)[]>([]);
  const sizes = usePageSizesPt(pdf, PAGES);
  const colours = usePageColours({ elements, dispatch, pageWrapperRefs });
  drawing = useDrawnPages({ pdfDocument: pdf, numPages: PAGES, pageSizes: sizes, pageWrapperRefs, memoryGb });
  return (
    <div data-sized={sizes.length === PAGES}>
      {Array.from({ length: PAGES }, (_, i) => (
        <div key={i} data-page={i} ref={(el) => { pageWrapperRefs.current[i] = el; }}>
          <PagePaper index={i} size={sizes[i]} drawn={drawing.drawn.has(i)} onPainted={colours.handlePagePainted} onReleased={colours.handlePageReleased}>
            {drawing.drawn.has(i) && <PdfPageCanvas pdfDocument={pdf} pageNum={i + 1} softer={drawing.softer.has(i)} onPaintFailed={() => drawing.handlePaintFailed(i)} />}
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
    pdf = await openDocument();
    host = document.createElement('div');
    host.style.cssText = 'width:600px;height:700px;overflow-y:auto';
    document.body.appendChild(host);
  });
  afterEach(async () => {
    render(null, host);
    host.remove();
    await pdf.loadingTask.destroy();
  });

  const drawn = () => [...host.querySelectorAll<HTMLElement>('[data-page]')].filter((page) => page.querySelector('canvas')).map((page) => Number(page.dataset.page));
  const tops = () => [...host.querySelectorAll<HTMLElement>('[data-page]')].map((page) => page.offsetTop);
  const green = (index: number) => {
    const canvas = host.querySelector<HTMLCanvasElement>(`[data-page="${index}"] canvas`);
    return canvas?.width ? canvas.getContext('2d')!.getImageData(5, 5, 1, 1).data.slice(0, 3).join() : 'not drawn';
  };
  const scrollTo = (index: number) => { host.scrollTop = host.querySelector<HTMLElement>(`[data-page="${index}"]`)!.offsetTop - host.offsetTop; };

  it('draws a long file around the view, lets go of the far pages, and never moves a page', async () => {
    // Room for about six pages at this size, so the thirty do not fit.
    render(<Column pdf={pdf} memoryGb={0.4} />, host);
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

    scrollTo(0);
    await waitUntil(() => green(0) === '0,200,100');
    expect(tops(), 'and after coming back').toEqual(places);

    // A page the device would not draw: less room for the others, and one softer try.
    const sharp = drawn().length;
    drawing.handlePaintFailed(0);
    await waitUntil(() => drawing.softer.has(0) && green(0) === '0,200,100');
    expect(drawn().length).toBeLessThanOrEqual(sharp);

    // The same file with room to spare keeps every page, as before.
    render(null, host);
    render(<Column pdf={pdf} memoryGb={8} />, host);
    await waitUntil(() => drawn().length === PAGES);
  });
});
