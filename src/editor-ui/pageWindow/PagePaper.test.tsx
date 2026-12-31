import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import PagePaper from './PagePaper.tsx';

const file = {} as PDFDocumentProxy;

describe('PagePaper (PDK-165)', () => {
  const host = document.body.appendChild(document.createElement('div'));
  afterEach(() => act(() => render(null, host)));

  function show({ drawn, look = file, open = file, turn, onDrawn }: {
    drawn: boolean; look?: PDFDocumentProxy; open?: PDFDocumentProxy; turn?: number; onDrawn?: (page: { startedAt: number; endedAt: number }) => void;
  }) {
    act(() => render(
      <PagePaper index={0} shape="100 / 140" pdfDocument={open} look={look} drawn={drawn} turn={turn} onDrawn={onDrawn} copyPixels={50 * 70} onPainted={() => {}} onReleased={() => {}}>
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

  it('says when the drawing started and ended', () => {
    const times: unknown[] = [];
    show({ drawn: true, onDrawn: (page) => times.push(page) });
    const canvas = host.querySelector<HTMLCanvasElement>('[data-page-copy] ~ canvas')!;
    act(() => { canvas.dispatchEvent(new CustomEvent('page-painted', { bubbles: true, detail: { pdfDocument: file, startedAt: 100, endedAt: 140 } })); });
    expect(times).toEqual([{ startedAt: 100, endedAt: 140 }]);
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

  it('drops the copy once the page is turned', () => {
    show({ drawn: true });
    paint();
    show({ drawn: false });
    show({ drawn: false, turn: 90 });
    expect(copy()).toBeNull();
  });

  it('makes no copy of a page let go before it was drawn again after a turn', () => {
    show({ drawn: true });
    paint();
    show({ drawn: true, turn: 90 });
    show({ drawn: false, turn: 90 });
    expect(copy()).toBeNull();
  });
});
