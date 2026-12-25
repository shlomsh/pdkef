import { useEffect, useRef } from 'preact/hooks';
import type { MutableRef, Dispatch, StateUpdater } from 'preact/hooks';
import { handOffChunkFailure } from '#lib/app/chunkFailureHandoff.ts';
import { probeEncryption } from '#lib/pdf/pdfEncryption.ts';
import { decideAfterProbe } from '../lib/intakeDecision.ts';
import { deriveFileKind } from '#lib/handoff/fileKind.js';
import { carryOnReload } from '#lib/handoff/carryOnReload.ts';
import { useHandoffIntake } from '#lib/handoff/useHandoffIntake.ts';
import type { LatestRun } from '#lib/hooks/useLatestRun.ts';
import { openPdfDoc } from '#lib/pdf/openPdfDoc.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed, known } from '#lib/telemetry/failed.ts';
import { readPickedFile } from '#lib/files/readPickedFile.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import type { useDownloadFlow } from '#shell/pageWorkspace/useDownloadFlow.ts';
import { isCurrentAnalysis } from '../state/compressMachine.ts';
import type { useCompressMachine } from '../state/useCompressMachine.ts';
import type { CompressMessages } from '../messages';
import type { useComparePreviews } from './useComparePreviews.ts';

export interface PdfAnalysis { images: unknown[]; hasText: boolean; imageShare: number; pageCount: number }

interface FileIntakeInput {
  t: CompressMessages;
  machine: ReturnType<typeof useCompressMachine>;
  compare: ReturnType<typeof useComparePreviews>;
  flow: ReturnType<typeof useDownloadFlow>;
  encryptionCheck: LatestRun;
  file: File | null;
  fileSeq: number;
  runnable: boolean;
  preparedStatus: string;
  prepareNow: () => void;
  forgetLast: () => void;
  currentFileRef: MutableRef<File | null>;
  setFile: Dispatch<StateUpdater<File | null>>;
  setFileSeq: Dispatch<StateUpdater<number>>;
  setRejectedFiles: Dispatch<StateUpdater<string[]>>;
  setAnnouncement: Dispatch<StateUpdater<string>>;
  setNeedsUnlockBytes: Dispatch<StateUpdater<ArrayBuffer | null>>;
  setAnalysis: Dispatch<StateUpdater<PdfAnalysis | null>>;
  /** COMP-04: two or more photos go to the batch (hooks/useImageBatch.ts) instead of the single-file path. */
  batch: { choose: (files: File[], targetKB: number, leftOutPdfs: string[]) => void; clear: (leftOutPdfs?: string[]) => void };
  targetKB: number;
  /** Test-only, with the same meaning as in useCompressTool (PDK-134). */
  isOnline?: () => boolean;
  chunkFailureTarget?: EventTarget;
}

// A page count is only a fact for the report; a damaged page list makes the getter throw.
const pagesOf = (doc: { getPageCount: () => number }) => {
  try {
    return doc.getPageCount();
  } catch {
    // expected: a page count that cannot be read is written into the report as unknown
    return undefined;
  }
};

/** The PDF's make-up, or undefined when reading it failed; that failure is reported here. */
async function analyzeDoc(doc: Awaited<ReturnType<typeof openPdfDoc>>['doc'], totalBytes: number, fileBytes: number) {
  let stage = 'load_code';
  try {
    // Dynamic: analyzePdf.js pulls in pdf-lib, which must not ride in the first download (DEBT-20).
    const { analyzePdf } = await import('../lib/analyzePdf.js');
    stage = 'walk';
    return analyzePdf(doc, { totalBytes });
  } catch (err) {
    reportError('pdf_tool_run', documentFailed('CompressAnalyze', err, { bytes: fileBytes, pages: known(pagesOf(doc)), stage }), 'analyze_pdf');
    return undefined;
  }
}

