import type { PDFDocumentProxy, PDFWorker } from 'pdfjs-dist';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';
import { PdfOpenTimedOut } from '#lib/pdf/pdfErrors.ts';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { pdfjsProgress } from '#lib/pdf/pdfjsProgress.ts';
import { withDeadline } from '#lib/telemetry/watchdog.ts';
import { codeLoadFacts } from '#lib/telemetry/codeLoadFacts.ts';

// Every Delete preview is its own small pdf.js document, and pdf.js starts a Web Worker (with its
// own copy of pdf.js in memory) for each document that is not handed one. Seven pages with marks
// meant seven workers, so an editor's previews share one (PDK-165). `getPdfjs()` has already
// pointed `GlobalWorkerOptions.workerSrc` at the bundled same-origin worker, which the worker uses.

/**
 * One owner of the shared worker. It is freed only while no build holds it, so a build still opening on it (one a newer
 * file or edit made stale) never loses it halfway; whoever owns it says when no preview is left.
 */
export function previewWorker() {
  let current: Promise<PDFWorker> | null = null;
  let builds = 0;
  let closed = false;
  /** The one worker, made on first use; callers asking at the same moment get the same one. */
  const get = (): Promise<PDFWorker> => {
    if (closed) return Promise.reject(new Error('preview worker closed'));
    if (current) return current;
    const made = getPdfjs().then((lib) => new lib.PDFWorker());
    current = made;
    made.catch(() => {
      // expected: the caller sees this rejection; it only must not stay cached, so the next call retries
      if (current === made) current = null;
    });
    return made;
  };
  /** Destroys the worker, if one was made. The next `get()` makes a new one. Best effort. */
  const release = () => {
    const was = current;
    current = null;
    // oxlint-disable-next-line landmines/no-silent-catch -- best-effort cleanup of a preview worker
    was?.then((worker) => {
      // oxlint-disable-next-line landmines/no-silent-catch -- a worker freed before it was ready has nothing left to report
      worker.promise.catch(() => {
        // expected: pdf.js rejects a worker freed before it was ready; nothing waits on it any more
      });
      return worker.destroy();
    }).catch(() => {
      // expected: a worker that never started or is already gone has nothing left to free
    });
  };
  return {
    get,
    release,
    /** Marks a build that uses the worker; call what it returns once the build is over. */
    hold() {
      builds += 1;
      return () => { builds -= 1; };
    },
    releaseIfIdle() {
      if (builds === 0) release();
    },
    /** Frees the worker for good: a build still running when its editor closes gets no new one, so none is left behind. */
    close() {
      closed = true;
      release();
    },
    /** Opens one page's preview on the worker, within the open deadline. */
    async open(bytes: Uint8Array, facts: { changed_pages: number; page_index: number }): Promise<PDFDocumentProxy> {
      const lib = await getPdfjs();
      const loadingTask = lib.getDocument({ data: bytes, wasmUrl: PDFJS_WASM_URL, worker: await get() });
      return withDeadline(loadingTask.promise, new PdfOpenTimedOut({ purpose: 'redact_preview', limitMs: 20_000, bytes: bytes.byteLength }), 'pdf_render', 'deadline_redact_preview_open', {
        progress: pdfjsProgress(loadingTask),
        facts: () => ({ ...facts, ...codeLoadFacts('pdfjs_worker') }),
      });
    },
  };
}
