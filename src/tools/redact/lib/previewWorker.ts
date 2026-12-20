import type { PDFWorker } from 'pdfjs-dist';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';

// Every Delete preview is its own small pdf.js document, and pdf.js starts a Web Worker (with its
// own copy of pdf.js in memory) for each document that is not handed one. Seven pages with marks
// meant seven workers, so a session's previews share this one (PDK-165). `getPdfjs()` has already
// pointed `GlobalWorkerOptions.workerSrc` at the bundled same-origin worker, which the worker uses.
let shared: Promise<PDFWorker> | null = null;

function create(): Promise<PDFWorker> {
  const made = getPdfjs().then((lib) => new lib.PDFWorker());
  shared = made;
  made.catch(() => {
    // expected: the caller sees this rejection; it only must not stay cached, so the next call retries
    if (shared === made) shared = null;
  });
  return made;
}

/** The one pdf.js worker for Redact's Delete previews; a destroyed one is replaced. */
export function previewWorker(): Promise<PDFWorker> {
  // Set synchronously by create(), so previews asking at the same moment get the same worker.
  const current = shared;
  if (!current) return create();
  return current.then((worker) => (worker.destroyed ? create() : worker));
}

/** Destroys the shared worker once no preview remains. Best effort. */
export function releasePreviewWorker(): void {
  const current = shared;
  shared = null;
  // oxlint-disable-next-line landmines/no-silent-catch -- best-effort cleanup of a preview worker
  current?.then((worker) => worker.destroy()).catch(() => {
    // expected: a worker that never started or is already gone has nothing left to free
  });
}