/** Everything that happens when a file is picked, dropped or handed off: accept, check, analyse, open the gate. */
export function useFileIntake(input: FileIntakeInput) {
  const { t, machine, compare, flow, encryptionCheck, file, fileSeq, runnable, preparedStatus, prepareNow, forgetLast, currentFileRef,
    setFile, setFileSeq, setRejectedFiles, setAnnouncement, setNeedsUnlockBytes, setAnalysis, batch, targetKB, isOnline = () => navigator.onLine, chunkFailureTarget } = input;

  // Whatever the single-file path holds goes: its runs, result, previews and checks. `next` is the file it opens, or null when the set goes to the batch instead.
  const resetSingle = (next: File | null) => {
    carryOnReload('compress', next); // PDK-158: rides a reload as a hand-off; here, as the failure can land before a render
    // A new file's key differs from the old one's, so the old build is dropped and its cache never hit.
    machine.send({ type: 'fileAccepted' });
    setFileSeq((n) => n + 1);
    currentFileRef.current = next;
    setFile(next);
    forgetLast();
    flow.reset();
    compare.clear();
    compare.clearOriginal();
    setNeedsUnlockBytes(null);
    encryptionCheck.invalidate();
    setAnalysis(null);
  };

  const handleFilesAdded = (files: FileList | File[]) => {
    const incoming = Array.from(files);
    const accepted = incoming.filter((f) => deriveFileKind(f) !== null);
    const rejected = incoming.filter((f) => deriveFileKind(f) === null);

    setRejectedFiles(rejected.length > 0 ? rejected.map((f) => f.name) : []);

    const images = accepted.filter((f) => deriveFileKind(f) === 'image');
    const pdfNames = accepted.filter((f) => deriveFileKind(f) === 'pdf').map((f) => f.name);
    if (images.length >= 2) {
      resetSingle(null);
      batch.choose(images, targetKB, pdfNames);
      setAnnouncement(formatMessage(t.batchLoaded, { count: images.length }));
      recordAction('add_files');
      return;
    }

    if (accepted.length > 0) {
      const next = accepted[0];
      // A photo picked with PDFs opens alone and names them, as a set does.
      batch.clear(deriveFileKind(next) === 'image' ? pdfNames : []);
      resetSingle(next);
      setAnnouncement(formatMessage(deriveFileKind(next) === 'image' ? t.imageLoaded : t.loaded, { name: next.name }));
      recordAction('add_files');
      if (deriveFileKind(next) === 'pdf') {
        const read = readPickedFile(next, 'Compress'); // one read at the pick; it reports its own failure
        void checkEncryption(next, read); // reason: checkEncryption catches and reports its own failure
        void analyze(next, read); // reason: analyze catches its own failure
      } else {
        compare.loadOriginal(next);
        openGate();
      }
    }
  };

  // Reads the PDF's make-up for the strip's note on its images. A newer file wins: a stale result is dropped.
  const analyze = async (pdf: File, read: Promise<ArrayBuffer>) => {
    const token = machine.read().analysisToken;
    await analyzeInner(pdf, read, token);
  };

  const analyzeInner = async (pdf: File, read: Promise<ArrayBuffer>, token: number) => {
    let doc;
    let totalBytes = 0;
    try {
      // A restricted PDF opens with an empty password so text detection sees plaintext, not ciphertext.
      // repair: a page list the latest revision lost is rebuilt (DEBT-55). This read runs on every pick, so it is the one that reports it.
      const opened = await openPdfDoc(await read, { encryption: 'empty-password', updateMetadata: false, repair: true });
      doc = opened.doc;
      totalBytes = opened.bytes.byteLength;
    } catch {
      // expected: a PDF pdf-lib can't parse just gets no analysis note (a failed read reports itself)
      return;
    }
    const result = await analyzeDoc(doc, totalBytes, pdf.size);
    if (result && isCurrentAnalysis(machine.read(), token)) setAnalysis(result);
  };

  // A password-protected PDF is a precondition, not a failure: it is parked for Unlock instead of failing
  // later with generic copy (a small one would even come back untouched as "compressed"). Only
  // 'needs-password' is gated; an owner-password-only file compresses correctly. A newer pick wins.
  const checkEncryption = async (pdf: File, read: Promise<ArrayBuffer>) => {
    const run = encryptionCheck.begin();
    try {
      const bytes = await read;
      const protection = await probeEncryption(bytes);
      if (!run.isCurrent()) return;
      run.settle();
      // Neither reader can open a file with no `%PDF-` in it, so a run could only fail: skip it like any
      // other non-PDF. A file WITH a header that pdf.js rejects carries on and reports, because a valid
      // file the library cannot read looks like a broken one.
      const decision = decideAfterProbe(protection, new Uint8Array(bytes));
      if (decision === 'skip') {
        resetSingle(null);
        setRejectedFiles([pdf.name]);
        setAnnouncement(formatMessage(t.skippedOne, { name: pdf.name }));
        return;
      }
      if (decision === 'run') {
        compare.loadOriginal(pdf);
        openGate();
        return;
      }
      setNeedsUnlockBytes(bytes);
      setAnnouncement(t.protectedNeedsPasswordTitle);
    } catch (err) {
      console.error(err);
      if (!run.isCurrent()) return;
      run.settle();
      // PDK-134: a stale build's missing engine chunk, online: the page is reloading, so no report and nothing opened.
      if (handOffChunkFailure(err, { online: isOnline(), target: chunkFailureTarget, onlyThisFileOpen: true })) {
        resetSingle(null);
        return;
      }
      reportError('pdf_tool_run', documentFailed('CompressCheck', err, { bytes: pdf.size, pages: 'unknown' }), 'check_encryption');
      compare.loadOriginal(pdf);
      openGate();
    }
  };

  // MERGE-14: a merged PDF handed off from /merge/ (saveHandoff + navigate)
  // is collected here on mount and dropped straight into the same path a
  // manual pick takes. This tool has no draft to race against, so mount is
  // enough - see useHandoffIntake.ts's own comment for why Sign/Redact
  // instead resolve their hand-off ahead of a draft restore.
  useHandoffIntake('compress', (file) => handleFilesAdded([file]));

  // The gate opens: the file may run, so the first build starts now. Not after the quiet wait - nothing
  // has changed yet that a person is still adjusting. usePreparedOutput registers a key while rendering, so
  // once the render that carries this file has run the build starts in this very tick; if the password
  // check beat that render, the effect below starts it right after, and never for the old file's key.
  const renderedFileRef = useRef<File | null>(null);
  renderedFileRef.current = file;
  const openGate = () => {
    machine.send({ type: 'gateOpened' });
    if (renderedFileRef.current === currentFileRef.current) prepareNow();
  };
  useEffect(() => {
    // Not after a failure: prepareNow would read that as Try again.
    if (machine.read().runnable && preparedStatus !== 'error') prepareNow();
  }, [runnable, fileSeq]);

  return { handleFilesAdded, resetToEmpty: () => resetSingle(null) };
}
