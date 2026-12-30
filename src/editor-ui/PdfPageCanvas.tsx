import { useRef, useEffect, useState } from 'preact/hooks';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import type { PageGeometry } from '#editor/geometry/coords.ts';
import { getPdfRenderContext } from '#lib/pdf/pdfRender.js';
import { bucketWidth, pageRenderScale } from '#editor/adapters/pdf/pageRenderScale.js';
import workspaceStyles from './Workspace.module.css';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import { editorName } from '#editor/workspace/editorName.ts';

/** The browser gave no drawing surface for a page: the device is out of room for canvases. */
class PageCanvasRefused extends DocumentError {
  constructor(facts: { bytes: 'unknown'; pages: number; softer: boolean; width_px: number; height_px: number; dpr: number }) {
    super('PageCanvasRefused', 'the browser gave no canvas for a page', facts);
  }
}

// Dedicated canvas rendering component for clean lifecycles and race-free layout paints
export default function PdfPageCanvas({
  pdfDocument,
  pageNum,
  pageGeometry,
  softer = false,
  onPaintFailed,
}: {
  pdfDocument: PDFDocumentProxy | null;
  pageNum: number;
  pageGeometry?: PageGeometry;
  /** Draws at the lowest scale instead of the one that fits the screen, for a device that could not draw it sharply. */
  softer?: boolean;
  /** Called with the reason when the page could not be drawn, the device refusing a canvas included. Only Redact passes it (PDK-165). */
  onPaintFailed?: (error: unknown) => void;
}) {
  const paintFailedRef = useRef(onPaintFailed);
  paintFailedRef.current = onPaintFailed;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // A refusal nobody is told about (Sign, Highlight) is still reported, once per canvas.
  const refusalReportedRef = useRef(false);
  // Set once the visible canvas has painted anything at all. A later render
  // (a fresh delete preview replacing the source document, most often) then
  // draws into an offscreen canvas and is only copied over on completion, so
  // the page never goes blank mid-rebuild. The very first paint skips this
  // and draws straight to the visible canvas, unchanged from before.
  const paintedRef = useRef(false);
  // The displayed width (bucketed) the page was last painted for. The canvas is
  // stretched by CSS to its container, so the paint must follow that width or
  // it is upscaled and soft. Bucketed so a window drag repaints a few times.
  const [widthBucket, setWidthBucket] = useState(0);
  const paintedBucketRef = useRef(0);

  useEffect(() => {
    if (!pdfDocument || !canvasRef.current) return;

    let active = true;
    let renderTask: RenderTask | null = null;
    let page: PDFPageProxy | null = null;
    // Recorded before the first await, so the measure effect below, which runs
    // in the same flush, sees the width this paint is for and asks for no other.
    const bucket = widthBucket || bucketWidth(canvasRef.current.clientWidth);
    paintedBucketRef.current = bucket;
    const renderPage = async () => {
      try {
        page = await pdfDocument.getPage(pageNum);
        // Rotation is supplied by the same PageGeometry used by the overlay
        // and export. CropBox is intrinsic to pdf.js's page.view, from which
        // that geometry was built, so the canvas and overlay share one frame.
        const rotation = pageGeometry?.rotation ?? page.rotate;
        const canvas = canvasRef.current;
        if (!canvas || !active) return;
        const unit = page.getViewport({ scale: 1, rotation });
        const viewport = page.getViewport({
          scale: pageRenderScale({
            unitWidth: unit.width,
            unitHeight: unit.height,
            cssWidth: softer ? 0 : bucket,
            dpr: window.devicePixelRatio,
          }),
          rotation,
        });

        const isRepaint = paintedRef.current;
        const renderTarget = isRepaint ? document.createElement('canvas') : canvas;
        renderTarget.width = viewport.width;
        renderTarget.height = viewport.height;

        const context = getPdfRenderContext(renderTarget);
        if (!context) {
          const refused = new PageCanvasRefused({ bytes: 'unknown', softer, width_px: renderTarget.width, height_px: renderTarget.height, dpr: window.devicePixelRatio, pages: pdfDocument.numPages });
          if (paintFailedRef.current) throw refused;
          if (active && !refusalReportedRef.current) {
            refusalReportedRef.current = true;
            reportError('pdf_render', refused, 'render_page');
          }
          return;
        }
        if (!active) return;
        const startedAt = performance.now();
        try {
          renderTask = page.render({ canvasContext: context, canvas: renderTarget, viewport });
        } catch (renderErr) {
          // pdf.js throws synchronously (a TypeError from its dead transport) when
          // the document was destroyed before this effect was torn down.
          if (pdfDocument.loadingTask?.destroyed) return;
          throw renderErr;
        }
        await renderTask.promise;
        if (!active) return;

        if (isRepaint) {
          canvas.width = renderTarget.width;
          canvas.height = renderTarget.height;
          const visibleContext = getPdfRenderContext(canvas);
          visibleContext?.drawImage(renderTarget, 0, 0);
          // Copied, so its pixels can go now; left alone, the browser held them as long as the page (PDK-165).
          renderTarget.width = 0;
          renderTarget.height = 0;
        }
        paintedRef.current = true;
        // Lets anything laid over the page wait for the drawing it depends
        // on (Redact's delete lift waits for the page without the object).
        canvas.dispatchEvent(new CustomEvent('page-painted', { bubbles: true, detail: { pdfDocument, startedAt, endedAt: performance.now() } }));
      } catch (err) {
        // Cancellation is the normal teardown path when a document/page is
        // replaced or this canvas unmounts; only report real render failures.
        if (active && !pdfDocument.loadingTask?.destroyed && (!(err instanceof Error) || err.name !== 'RenderingCancelledException')) {
          reportError('pdf_render', documentFailed(`${editorName()}DrawPage`, err, {
            bytes: 'unknown', pages: pdfDocument.numPages, page: pageNum, repaint: paintedRef.current, softer,
          }), 'render_page');
          console.error(`Error rendering page ${pageNum}:`, err);
          paintFailedRef.current?.(err);
        }
      }
    };

    void renderPage(); // reason: renderPage catches and reports its own failure (pdf_render)
    return () => {
      active = false;
      renderTask?.cancel?.();
      page?.cleanup?.();
    };
  }, [pdfDocument, pageNum, pageGeometry?.rotation, softer, widthBucket]);

  // Declared after the paint effect on purpose: on mount that effect has
  // already recorded the width it paints for, so the first measurement here
  // matches it and does not trigger a second paint.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const measure = () => {
      const bucket = bucketWidth(canvas.clientWidth);
      if (bucket && bucket !== paintedBucketRef.current) setWidthBucket(bucket);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={workspaceStyles['page-canvas']}
    />
  );
}
