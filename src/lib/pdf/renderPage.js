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
 * The one way to paint a pdf.js page into a new canvas: the wanted scale, lowered so the
 * canvas stays inside the browser's limits (DEBT-63), then the page painted over `background`.
 *
 * @param {import('pdfjs-dist').PDFPageProxy} page
 * @param {{ scale: number, rotation?: number, background?: string | null, signal?: AbortSignal }} options
 *   `rotation` is the absolute turn (default: the page's own /Rotate). `background` is the fill
 *   behind the page, white by default (paper, and JPEG has no alpha); `null` leaves it transparent.
 *   A `signal` that fires mid-render cancels the pdf.js RenderTask (so it stops painting and
 *   releases the canvas) and the call throws the abort; one that fires just after the render
 *   settles throws too, so a caller that gave up gets no result.
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function renderPageToCanvas(page, { scale, rotation, background = '#ffffff', signal }) {
  const unit = page.getViewport({ scale: 1, rotation });
  const viewport = page.getViewport({ scale: clampScaleToCanvas(unit.width, unit.height, scale), rotation });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const context = getPdfRenderContext(canvas);
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  const renderTask = page.render({ canvasContext: context, viewport });
  const onAbort = () => renderTask.cancel();
  signal?.addEventListener('abort', onAbort);
  const stopFollowingVisibility = stepOffAnimationFramesWhileHidden(renderTask);
  try {
    await renderTask.promise;
  } catch (err) {
    throwIfAborted(signal);
    throw err;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    stopFollowingVisibility();
  }
  throwIfAborted(signal);
  return canvas;
}
