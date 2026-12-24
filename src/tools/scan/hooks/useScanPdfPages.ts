import { useCallback, useEffect } from 'preact/hooks';
import { carryOnReload } from '#lib/handoff/carryOnReload.ts';
import { isAbortError } from '#lib/output/abort.js';
import { handOffChunkFailure } from '#lib/app/chunkFailureHandoff.ts';
import { isOfflineEngineFailure } from '#lib/pdf/offlineEngineFailure.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { SCAN_DRAFT_TOOL } from '../lib/scanDraft.ts';
import type { SkippedFile } from '../components/ScanSkippedNotice.tsx';
import { newPage } from '../lib/scanPages.ts';
import type { ScanPage } from '../state/scanWork.ts';
import type { ScanDispatch, SetPages } from './scanHost.ts';
import type { ScanWork } from '../state/scanWork.ts';

/** pdf.js asked for a password. A PDF that only restricts changes opens without one, and Scan only draws its pages. */
const needsPassword = (err: unknown) => Reflect.get(Object(err), 'name') === 'PasswordException';

interface PdfPagesInput {
  work: ScanWork;
  unmountedRef: { current: boolean };
  setPages: SetPages;
  dispatch: ScanDispatch;
  /** A PDF that could not be read (locked, damaged): its name goes where a skipped file's does. */
  skipped: (files: SkippedFile[]) => void;
  /** The new page through the queue, for its preview and size; the corners it arrives with are kept. */
  inspect: (page: ScanPage) => void;
  /** Read at the catch (MEM-44); a test supplies it. */
  isOnline?: () => boolean;
  /** Where a stale-build chunk failure is announced (PDK-134); a test supplies it, window otherwise. */
  chunkFailureTarget?: EventTarget;
}

/** PDFs coming in: each sheet becomes one page per book page, appearing as the sheet finishes. pdf.js and
 * the sheet reader load only here, when a PDF arrives, so a photo scan ships neither. */
export function useScanPdfPages({ work, unmountedRef, setPages, dispatch, skipped, inspect, isOnline = () => navigator.onLine, chunkFailureTarget }: PdfPagesInput) {
  useEffect(() => () => work.cancelPdfImport(), []);

  return useCallback(async (pdfs: File[]) => {
    // PDK-158: until its sheets are pages (which the draft then covers) the PDF lives only here, so a chunk-failure reload carries it.
    const release = carryOnReload(SCAN_DRAFT_TOOL, pdfs);
    try {
      await importPdfs(pdfs);
    } finally {
      release();
    }
  }, []);

  async function importPdfs(pdfs: File[]) {
    const { signal } = work.pdfImport;
    // MEM-44: an engine chunk that could not be fetched offline is not a damaged file, and not reported.
    /** Returns true when the import is over (aborted, unmounted, or the page is reloading onto the current build), so the caller stops. */
    const failed = (err: unknown, name: string): boolean => {
      if (isAbortError(err) || signal.aborted || unmountedRef.current) return true;
      // PDK-134: a stale-build chunk failure reloads the page: no notice, no report.
      if (handOffChunkFailure(err, { online: isOnline(), target: chunkFailureTarget })) return true;
      const offline = isOfflineEngineFailure(err, isOnline());
      if (!offline) reportError('pdf_tool_run', err, 'scan_open_pdf');
      skipped([{ name, reason: offline ? 'offline' : 'pdf' }]);
      return false;
    };
    let pdfSheets: typeof import('../lib/pdfSheets.ts').pdfSheets;
    try {
      ({ pdfSheets } = await import('../lib/pdfSheets.ts'));
    } catch (err) {
      // expected: failed() reports it, except offline where the chunk is simply not there yet (MEM-44)
      failed(err, pdfs[0].name);
      return;
    }
    const locked: SkippedFile[] = [];
    /** Keeps a locked PDF with its bytes for Unlock; a file that can no longer be read is a failure like any other. */
    const keepLocked = async (pdf: File) => {
      try {
        locked.push({ name: pdf.name, reason: 'locked', locked: { file: pdf, bytes: await pdf.arrayBuffer() } });
        return false;
      } catch (err) {
        // expected: the file was moved or deleted since it was picked; failed() reports it
        return failed(err, pdf.name);
      }
    };
    let first = true;
    for (const pdf of pdfs) {
      try {
        for await (const { file, quads, question } of pdfSheets(pdf, signal)) {
          if (unmountedRef.current || signal.aborted) return;
          const added = quads.map((quad) => ({ ...newPage(file, work.defaultFilter), quad, pins: null, guessed: true, found: true, edited: true, sheet: true, fine: false, opened: quad, question: quads.length === 1 ? question : null }));
          setPages((current) => [...current, ...added]);
          if (first) dispatch({ type: 'photosAdded', firstId: added[0].id });
          first = false;
          for (const page of added) inspect(page);
        }
      } catch (err) {
        // expected: a password is the person's file, not a failure, so it is not reported; failed() reports
        // the rest, except offline where the chunk is simply not there yet (MEM-44)
        if (needsPassword(err) ? await keepLocked(pdf) : failed(err, pdf.name)) return;
      }
    }
    // Told once every PDF is read, so a locked one does not take the screen while the next one's pages are on their way.
    if (locked.length > 0 && !signal.aborted && !unmountedRef.current) skipped(locked);
  }
}
