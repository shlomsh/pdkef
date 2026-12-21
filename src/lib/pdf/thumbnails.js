// Renders PDF pages to data-URL thumbnails using PDF.js.
// Loaded lazily (dynamic import) so it never blocks the initial page paint.
// The worker is a same-origin asset Vite bundles and content-hashes (see
// loadPdfjs.js), never fetched from a CDN - required for both offline support and
// the no-third-party-network privacy guarantee.
import { PdfOpenTimedOut } from './pdfErrors.ts';
import { renderPageToCanvas } from './renderPage.js';
import { throwIfAborted } from '../output/abort.js';
import { withDeadline } from '../telemetry/watchdog.ts';
import { codeLoadFacts } from '../telemetry/codeLoadFacts.ts';
import { pdfjsProgress } from './pdfjsProgress.ts';
import { CodeError } from '../telemetry/diagnosedError.ts';

import { PDFJS_WASM_URL } from './pdfjsWasm.js';
import { getPdfjs } from './loadPdfjs.js';
import { pdfjsWithinLimit } from './pdfjsImportDeadline.ts';
import { deriveFileKind } from '../handoff/fileKind.js';

/** A thumbnail render() was called after its source's destroy(). */
class ThumbnailRenderAfterDestroy extends CodeError {
  constructor({ pageIndex, source }) {
    super('ThumbnailRenderAfterDestroy', 'thumbnail render() called after destroy()', { page_index: pageIndex, source });
  }
}

/* Thumbnail throughput (P1, UX review): one pdf.js worker for every document
 * this module ever opens, not one per document. Profiled against the Merge
 * grid's own repro (five 1-page PDFs + one 12-page report, 17 pages,
 * astro dev on Chromium): each file's FIRST page cost 200-400ms - almost
 * entirely `getDocument()` spinning up a brand-new dedicated Web Worker
 * (fetch + parse + boot pdf.worker.min.mjs, then a handshake) - while every
 * later page of a document already open cost ~15-20ms. No long task ever
 * showed up on the main thread during that gap (PerformanceObserver
 * 'longtask'), which is what rules out contention with the debounced
 * pre-merge or draft-persist: the wait is real async worker-boot latency,
 * not the main thread being busy elsewhere.
 *
 * `getDocument({ worker })` only has `PDFDocumentLoadingTask.destroy()` tear
 * down a worker it created for itself: pdf.js's own `getDocument` sets
 * `task._worker = worker` solely in the branch where IT called
 * `PDFWorker.create(...)`, never when the caller supplies `worker` (see
 * `pdfjs-dist/build/pdf.mjs`'s `getDocument`). So the one shared worker
 * below survives every per-file `destroy()` in `openThumbnailSource` and
 * `renderThumbnailWithMeta` unchanged - each still tears down its own
 * document's transport exactly as before, just never the worker underneath
 * it - and many files can render through it at once (pdf.js multiplexes by
 * `docId` over the one Worker; this is the same mechanism a multi-tab pdf.js
 * viewer relies on, not something specific to this module).
 */
let sharedWorker;

function getSharedWorker(lib) {
  if (typeof lib.PDFWorker !== 'function') return undefined; // e.g. the unit-test mock, or a build without it
  if (!sharedWorker || sharedWorker.destroyed) sharedWorker = new lib.PDFWorker();
  return sharedWorker;
}

function openDocument(lib, bytes) {
  const worker = getSharedWorker(lib);
  return lib.getDocument(
    worker
      ? { data: bytes, worker, wasmUrl: PDFJS_WASM_URL }
      : { data: bytes, wasmUrl: PDFJS_WASM_URL },
  );
}

/**
 * Opens a person's PDF with pdf.js, retrying once on a repaired copy when pdf.js rejects the document
 * itself (a catalog that lost /Pages, which Merge repairs with pdf-lib before merging). pdf-lib is
 * imported only on that path. Any other failure (a time limit, an abort, a password prompt), a file the
 * repair cannot fix or a repair that throws rethrows pdf.js's own error.
 */
