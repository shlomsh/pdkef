import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import PagePaper from '#editor-ui/pageWindow/PagePaper.tsx';
import { pageCanvas } from '../lib/pageCanvas.ts';
import { drawnPageMs, notePageDrawn, resetPageClockForTests } from '../lib/pageClock.ts';

const file = {} as PDFDocumentProxy;

describe('PagePaper in Redact', () => {
  const host = document.body.appendChild(document.createElement('div'));
  afterEach(() => act(() => render(null, host)));

  function show(drawn: boolean) {
    act(() => render(
      <PagePaper index={0} shape="100 / 140" pdfDocument={file} look={file} drawn={drawn} copyPixels={50 * 70} onDrawn={notePageDrawn} onPainted={() => {}} onReleased={() => {}}>
        {drawn ? <canvas width={100} height={140} /> : null}
      </PagePaper>,
      host,
    ));
  }
  function paint(times?: { startedAt: number; endedAt: number }) {
    const canvas = host.querySelector<HTMLCanvasElement>('[data-page-copy] ~ canvas')!;
    act(() => { canvas.dispatchEvent(new CustomEvent('page-painted', { bubbles: true, detail: { pdfDocument: file, ...times } })); });
  }

  it('notes how long the page took to draw (PDK-300)', () => {
    resetPageClockForTests();
    show(true);
    paint({ startedAt: 100, endedAt: 140 });
    expect(drawnPageMs()).toBe(40);
  });

  it('is read as the page itself, never as its copy, while the page is drawn again', () => {
    show(true);
    paint();
    show(false);
    show(true);
    const copy = host.querySelector('[data-page-copy] canvas');
    expect(copy).not.toBeNull();
    expect(pageCanvas(host)).toBe(host.querySelector('[data-page-copy] ~ canvas'));
    expect(pageCanvas(host)).not.toBe(copy);
  });
});
