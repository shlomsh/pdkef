// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pointAtLegacyWorker } from '../../test/support/realPdfjs.ts';
import { watchSlices } from '../../test/support/renderSlices.ts';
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
const realCaf = window.cancelAnimationFrame;
afterEach(async () => {
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: restore the real rAF
  window.requestAnimationFrame = realRaf;
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: restore the real cancelAnimationFrame
  window.cancelAnimationFrame = realCaf;
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: restore jsdom's own value
  delete document.visibilityState;
  await loadingTask?.destroy();
});

const frames = { requested: 0, cancelled: 0 };
const neverFires = () => {
  frames.requested = 0;
  frames.cancelled = 0;
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a hidden tab's rAF never fires
  window.requestAnimationFrame = () => ++frames.requested;
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: pairs with the rAF that never fires
  window.cancelAnimationFrame = () => void frames.cancelled++;
};
const firesOnTimeout = () => {
  frames.requested = 0;
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no frames to wait for, a timer stands in
  window.requestAnimationFrame = (cb) => (frames.requested++, setTimeout(() => cb(performance.now()), 0));
};
const settlesWithin = (promise, ms) => Promise.race([promise.then(() => true), new Promise((r) => setTimeout(() => r(false), ms))]);
const until = async (test) => {
  for (let i = 0; i < 200 && !test(); i++) await new Promise((r) => setTimeout(r, 5));
};

describe('renderPageToCanvas when the tab is hidden', () => {
  it('finishes although requestAnimationFrame never calls back (hidden from the start)', async () => {
    const page = await openPage();
    setVisibility('hidden');
    neverFires();
    expect(await settlesWithin(renderPageToCanvas(page, { scale: 1 }), 2500)).toBe(true);
  });

  it('finishes when the tab is hidden after a frame was already requested', async () => {
    const page = await openPage();
    setVisibility('visible');
    neverFires();
    const render = renderPageToCanvas(page, { scale: 1 });
    await until(() => frames.requested > 0);
    expect(frames.requested).toBeGreaterThan(0);
    setVisibility('hidden');
    expect(await settlesWithin(render, 2500)).toBe(true);
    expect(frames.cancelled).toBeGreaterThan(0);
  });

  it('keeps stepping on requestAnimationFrame while the tab is visible', async () => {
    const page = await openPage();
    setVisibility('visible');
    firesOnTimeout();
    expect(await settlesWithin(renderPageToCanvas(page, { scale: 1 }), 2500)).toBe(true);
    expect(frames.requested).toBeGreaterThan(0);
  });

  it('leaves no listener and no pending frame behind, on success or cancel', async () => {
    const page = await openPage();
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    firesOnTimeout();
    await renderPageToCanvas(page, { scale: 1 });
    neverFires();
    const ac = new AbortController();
    const cancelled = renderPageToCanvas(page, { scale: 1, signal: ac.signal });
    await until(() => frames.requested > 0);
    ac.abort();
    await cancelled.catch(() => {});
    const count = (s) => s.mock.calls.filter(([type]) => type === 'visibilitychange').length;
    expect(count(added)).toBeGreaterThan(0);
    expect(count(removed)).toBe(count(added));
    expect(frames.cancelled).toBeGreaterThan(0);
  });

  it('pdf.js still names the fields the hidden-tab fix reaches into (upgrade guard)', async () => {
    const page = await openPage();
    const task = page.render({ canvasContext: document.createElement('canvas').getContext('2d'), viewport: page.getViewport({ scale: 1 }) });
    expect(task._internalRenderTask).toBeTruthy();
    expect(task._internalRenderTask._useRequestAnimationFrame).toBe(true);
    await task.promise;
  });
});

describe('renderPageToCanvas offscreen', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('leaves the default on animation frames', async () => {
    const page = await openPage();
    setVisibility('visible');
    const { frames, closedPorts } = watchSlices(page);
    await renderPageToCanvas(page, { scale: 1 });
    expect(frames).toHaveBeenCalled();
    expect(closedPorts).not.toHaveBeenCalled();
  });

  it('cancels on abort and closes its ports', async () => {
    const page = await openPage();
    setVisibility('visible');
    const { closedPorts } = watchSlices(page);
    const ac = new AbortController();
    const render = renderPageToCanvas(page, { scale: 1, offscreen: true, signal: ac.signal });
    ac.abort();
    await expect(render).rejects.toMatchObject({ name: 'AbortError' });
    expect(closedPorts).toHaveBeenCalledTimes(2);
  });

  it('keeps the frame stepping where there is no MessageChannel', async () => {
    const page = await openPage();
    setVisibility('visible');
    firesOnTimeout();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser without MessageChannel
    vi.stubGlobal('MessageChannel', undefined);
    expect(await settlesWithin(renderPageToCanvas(page, { scale: 1, offscreen: true }), 2500)).toBe(true);
    expect(frames.requested).toBeGreaterThan(0);
  });
});