async function openPdfWithRepair(lib, file, purpose, deadlineEvent) {
  const attempt = async (bytes) => {
    const loadingTask = openDocument(lib, bytes);
    try {
      const pdf = await withDeadline(loadingTask.promise, new PdfOpenTimedOut({ purpose, limitMs: 60_000, bytes: bytes.byteLength }), 'pdf_render', deadlineEvent, {
        progress: pdfjsProgress(loadingTask),
        facts: () => codeLoadFacts('pdfjs_worker'),
      });
      return { loadingTask, pdf };
    } catch (error) {
      // Not awaited: a hung pdf.js worker would otherwise hold back the rethrow, and the timeout report with it.
      // expected: the open already failed, so a failing teardown adds nothing to report
      // oxlint-disable-next-line landmines/no-silent-catch -- best-effort teardown after a failed open; the open's own error is the one thrown
      void loadingTask.destroy().catch(() => {});
      throw error;
    }
  };
  try {
    return await attempt(await file.arrayBuffer());
  } catch (error) {
    // Only the structural rejections a lost page list produces; anything else is not worth a second read.
    if (!['InvalidPDFException', 'FormatError'].includes(error?.name)) throw error;
    let repaired;
    try {
      const { loadPdfWithPages } = await import('./loadPdfPages.ts');
      // The tool's own open already reported this repair; this second read must not count it again.
      repaired = await loadPdfWithPages(await file.arrayBuffer(), { report: false });
    } catch { // expected: nothing to repair, so the person gets pdf.js's own error below
      throw error;
    }
    if (!repaired.repaired) throw error;
    return attempt(repaired.bytes);
  }
}

const TARGET_WIDTH = 150;

/**
 * Renders one already-fetched pdf.js page to a data URL. Every per-page
 * render below (the single-shot `renderThumbnailWithMeta` and the
 * multi-page `openThumbnailSource`) goes through this one function, so the
 * white-prefill rule and the abort contract are each written once.
 *
 * MERGE-01: a PDF page is paper - it assumes white behind it. Canvas starts
 * transparent, and JPEG has no alpha, so without the prefill a transparent
 * page flattens to black. This used to be `renderThumbnail`-only; the Edit
 * Pages grid (`renderPdfThumbnails`) went through pdf.js with no prefill.
 *
 * What MERGE-01 actually was: the "blank page 1" report came from feeding
 * the reproduction PDF to the deployed page as a hand-typed base64 string
 * inside a browser script, which silently corrupted two bytes of page 1's
 * content stream. pdf.js's evaluator swallows a per-content-stream decode
 * error by default (`ignoreErrors`), so `page.render()` resolved against an
 * empty operator list and painted nothing, twice, for the same corrupted
 * bytes. The true file renders every page in Chromium, WebKit and Node
 * (src/tools/merge/e2e/thumbnail-render.spec.js sets the real bytes through the file
 * input and counts non-white pixels on the deployed build and on this one).
 * Nothing here can turn a silently dropped page into an error; what this
 * function guarantees is that such a page is at worst blank-and-white,
 * never black-and-transparent.
 *
 * @param {import('pdfjs-dist').PDFPageProxy} page
 * @param {{ width?: number, type?: string, quality?: number, signal?: AbortSignal }} [opts]
 * @returns {Promise<{ dataUrl: string, width: number, height: number }>}
 */
async function renderPageToDataUrl(page, opts = {}) {
  const { width = TARGET_WIDTH, type = 'image/png', quality, signal } = opts;

  throwIfAborted(signal);

  const nativeViewport = page.getViewport({ scale: 1 });
  // White prefill, the canvas cap and the mid-render cancel are renderPageToCanvas's (an abort throws from there).
  const canvas = await renderPageToCanvas(page, { scale: width / nativeViewport.width, signal });

  return { dataUrl: canvas.toDataURL(type, quality), width: canvas.width, height: canvas.height };
}

/**
 * Photos (JPEG/PNG) in Merge are one page each, so the thumbnail paths below
 * branch to this instead of pdf.js. The bitmap is decoded with
 * `imageOrientation: 'from-image'` on purpose: the merged PDF honours a JPEG's
 * EXIF orientation too (imagePage.js sets the page's /Rotate), so preview and
 * output agree and a phone photo shows upright. White prefill for the same
 * reason as a PDF page: a transparent PNG sits on paper.
 *
 * The decode is sized to the thumbnail (`resizeWidth`) where the engine
 * supports it, and the bitmap lives only for one draw, so many photos in a
 * list never hold their full-size pixels.
 */
const isPhoto = (file) => deriveFileKind(file) === 'image';

async function decodePhoto(file, width) {
  try {
    return await createImageBitmap(file, {
      imageOrientation: 'from-image',
      resizeWidth: width,
      resizeQuality: 'high',
    });
  } catch { // expected: engines without resize options reject them, decode at full size instead
    return createImageBitmap(file, { imageOrientation: 'from-image' });
  }
}

function renderBitmapToDataUrl(bitmap, opts = {}) {
  const { width = TARGET_WIDTH, type = 'image/png', quality, signal } = opts;
  throwIfAborted(signal);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.max(1, Math.floor((bitmap.height * width) / bitmap.width));
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return { dataUrl: canvas.toDataURL(type, quality), width: canvas.width, height: canvas.height };
}

