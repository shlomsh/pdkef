import type { PDFDocumentLoadingTask } from 'pdfjs-dist';
import { disposePdfHandle } from './disposePdfHandle.ts';
import type { Facts } from '#lib/telemetry/diagnosedError.ts';

/**
 * What tells our code from the file from the device when an open hangs (PDK-144). A known-good PDF is tried in the
 * same reader: if that hangs or fails too, the reader or the way it reached the device is at fault; if it opens, the
 * person's file is, and how long it took says how the device is doing. Evidence only: nothing here throws.
 */

/** One empty page, with a correct index. Kept inline so the probe never needs the network. */
const TINY_PDF = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 9 9]>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000052 00000 n \n0000000101 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n160\n%%EOF';

type Open = (source: { data: Uint8Array }) => PDFDocumentLoadingTask;

/**
 * Tries the tiny PDF now. `facts` is what is known so far: `no_answer` until it opens or fails.
 * @testSeam
 */
export function probeReader(open: Open): { facts: () => Facts; stop: () => void } {
  const start = performance.now();
  let facts: Facts = { probe: 'no_answer' };
  let task: PDFDocumentLoadingTask | null = null;
  const settle = (probe: 'opened' | 'failed') => {
    facts = { probe, probe_ms: Math.round(performance.now() - start) };
    disposePdfHandle(task);
  };
  try {
    task = open({ data: Uint8Array.from(TINY_PDF, (c) => c.charCodeAt(0)) });
    // expected: the failure is the fact, reported with the stall
    task.promise.then(() => settle('opened'), () => settle('failed'));
  } catch {
    // expected: the failure is the fact, reported with the stall
    settle('failed');
  }
  return { facts: () => facts, stop: () => disposePdfHandle(task) };
}

/**
 * Whether the worker pdf.js started for this open ever replied, and whether it is a real one: when a worker fails to
 * start, pdf.js quietly does the work on the page's own thread instead. Reads a pdf.js internal, so it may be `unknown`.
 * @testSeam
 */
export function workerAnswer(task: PDFDocumentLoadingTask): () => string {
  const worker = (task as unknown as { _worker?: { promise?: Promise<unknown>; port?: unknown } })._worker;
  if (!worker?.promise) return () => 'unknown';
  let answer = 'silent';
  const replied = () => { answer = typeof Worker !== 'undefined' && worker.port instanceof Worker ? 'own' : 'main_thread'; };
  // expected: the failure is the fact, reported with the stall
  worker.promise.then(replied, () => { answer = 'failed'; });
  return () => answer;
}

/** How long the person's file may take before the tiny one is tried: half the open's limit, so the answer is in time. */
const PROBE_AFTER_MS = 10_000;

/**
 * Watches the reader through one open. Call `started` once pdf.js has the file, `stop` when the open ends. `facts` is
 * for the stall report: `worker` (`none` before pdf.js arrived) and `probe` (`not_run` when there was no time for it).
 */
export function watchReader() {
  let worker = () => 'none';
  let probe: ReturnType<typeof probeReader> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    started(open: Open, task: PDFDocumentLoadingTask) {
      worker = workerAnswer(task);
      timer = setTimeout(() => { probe = probeReader(open); }, PROBE_AFTER_MS);
    },
    facts: (): Facts => ({ worker: worker(), ...(probe?.facts() ?? { probe: 'not_run' }) }),
    stop() {
      clearTimeout(timer);
      probe?.stop();
    },
  };
}
