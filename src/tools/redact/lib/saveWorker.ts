import type { PDFWorker } from 'pdfjs-dist';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';

// A save opens two documents with pdf.js, one to draw the covered pages and one to check the copy, and pdf.js starts a
// Web Worker for each document that is not handed one. The worker started at the first mark serves both, and the next
// save too (PDK-249). Only one is ever kept, and it has one user at a time: a save beside a running or a stuck one
// gets its own, and a worker whose work failed is thrown away.

type Pdfjs = Pick<Awaited<ReturnType<typeof getPdfjs>>, 'PDFWorker'>;

let kept: PDFWorker | null = null;
let keeping = false;

const start = (lib: Pdfjs): PDFWorker => {
  const worker = new lib.PDFWorker();
  // oxlint-disable-next-line landmines/no-silent-catch -- a worker freed before it was ready has nothing to report
  worker.promise.catch(() => {
    // expected: pdf.js rejects a worker freed before it was ready; a document opened on it says its own failure
  });
  return worker;
};

/** Starts a worker for the saves to come, and keeps one between them until the function it returns is called. */
export function keepSaveWorker(): () => void {
  keeping = true;
  void (async () => { // reason: caught inside, and a save with no worker kept starts its own
    try {
      const lib = await getPdfjs();
      if (keeping) kept ??= start(lib);
    } catch {
      // expected: pdf.js did not load; the save loads it again and reports that
    }
  })();
  return () => {
    keeping = false;
    kept?.destroy();
    kept = null;
  };
}

/**
 * Runs `use` with a worker nothing else is using. What `use` passes to `closing` is still being closed when it returns:
 * the result does not wait for that, only the worker's next use does.
 */
export async function withSaveWorker<T>(lib: Pdfjs, use: (worker: PDFWorker, closing: (closed: Promise<unknown>) => void) => Promise<T>): Promise<T> {
  const worker = kept && !kept.destroyed ? kept : start(lib);
  kept = null;
  let closed: Promise<boolean> | null = null;
  const handBack = (sound: boolean) => {
    if (sound && keeping && !kept) kept = worker;
    else worker.destroy();
  };
  try {
    const result = await use(worker, (closing) => {
      // expected: a document that would not close costs its worker, never the result
      closed = closing.then(() => true, () => false);
    });
    if (closed) void (closed as Promise<boolean>).then(handBack); // reason: it cannot fail, a failed close is already false
    else handBack(true);
    return result;
  } catch (error) {
    // A document still closing hears back from the worker first, or its fonts stay on the page.
    if (closed) void (closed as Promise<boolean>).then(() => handBack(false)); // reason: as above, it cannot fail
    else handBack(false);
    throw error;
  }
}