// Decodes, draws and closes the bitmap in one go, so nothing is held between calls.
async function renderPhoto(file, opts = {}) {
  throwIfAborted(opts.signal);
  const bitmap = await decodePhoto(file, opts.width ?? TARGET_WIDTH);
  try {
    return renderBitmapToDataUrl(bitmap, opts);
  } finally {
    bitmap.close();
  }
}

function openPhotoSource(file) {
  let destroyed = false;
  return {
    pageCount: 1,
    async aspects() {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      try {
        return [bitmap.width / bitmap.height];
      } finally {
        bitmap.close();
      }
    },
    async render(pageIndex, opts = {}) {
      if (destroyed) throw new ThumbnailRenderAfterDestroy({ pageIndex, source: 'photo' });
      if (pageIndex !== 0) throw new RangeError(`A photo has one page, asked for index ${pageIndex}`);
      return (await renderPhoto(file, opts)).dataUrl;
    },
    async destroy() {
      destroyed = true;
    },
  };
}

/**
 * Render page 1 to a data URL, plus the metadata callers occasionally need
 * alongside it (how many pages the file has, and the pixel size the canvas
 * actually came out at, which is a rounded-down function of `width` and the
 * page's own aspect ratio - see `thumbnails.test.js` for the exact figure at
 * the default width). `renderThumbnail` below is a thin wrapper over this
 * that keeps its old `Promise<string>` contract, so the two never drift.
 *
 * Always takes a `File` rather than bytes you already hold, and that is
 * deliberate: pdf.js may detach the ArrayBuffer it is handed, so passing a
 * buffer that something else still needs (a draft's `fileBytes`, say) would
 * empty it out from under that owner. `file.arrayBuffer()` mints a fresh copy
 * each call, which is the only reason this is safe to call alongside draft
 * persistence.
 *
 * @param {File | Blob} file
 * @param {{ width?: number, type?: string, quality?: number, signal?: AbortSignal }} [opts]
 *   `width` in device px; `type`/`quality` go straight to `toDataURL`. The
 *   defaults are the merge tool's list thumbnails. Draft previews override all
 *   three, because they are bound for localStorage where size is the whole
 *   constraint - see draftStore's DRAFT_META_PREFIX.
 * @returns {Promise<{ dataUrl: string, pageCount: number, width: number, height: number }>}
 */
export async function renderThumbnailWithMeta(file, opts = {}) {
  if (isPhoto(file)) {
    return { ...(await renderPhoto(file, opts)), pageCount: 1 };
  }
  const lib = await pdfjsWithinLimit(getPdfjs(), { purpose: 'thumbnails', bytes: file.size });
  const { loadingTask, pdf } = await openPdfWithRepair(lib, file, 'thumbnails', 'deadline_thumbnails_open');
  try {
    const page = await pdf.getPage(1);
    const { dataUrl, width, height } = await renderPageToDataUrl(page, opts);
    return { dataUrl, pageCount: pdf.numPages, width, height };
  } finally {
    // pdf.js v6 exposes teardown on the loading task, not the document proxy.
    await loadingTask.destroy();
  }
}

/**
 * @param {File | Blob} file
 * @param {{ width?: number, type?: string, quality?: number, signal?: AbortSignal }} [opts]
 * @returns {Promise<string>} data URL
 */
export async function renderThumbnail(file, opts = {}) {
  const { dataUrl } = await renderThumbnailWithMeta(file, opts);
  return dataUrl;
}

/**
 * The small page-1 preview the home page's resume card shows in place of a
 * generic file icon, so a draft named `pdf1.pdf` is still recognisable.
 *
 * Sized and encoded for localStorage, not for looks: ~96 device px (2x a 48px
 * CSS box) as JPEG lands around 2-3KB of base64, where the 150px PNG the merge
 * list uses would be 15-25KB. That matters because this string is read
 * synchronously before first paint - see draftStore.readDraftMeta.
 */
export const DRAFT_PREVIEW_WIDTH = 96;

export function renderDraftPreview(file) {
  return renderThumbnail(file, {
    width: DRAFT_PREVIEW_WIDTH,
    type: 'image/jpeg',
    quality: 0.7,
  });
}

