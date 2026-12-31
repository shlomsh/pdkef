import { useEffect, useRef } from 'preact/hooks';
import type { EditorElement } from '#editor/model/editorModel.ts';
import type { PageTurns } from '#editor/geometry/pageTurn.ts';
import type { SignMessages } from '#editor/registry/messages.ts';
import { whenSaved } from '#lib/output/homeScreenSave.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { sendHandoff } from '#lib/handoff/sendHandoff.ts';
import { useNavigatingAway } from '#lib/hooks/useNavigatingAway.ts';
import { useStallWatch } from '#lib/hooks/useStallWatch.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import type { OutOfMemoryWords } from '#lib/telemetry/outOfMemory.ts';
import { documentFailed, known } from '#lib/telemetry/failed.ts';
import type { Facts } from '#lib/telemetry/diagnosedError.ts';
import type { LatestRun } from '#lib/hooks/useLatestRun.ts';
import type { usePdfShare } from '#lib/output/usePdfShare.js';
import { exportAtRevision, exportToHandOff, type SignedExport } from '../lib/exportHandoff.ts';
import { reportHandedOn, reportToolLifecycleEvent } from '#lib/telemetry/productAnalytics.ts';
import { useOutputNameOverride } from '#shell/useOutputNameOverride.ts';
import { runSignExport } from '../lib/runSignExport.ts';
import { SignExportStalled } from '../lib/signExportStalled.ts';
import type { SignLifecycleAction } from '../state/signState.ts';

interface SignExportOptions {
  file: File | null;
  /** The open PDF without the annotations that are elements now, so the export holds each once. */
  editBytesRef: { current: ArrayBuffer | null };
  /** The picture-only copy a file pdf-lib cannot read is signed from; null means sign the file itself. */
  exportBytes?: (bytes: ArrayBuffer) => Promise<ArrayBuffer | null>;
  elements: EditorElement[];
  /** The document's page count, for a failure's report. */
  numPages: number;
  /** SIGN-43: extra clockwise quarter turns per page index; omitted means none. */
  pageTurns?: PageTurns;
  exportRun: LatestRun;
  activeExportSpeculativeRef: { current: boolean };
  documentRevisionRef: { current: number };
  preparedExportRef: { current: SignedExport | null };
  signedExport: SignedExport | null;
  share: ReturnType<typeof usePdfShare>;
  lifecycleDispatch: (action: SignLifecycleAction) => void;
  setAnnouncement: (message: string) => void;
  messages: SignMessages;
  /** PDK-163: the shell's line for a save that ran out of memory. */
  outOfMemory?: OutOfMemoryWords;
}

/**
 * PDK-168: an export still running after a minute is reported. A background one stays quiet: nobody waits on it.
 * `whereRef` is where the run under way says how far it got; `bytesNow` is the size any export report carries.
 */
function useExportStallWatch(editBytesRef: SignExportOptions['editBytesRef'], file: File | null, numPages: number, marks: number) {
  const whereRef = useRef<Facts>({});
  const bytesNow = () => known(editBytesRef.current?.byteLength ?? file?.size);
  const stall = useStallWatch('sign_export', 'stall_export', () => new SignExportStalled({ limitMs: 60_000, bytes: bytesNow(), pages: known(numPages) }),
    () => ({ bytes: bytesNow(), pages: known(numPages), marks, ...whereRef.current }));
  return { stall, whereRef, bytesNow };
}

// The background run reports nothing, so a download or share of the file it prepared is the
// started-and-ready pair; a file made on request reported both when it was made. Reported back to back,
// the pair has no duration to measure (MEM-45), so it says so.
function reportPreparedDelivery(prepared: SignedExport | null) {
  if (!prepared?.speculative) return;
  reportToolLifecycleEvent('tool_operation_started', 'sign', { untimed: true });
  reportToolLifecycleEvent('tool_result_ready', 'sign', { untimed: true });
}

/**
 * The export actions: sign for sharing, download, share, and carrying the signed
 * file on to another tool. The signing run itself is lib/runSignExport.ts.
 */
