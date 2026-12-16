import { getPdfRenderContext } from './pdfRender.js';
import { clampScaleToCanvas } from '../images/canvasLimits.js';
import { throwIfAborted } from '../output/abort.js';

/**
 * pdf.js steps every display-intent render on `requestAnimationFrame`, and a browser pauses that in
 * a hidden tab, so an export would wait for the person to come back. Print intent has no such
 * stepping but draws a different set of annotations, so instead this reaches into the render task
 * (no public option exists) and, while the tab is hidden, turns the stepping off so pdf.js steps
 * on promises. It never turns it on, and a visible tab keeps rAF (that keeps the page responsive).
 * `renderPage.test.js` guards the two field names, so a pdf.js upgrade that renames them fails
 * there; here a missing field just means the render runs as before.
 *
 * @returns {() => void} stops following the tab (call when the render settles)
 */
function stepOffAnimationFramesWhileHidden(renderTask) {
  const internal = renderTask?._internalRenderTask;
  if (typeof document === 'undefined' || !internal || !('_useRequestAnimationFrame' in internal)) return () => {};
  const apply = () => {
    if (document.visibilityState === 'hidden') internal._useRequestAnimationFrame = false;
  };
  apply();
  document.addEventListener('visibilitychange', apply);
  return () => document.removeEventListener('visibilitychange', apply);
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
