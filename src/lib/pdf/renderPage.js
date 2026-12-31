import { getPdfRenderContext } from './pdfRender.js';
import { clampScaleToCanvas } from '../images/canvasLimits.js';
import { throwIfAborted } from '../output/abort.js';

/**
 * pdf.js steps every display-intent render on `requestAnimationFrame`, and a browser never runs that in
 * a hidden tab, so an export would wait for the person to come back (and one already mid-way when
 * they switch tab hangs on a frame it queued before). Print intent has no such stepping but draws a
 * different set of annotations, so instead this uses the public `RenderTask.onContinue` hook: pdf.js
 * hands us its "take the next step" function and we decide when to call it. While the tab is hidden we
 * call it at once; while visible we call it from our own frame (keeping the page responsive), and if
 * the tab hides with a frame pending we cancel that frame and call it right away, exactly once.
 * The one private thing touched is `_internalRenderTask._useRequestAnimationFrame`, switched off once so
 * the function we are handed steps on promises instead of queuing a second frame of its own;
 * `renderPage.test.js` guards that field name, so a pdf.js upgrade that renames it fails there. Where
 * there is no window or document, or the field is missing, pdf.js is left alone and the render runs as before.
 *
 * @returns {() => void} stops following the tab and drops any pending frame (call when the render settles)
 */
function stepOffAnimationFramesWhileHidden(renderTask) {
  const internal = renderTask?._internalRenderTask;
  if (typeof window === 'undefined' || typeof document === 'undefined' || !internal || !('_useRequestAnimationFrame' in internal)) {
    return () => {};
  }
  internal._useRequestAnimationFrame = false;
  /** @type {{ id: number, cont: () => void } | null} */
  let pending = null;
  const release = () => {
    const held = pending;
    pending = null;
    if (!held) return;
    window.cancelAnimationFrame(held.id);
    held.cont();
  };
  renderTask.onContinue = (cont) => {
    if (document.visibilityState === 'hidden') {
      cont();
      return;
    }
    const held = { id: 0, cont };
    pending = held;
    held.id = window.requestAnimationFrame(() => {
      if (pending !== held) return;
      pending = null;
      cont();
    });
  };
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') release();
  };
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    if (pending) window.cancelAnimationFrame(pending.id);
    pending = null;
  };
}

/**
 * For a render nobody watches (an export page, the check of a saved copy): pdf.js waits for an animation
 * frame between slices, which only slows it down. Here each next step is a MessageChannel task instead:
 * the event loop still turns between slices (so a progress bar paints), and a hidden tab needs nothing
 * special, since tasks, unlike frames, keep running there. Same hook and private field as above; where
 * the field or MessageChannel is missing, pdf.js is left alone.
 *
 * @param {any} renderTask a pdf.js RenderTask; call right after `page.render`, before any await
 * @param {() => Promise<void>} [pause] waited for before each next slice
 * @returns {(() => void) | null} closes the channel (call when the render settles); null if not installed
 */
export function stepOnMacrotasks(renderTask, pause) {
  const internal = renderTask?._internalRenderTask;
  if (typeof MessageChannel === 'undefined' || !internal || !('_useRequestAnimationFrame' in internal)) return null;
  internal._useRequestAnimationFrame = false;
  const { port1, port2 } = new MessageChannel();
  /** @type {(() => void)[]} */
  const waiting = [];
  port1.onmessage = () => waiting.shift()?.();
  /** @param {() => void} cont */
  const next = (cont) => {
    waiting.push(cont);
    port2.postMessage(null);
  };
  renderTask.onContinue = pause ? (cont) => void pause().then(() => next(cont)) : next; // reason: a pause never rejects
  return () => {
    waiting.length = 0;
    port1.onmessage = null;
    port1.close();
    port2.close();
  };
}

/**
 * The one way to paint a pdf.js page into a new canvas: the wanted scale, lowered so the
 * canvas stays inside the browser's limits (DEBT-63), then the page painted over `background`.
 *
 * @param {import('pdfjs-dist').PDFPageProxy} page
 * @param {{ scale: number, rotation?: number, background?: string | null, signal?: AbortSignal, offscreen?: boolean, pause?: () => Promise<void> }} options
 *   `rotation` is the absolute turn (default: the page's own /Rotate). `background` is the fill
 *   behind the page, white by default (paper, and JPEG has no alpha); `null` leaves it transparent.
 *   A `signal` that fires mid-render cancels the pdf.js RenderTask (so it stops painting and
 *   releases the canvas) and the call throws the abort; one that fires just after the render
 *   settles throws too, so a caller that gave up gets no result.
 *   `offscreen` (a picture nobody sees being drawn, read back once it is) steps on tasks rather than animation
 *   frames, and keeps the canvas in memory: a slow graphics card took up to a second a page to hand one over (PDK-249).
 *   `pause`, with `offscreen`, is waited for between slices, for a picture drawn before anybody waits for it.
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function renderPageToCanvas(page, { scale, rotation, background = '#ffffff', signal, offscreen = false, pause }) {
  throwIfAborted(signal);
  const unit = page.getViewport({ scale: 1, rotation });
  const viewport = page.getViewport({ scale: clampScaleToCanvas(unit.width, unit.height, scale), rotation });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const context = getPdfRenderContext(canvas, { willReadFrequently: offscreen });
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  const renderTask = page.render({ canvasContext: context, viewport });
  const onAbort = () => renderTask.cancel();
  signal?.addEventListener('abort', onAbort);
  const stopStepping = (offscreen && stepOnMacrotasks(renderTask, pause)) || stepOffAnimationFramesWhileHidden(renderTask);
  try {
    await renderTask.promise;
  } catch (err) {
    // Given up: its memory goes now, not at the next garbage collection.
    canvas.width = 0;
    canvas.height = 0;
    throwIfAborted(signal);
    throw err;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    stopStepping();
  }
  throwIfAborted(signal);
  return canvas;
}