export function useSignExport({
  file, editBytesRef, exportBytes, elements, numPages, pageTurns, exportRun, activeExportSpeculativeRef, documentRevisionRef, preparedExportRef,
  signedExport, share, lifecycleDispatch, setAnnouncement, messages: t, outOfMemory,
}: SignExportOptions) {
  const { prepare, download, downloadPrepared, sharePrepared } = share;
  // Every export saves as `signed_<name>` until the person types their own; a file made under an earlier name is stale.
  const { parts: { fileName: outputName }, identityRename } = useOutputNameOverride(file, { prefix: 'signed_' });
  // A file made under an earlier name is stale once the person renames the output.
  useEffect(() => { share.clearPrepared(); }, [outputName]);
  const named = (made: SignedExport | null) => (made && made.name === outputName ? made : null);
  const [handoffBusy, setHandoffBusy] = useNavigatingAway();

  const { stall, whereRef, bytesNow } = useExportStallWatch(editBytesRef, file, numPages, elements.length);

  const runExport = async (
    onSigned: (signedBlob: Blob, filename: string) => void,
    options: { speculative?: boolean } = {},
  ) => {
    if (!file) return;
    const release = options.speculative ? () => {} : stall.arm();
    try {
      await runSignExport(
        { file, outputName, fileBytes: editBytesRef.current, exportBytes, elements, pages: numPages, pageTurns, exportRun, activeExportSpeculativeRef, lifecycleDispatch, messages: t, outOfMemory, ...(options.speculative ? {} : { whereRef }) },
        onSigned,
        options,
      );
    } finally {
      release();
    }
  };

  /** The signed file leaves the page. The export is over either way; it only counts as downloaded when it was taken,
   * and one that was not stays prepared, so the next tap has it at once. */
  const deliver = (signedBlob: Blob, filename: string, made?: SignedExport) => whenSaved(download(signedBlob, filename), (saved) => {
    if (saved) recordAction('download');
    else if (made && prepare(signedBlob, filename)) preparedExportRef.current = made;
    lifecycleDispatch({ type: 'EXPORT_FINISHED', signedExport: made, announcement: saved ? t.pdfSignedDownloadStarted : t.sharingCanceledStillReady });
  });

  // Apply signing and prepare the PDF for sharing or downloading.
  const handleSavePdf = () => runExport((signedBlob, filename) => {
    const made = { blob: signedBlob, name: filename, revision: documentRevisionRef.current };
    if (prepare(signedBlob, filename)) {
      preparedExportRef.current = made;
      // navigator.share() needs a fresh user activation. PDF generation is
      // asynchronous, so retain the File and let the next tap open the
      // native share sheet instead of risking a browser-blocked request.
      lifecycleDispatch({ type: 'EXPORT_FINISHED', signedExport: made, announcement: t.signedPdfReadyToShare });
      return;
    }

    deliver(signedBlob, filename);
  });

  const handleDownloadPdf = () => {
    lifecycleDispatch({ type: 'EXPORT_ERROR_CLEARED' });
    const prepared = named(preparedExportRef.current) && downloadPrepared();
    if (prepared) {
      whenSaved(prepared, (saved) => {
        if (!saved) { setAnnouncement(t.sharingCanceledStillReady); return; }
        recordAction('download');
        reportPreparedDelivery(preparedExportRef.current);
        lifecycleDispatch({
          type: 'EXPORT_DELIVERED',
          signedExport: exportAtRevision(preparedExportRef.current, documentRevisionRef.current),
          announcement: t.downloadStarted,
        });
      });
      return;
    }

    void runExport((signedBlob, filename) => { // reason: runExport catches its own failure and shows it
      deliver(signedBlob, filename, { blob: signedBlob, name: filename, revision: documentRevisionRef.current });
    });
  };

  const handleSharePdf = async () => {
    const result = await sharePrepared();
    if (result.status === 'shared') {
      recordAction('share');
      reportPreparedDelivery(preparedExportRef.current);
      lifecycleDispatch({
        type: 'EXPORT_DELIVERED',
        signedExport: exportAtRevision(preparedExportRef.current, documentRevisionRef.current),
        announcement: t.pdfSignedSuccessfully,
      });
    } else if (result.status === 'canceled') {
      setAnnouncement(t.sharingCanceledStillReady);
    } else if (result.status === 'error') {
      reportError('sign_export', documentFailed('SignShare', result.error, { bytes: bytesNow(), pages: known(numPages) }), 'share');
      console.error(result.error);
      setAnnouncement(t.shareOpenFailed);
    }
  };

  // Carries a signed export to another tool through the one-shot hand-off baton
  // (draftStore's saveHandoff, taken by useHandoffIntake on the other end), as Redact does.
  const carryOn = async (tool: string, current: SignedExport) => {
    try {
      let fileBytes: ArrayBuffer;
      try {
        fileBytes = await current.blob.arrayBuffer();
      } catch (err) {
        reportError('sign_export', documentFailed('SignReadSignedFile', err, { bytes: current.blob.size, pages: known(numPages) }), 'read_handoff_bytes');
        throw err; // the catch below shows the failed state
      }
      await sendHandoff(
        tool,
        { fileName: current.name, fileType: 'application/pdf', fileBytes, from: 'sign' },
        { proceed: () => { reportHandedOn('sign'); return true; } },
      );
    } catch (err) {
      // expected: saveHandoff and the read above report their own failure, this shows the quiet line
      console.error(err);
      lifecycleDispatch({ type: 'HANDOFF_FAILED' });
      setHandoffBusy(false);
    }
  };

  // The chips show whenever export is ready. A file already made for this revision
  // (a download, or the prepared share file) goes straight on; otherwise the export
  // runs first, without downloading, and its result is handed on.
  const requestHandoff = async (tool: string) => {
    if (handoffBusy) return;
    setHandoffBusy(true);
    const ready = exportToHandOff(named(signedExport), named(preparedExportRef.current), documentRevisionRef.current);
    lifecycleDispatch({ type: 'HANDOFF_REQUESTED', ready });
    if (ready) {
      await carryOn(tool, ready);
      return;
    }
    let handedOn = false;
    await runExport((signedBlob, filename) => {
      handedOn = true;
      const made = { blob: signedBlob, name: filename, revision: documentRevisionRef.current };
      lifecycleDispatch({ type: 'EXPORT_FINISHED', signedExport: made });
      void carryOn(tool, made); // reason: carryOn catches its own failure and shows the hand-off error
    });
    // A failed or superseded export hands nothing on: runExport shows its own error.
    if (!handedOn) setHandoffBusy(false);
  };

  return { runExport, handleSavePdf, handleDownloadPdf, handleSharePdf, requestHandoff, handoffBusy, outputName, identityRename };
}
