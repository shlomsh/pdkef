import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { pageCanvas } from '../lib/pageCanvas.ts';
import { drawnPageMs, resetPageClockForTests } from '../lib/pageClock.ts';
import PagePaper from './PagePaper.tsx';

const file = {} as PDFDocumentProxy;

describe('PagePaper (PDK-165)', () => {
  const host = document.body.appendChild(document.createElement('div'));
  afterEach(() => act(() => render(null, host)));

  function show({ drawn, look = file, open = file }: { drawn: boolean; look?: PDFDocumentProxy; open?: PDFDocumentProxy }) {
    act(() => render(
      <PagePaper index={0} shape="100 / 140" pdfDocument={open} look={look} drawn={drawn} copyPixels={50 * 70} onPainted={() => {}} onReleased={() => {}}>
        {drawn ? <canvas width={100} height={140} /> : null}
      </PagePaper>,
      host,
    ));
  }
  function paint(from: PDFDocumentProxy = file) {
    const canvas = host.querySelector<HTMLCanvasElement>('[data-page-copy] ~ canvas')!;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#c00';
    context.fillRect(0, 0, 100, 140);
    act(() => { canvas.dispatchEvent(new CustomEvent('page-painted', { bubbles: true, detail: { pdfDocument: from } })); });
  }
  const copy = () => host.querySelector('[data-page-copy] canvas');

  it('keeps a soft copy of a page let go', () => {
    show({ drawn: true });
    paint();
    show({ drawn: false });
    expect(copy()).not.toBeNull();
  });

  it('notes how long the page took to draw (PDK-300)', () => {
    resetPageClockForTests();
    show({ drawn: true });
    const canvas = host.querySelector<HTMLCanvasElement>('[data-page-copy] ~ canvas')!;
    act(() => { canvas.dispatchEvent(new CustomEvent('page-painted', { bubbles: true, detail: { pdfDocument: file, startedAt: 100, endedAt: 140 } })); });
    expect(drawnPageMs()).toBe(40);
  });

  it('is read as the page itself, never as its copy, while the page is drawn again', () => {
    show({ drawn: true });
    paint();
    show({ drawn: false });
    show({ drawn: true });
    expect(copy()).not.toBeNull();
    expect(pageCanvas(host)).toBe(host.querySelector('[data-page-copy] ~ canvas'));
    expect(pageCanvas(host)).not.toBe(copy());
  });

  it('drops the copy once the page would look different, after a delete or an undo', () => {
    show({ drawn: true });
    paint();
    show({ drawn: false });
    show({ drawn: false, look: {} as PDFDocumentProxy });
    expect(copy()).toBeNull();
  });

  it('never shows a page of the file before, once another file is open in its place', () => {
    show({ drawn: true });
    paint();
    show({ drawn: false });
    const other = {} as PDFDocumentProxy;
    show({ drawn: false, open: other, look: other });
    expect(copy()).toBeNull();
  });

  it('makes no copy of a page let go before it was drawn again after a delete', () => {
    const preview = {} as PDFDocumentProxy;
    show({ drawn: true });
    paint();
    show({ drawn: true, look: preview });
    show({ drawn: false, look: preview });
    expect(copy()).toBeNull();
  });
});