/**
 * The Compress tool's before/after slider (SEO-25) renders page 1 of the
 * original file next to page 1 of the compressed result, wide enough to
 * actually show the JPEG artifacting a compression level introduces - the
 * 150px list thumbnail above is too small to judge quality by. 900px is
 * roughly the same render cost as one page of `compressPdf`'s own 1.5x
 * (Balanced) tier against a standard 612pt-wide page (scale ~= 1.47),
 * so opening the comparison costs about one extra page-render on top of
 * what compression itself already did - see PdfCompressTool.tsx for why
 * that stays affordable on a phone.
 *
 * Deliberately takes a `File | Blob`, unlike `renderThumbnail`'s File-only
 * doc comment above: the compressed side is a `Blob` fresh out of
 * `PDFDocument.save()`, never a `File`, and `arrayBuffer()` is all either
 * type needs to give pdf.js.
 *
 * @param {File | Blob} fileOrBlob
 * @returns {Promise<string>} data URL
 */
export const COMPARE_PREVIEW_WIDTH = 900;

export function renderComparePreview(fileOrBlob, width = COMPARE_PREVIEW_WIDTH) {
  return renderThumbnail(fileOrBlob, { width, type: 'image/png' });
}

/**
 * One lazy pdf.js document handle per file, for callers that need more than
 * one page out of the same file without re-parsing it per page (the Edit
 * Pages grid, and any future island lane that wants on-demand rather than
 * eager thumbnails - MERGE-07/08). The document is already open and
 * `pageCount` already known by the time this resolves; `render()` is the
 * only per-page cost paid lazily.
 *
 * @param {File | Blob} file
 * @returns {Promise<{
 *   pageCount: number,
 *   render(pageIndex: number, opts?: { width?: number, type?: string, quality?: number, signal?: AbortSignal }): Promise<string>,
 *   destroy(): Promise<void>,
 * }>}
 */
export async function openThumbnailSource(file) {
  if (isPhoto(file)) return openPhotoSource(file);
  const lib = await pdfjsWithinLimit(getPdfjs(), { purpose: 'thumbnail_source', bytes: file.size });
  const { loadingTask, pdf } = await openPdfWithRepair(lib, file, 'thumbnail_source', 'deadline_thumbnails_source');
  let destroyed = false;

  return {
    pageCount: pdf.numPages,
    /* Each page's width / height as its thumbnail will show it (the viewport
       carries /Rotate), read without rendering, so a grid can lay out its
       final cells before the first thumbnail lands. */
    async aspects() {
      const result = [];
      for (let number = 1; number <= pdf.numPages && !destroyed; number += 1) {
        const { width, height } = (await pdf.getPage(number)).getViewport({ scale: 1 });
        result.push(width / height);
      }
      return result;
    },
    async render(pageIndex, opts = {}) {
      // A destroyed source's loading task is gone; rendering against it would
      // hand pdf.js a torn-down document instead of failing loudly here.
      if (destroyed) {
        throw new ThumbnailRenderAfterDestroy({ pageIndex, source: 'pdf' });
      }
      const page = await pdf.getPage(pageIndex + 1);
      const { dataUrl } = await renderPageToDataUrl(page, opts);
      return dataUrl;
    },
    async destroy() {
      destroyed = true;
      await loadingTask.destroy();
    },
  };
}

/**
 * Renders a file's pages (all of them by default) to data URLs, one at a
 * time, calling `onPageRender(pageNumber, dataUrl)` in order as each
 * resolves - the Edit Pages page grid's contract, unchanged since before
 * this was reimplemented over `openThumbnailSource`. Every page now gets the
 * same white prefill `renderThumbnail` always has (MERGE-01: this function
 * used to have none, so a page pdf.js silently dropped would come back
 * transparent rather than visibly white - see `renderPageToDataUrl`).
 *
 * @param {File | Blob} file
 * @param {(pageNumber: number, dataUrl: string) => void} onPageRender
 * @param {{
 *   width?: number,
 *   type?: string,
 *   quality?: number,
 *   signal?: AbortSignal,
 *   pageIndices?: number[],
 * }} [opts] `pageIndices` is 0-based and defaults to every page in order.
 * @returns {Promise<number>} the file's total page count
 */
export async function renderPdfThumbnails(file, onPageRender, opts = {}) {
  const { width, type, quality, signal, pageIndices } = opts;
  const source = await openThumbnailSource(file);
  try {
    throwIfAborted(signal);

    const indices = pageIndices ?? Array.from({ length: source.pageCount }, (_, i) => i);
    for (const pageIndex of indices) {
      throwIfAborted(signal);
      const dataUrl = await source.render(pageIndex, { width, type, quality, signal });
      onPageRender(pageIndex + 1, dataUrl);

      // Yield to the event loop between pages so a 200-page file renders
      // without freezing the tab for the whole sequence.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    return source.pageCount;
  } finally {
    await source.destroy();
  }
}
