// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pointAtLegacyWorker } from '../../test/support/realPdfjs.ts';
import { renderPageToCanvas } from './renderPage.js';

beforeAll(() => {
  pointAtLegacyWorker(pdfjs);
});

// jsdom has no canvas, so a context that accepts every call stands in; pdf.js still runs to the end.
let originalGetContext;
beforeEach(() => {
  originalGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function getContext() {
    const base = { canvas: this, fillStyle: '' };
    return new Proxy(base, {
      get: (t, p) => (p in t ? t[p] : p === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : vi.fn()),
      set: (t, p, v) => ((t[p] = v), true),
    });
  };
});

let loadingTask;
async function openPage() {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]).drawText('hi');
  const bytes = await doc.save();
  loadingTask = pdfjs.getDocument({ data: bytes, useWorkerFetch: false, isEvalSupported: false });
  return (await loadingTask.promise).getPage(1);
}

function setVisibility(state) {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot hide a page
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
}

const realRaf = window.requestAnimationFrame;
afterEach(async () => {
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: restore the real rAF
  window.requestAnimationFrame = realRaf;
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: restore jsdom's own value
  delete document.visibilityState;
  await loadingTask?.destroy();
});

const neverFires = () => {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a hidden tab's rAF never fires
  window.requestAnimationFrame = () => 1;
};
const settlesWithin = (promise, ms) => Promise.race([promise.then(() => true), new Promise((r) => setTimeout(() => r(false), ms))]);

describe('renderPageToCanvas in a hidden tab', () => {
  it('finishes although requestAnimationFrame never calls back', async () => {
    const page = await openPage();
    setVisibility('hidden');
    neverFires();
    expect(await settlesWithin(renderPageToCanvas(page, { scale: 1 }), 2500)).toBe(true);
  });

  it('keeps stepping on requestAnimationFrame while the tab is visible', async () => {
    const page = await openPage();
    setVisibility('visible');
    neverFires();
    expect(await settlesWithin(renderPageToCanvas(page, { scale: 1 }), 700)).toBe(false);
  });

  it('leaves no visibilitychange listener behind, on success or cancel', async () => {
    const page = await openPage();
    const spy = vi.spyOn(document, 'removeEventListener');
    const added = vi.spyOn(document, 'addEventListener');
    await renderPageToCanvas(page, { scale: 1 });
    const ac = new AbortController();
    const cancelled = renderPageToCanvas(page, { scale: 1, signal: ac.signal });
    ac.abort();
    await cancelled.catch(() => {});
    const count = (s) => s.mock.calls.filter(([type]) => type === 'visibilitychange').length;
    expect(count(added)).toBeGreaterThan(0);
    expect(count(spy)).toBe(count(added));
  });

  it('pdf.js still names the fields the hidden-tab fix reaches into (upgrade guard)', async () => {
    const page = await openPage();
    const task = page.render({ canvasContext: document.createElement('canvas').getContext('2d'), viewport: page.getViewport({ scale: 1 }) });
    expect(task._internalRenderTask).toBeTruthy();
    expect(task._internalRenderTask._useRequestAnimationFrame).toBe(true);
    await task.promise;
  });
});
