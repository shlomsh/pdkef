import { useEffect, useMemo, useRef } from 'preact/hooks';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { dropCause, reportError } from '#lib/telemetry/errorReport.ts';
import { isEncryptedPdfError } from '#lib/pdf/encryptedPdfError.ts';
import { exportFailed } from '#lib/pdf/fileFailed.ts';
import { sendHandoff } from '#lib/handoff/sendHandoff.ts';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { useStallWatch } from '#lib/hooks/useStallWatch.ts';
import { reportCheckResult, reportHandedOn, reportHoldAnswer, reportToolLifecycleEvent } from '#lib/telemetry/productAnalytics.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { usePdfShare } from '#lib/output/usePdfShare.js';
import { useLatestRun } from '#lib/hooks/useLatestRun.ts';
import { useNavigatingAway } from '#lib/hooks/useNavigatingAway.ts';
import type { RedactHandoffTarget } from '#lib/app/toolIds.ts';
import type { HistoryPlace } from '#editor/model/actionHistory.ts';
import type { NeedsUnlockKind } from '#shell/NeedsUnlock.tsx';
import type { DetailEdits } from '../lib/detailEdits.js';
import { exportsAsPictures, picturesOfferFor } from '../lib/picturesOffer.ts';
import { buildRedactedFile } from '../lib/buildRedactedFile.ts';
import { createExportProgress, type ExportProgress } from '../lib/exportProgress.ts';
import { createCheckGate, type CheckGate, type CheckVerdict, type HeldDecision } from '../lib/checkGate.ts';
import { cleanedKind } from '../lib/cleanDetails.ts';
import type { SavedPlace } from '../lib/check/types.ts';
import { exportTrace, type ExportTrace } from '../lib/exportTrace.ts';
import { finishHandoffHref, finishHandoffs } from '../lib/finishHandoffs.ts';
import { useOutputNameOverride } from '#shell/useOutputNameOverride.ts';
import { pictureTypeOf, savedExtension } from '../lib/pictureType.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import type { RedactMessages } from '../messages.ts';
import { announceShareResult } from '../lib/shareResult.ts';
import { selectDetailEdits, selectRemovedPlaces, type HeldAction, type RedactAction, type RedactState, type SavedExport } from '../state/redactState.ts';

/** An export still running after a minute. */
class RedactExportStalled extends DocumentError {
  declare readonly limitMs: number;

  constructor({ limitMs }: { limitMs: number }) {
    super('RedactExportStalled', 'a redact export is taking longer than expected', {}, { limitMs });
  }
}

/**
 * The export's stall watch (PDK-146) and the trace its report reads when the time is up. `arm` starts both for one run:
 * the trace's size is what the bytes read at load, or the file itself, say.
 */
function useExportStall() {
  const traceRef = useRef<ExportTrace | null>(null);
  const stall = useStallWatch('redact', 'stall_export', () => new RedactExportStalled({ limitMs: 60_000 }), () => traceRef.current?.facts() ?? {});
  const arm = (source: ArrayBuffer | File, elements: number, pictures: boolean) => {
    const trace = traceRef.current = exportTrace({ bytes: 'byteLength' in source ? source.byteLength : source.size, elements, pictures });
    return { trace, releaseStall: stall.arm() };
  };
  return { stall, arm };
}

/** A call right after a dispatch passes the fresh values the closure has not seen yet (removedPlaces newest first). */
export type ExportOverrides = {
  removedPlaces?: HistoryPlace[];
  details?: DetailEdits;
  pictures?: boolean;
  /** Set on the run that makes the copy again without its file details: part of the same press, and never repeated. */
  cleaned?: SavedExport['cleaned'];
};

/** The two answers to the pictures offer: accepting redoes the export that failed, as pictures. */
function picturesAnswers(offer: RedactState['finish']['picturesOffer'], dispatch: (action: RedactAction) => void, exportRedacted: (action: 'download' | 'share', overrides: ExportOverrides) => Promise<unknown>) {
  return {
    acceptPictures: () => { if (offer) void exportRedacted(offer, { pictures: true }); /* reason: exportRedacted catches and reports its own failure */ },
    declinePictures: () => dispatch({ type: 'EXPORT_PICTURES_DECLINED' }),
  };
}

/**
 * PDK-179: the made copy is checked before it leaves the page. A clean check (or one that could not run) lets it go;
 * a finding holds it until the person answers: the way on lets this copy go, Fix it waits for the fixed copy,
 * and a document that moved on (an edit, another file, another export) lets nothing go. When only the file's own
 * details hold it, `remake` makes it again without them and that run answers instead.
 */
async function checkBeforeLeaving({ made, checkable, leavesPage, gate, progress, isCurrent, settle, dispatch, heldAs, heldLine, onHeld, remake }: {
  made: SavedExport;
  /** False for a picture (RED-77): it has no check to run, so none is counted. */
  checkable: boolean;
  /** The copy goes to the next tool, with nothing shown here after it. */
  leavesPage: boolean;
  gate: CheckGate;
  progress: ExportProgress;
  isCurrent: () => boolean;
  settle: () => void;
  dispatch: (action: RedactAction) => void;
  heldAs: HeldAction;
  heldLine: string;
  onHeld: (blob: Blob) => void;
  /** Makes, checks and answers for the copy without these details, while the one with them is never passed on; null on a run that already did. */
  remake: ((places: readonly SavedPlace[]) => Promise<SavedExport | null>) | null;
}): Promise<SavedExport | null> {
  dispatch({ type: 'EXPORT_CHECK_STARTED' });
  progress.reset();
  const checkStarted = performance.now();
  const seen = await gate.verify(made.blob, (fraction) => { if (isCurrent()) progress.set(fraction); });
  const tookMs = performance.now() - checkStarted;
  // PDK-204: a chip leaves this page, so what the Saved message would tell about is asked first, as a hold.
  const verdict: CheckVerdict = seen === 'repeats' ? (leavesPage ? { found: ['word'] } : 'clean') : seen;
  if (!isCurrent()) return null;
  settle();
  // PDK-181: counted only here, past the isCurrent gate, so a run the document moved on from never counts.
  if (typeof verdict === 'string') {
    if (checkable) reportCheckResult('redact', verdict, { tookMs });
    return made;
  }
  if (verdict.clean && remake) return remake(verdict.clean);
  reportCheckResult('redact', 'held', { reasons: verdict.found, tookMs });
  // A copy made without its details that still shows a word outside its pages claims no removal.
  const unclaimed = made.cleaned !== undefined && typeof seen !== 'string' && verdict.found.some((reason) => reason === 'word' || reason === 'detail');
  const copy = unclaimed ? { blob: made.blob, name: made.name } : made;
  if (unclaimed) dispatch({ type: 'EXPORT_SAVED', saved: copy });
  onHeld(made.blob);
  const answer = gate.hold();
  dispatch({ type: 'EXPORT_HELD', action: heldAs, announcement: heldLine });
  const decision = await answer;
  reportHoldAnswer('redact', decision.kind === 'stale' ? 'neither' : decision.kind, verdict.found);
  if (decision.kind === 'anyway') return copy;
  if (decision.kind === 'fix') return decision.result;
  return null;
}

/** PDK-179: the gate the export waits at, and what a held copy changes: it is never reused as it is. */
function useExportHold(state: RedactState, dispatch: (action: RedactAction) => void) {
  const checkGate = useMemo(createCheckGate, []);
  // Set when an export since the last chip was pressed ended at the hold rather than failing, so that chip says nothing went wrong.
  const endedAtHoldRef = useRef(false);
  // The copy the check last found something in. "Download anyway" lets it go for the Download alone.
  const flaggedRef = useRef<Blob | null>(null);
  // Only a copy the check cleared is passed along as it is: one being checked, held or let through on a finding is
  // made and checked again by the chips and Drive.
  const kept = state.finish.exportedForHandoff;
  const reusable = state.finish.held || state.finish.checking || kept?.blob === flaggedRef.current ? null : kept;
  // PDK-204: the copy "Download anyway" let go. Download gives that same copy again until the document drops it.
  const letGoRef = useRef<Blob | null>(null);
  const downloadedAnyway = kept && kept.blob === letGoRef.current ? kept : null;
  /** Whether a copy is already held for this action: asking again shows that hold, and makes nothing. */
  const alreadyHeldFor = (action: HeldAction) => state.finish.held === action && checkGate.holding;
  /** The person's answer to a held copy. */
  const answerHold = (decision: HeldDecision) => {
    if (decision.kind === 'anyway' && state.finish.held === 'download') letGoRef.current = kept?.blob ?? null;
    // PDK-185: a copy let go as it is stays held until it has left (EXPORT_DELIVERED), so it reads as saved once, when the save says so.
    if (decision.kind === 'fix') dispatch({ type: 'EXPORT_HOLD_RELEASED' });
    checkGate.decide(decision);
  };
  return { checkGate, reusable, downloadedAnyway, alreadyHeldFor, endedAtHoldRef, flaggedRef, answerHold };
}

/** The copy leaves the page, as the person asked: downloaded, ready to share, or kept for the chips. */
function deliverExport(exportAction: 'download' | 'share' | 'handoff', saved: SavedExport, { dispatch, prepare, download, t, words }: {
  dispatch: (action: RedactAction) => void;
  prepare: (blob: Blob, name: string) => boolean;
  download: (blob: Blob, name: string) => void;
  t: RedactMessages;
  words: Pick<RedactMessages, 'readyShare'>;
}) {
  if (exportAction === 'handoff') {
    // The chips want the file, not a download: make it, keep it, deliver nothing.
    dispatch({ type: 'EXPORT_DELIVERED', announcement: t.readyHandoff });
    return;
  }
  if (exportAction === 'share' && prepare(saved.blob, saved.name)) {
    dispatch({ type: 'EXPORT_DELIVERED', announcement: words.readyShare });
  } else {
    recordAction('download');
    download(saved.blob, saved.name);
    dispatch({ type: 'EXPORT_DELIVERED', announcement: t.savedStarted });
  }
  reportToolLifecycleEvent('tool_result_ready', 'redact');
}

/**
 * Download. Skips regenerating the redacted PDF when a Share-prepared file already matches the current elements
 * (usePdfShare.downloadPrepared, cleared whenever file/elements change, so this never serves a stale export), and
 * when the person already let this very copy go with "Download anyway" (`again`, PDK-204).
 */
function downloadAction({ dispatch, downloadPrepared, again, onStarted, deliver, make }: {
  dispatch: (action: RedactAction) => void;
  downloadPrepared: () => boolean;
  again: SavedExport | null;
  onStarted: () => void;
  deliver: (saved: SavedExport) => void;
  make: () => void;
}) {
  return () => {
    dispatch({ type: 'EXPORT_ERROR_CLEARED' });
    if (downloadPrepared()) {
      onStarted();
      recordAction('download');
      return;
    }
    if (!again) { make(); return; }
    reportToolLifecycleEvent('tool_operation_started', 'redact');
    deliver(again);
  };
}

/** The copy made again without its file details is the same press, so it is counted once. */
function countPress({ cleaned }: ExportOverrides) {
  if (cleaned) return;
  recordAction('export');
  reportToolLifecycleEvent('tool_operation_started', 'redact');
}

/** The same export without `details`. Not an edit: no history entry and no new revision, so Undo is untouched and each later export cleans again. */
const withoutDetails = (details: readonly SavedPlace[], overrides: ExportOverrides, state: RedactState): ExportOverrides => ({
  ...overrides, removedPlaces: [...details, ...(overrides.removedPlaces ?? selectRemovedPlaces(state))], cleaned: cleanedKind(details),
});

/** Hands the made file to the next tool. RED-77: the result keeps its input's kind; a picture's Compress lands on Compress Image (same key). */
async function handOnExport(tool: RedactHandoffTarget, exported: SavedExport, isPicture: boolean) {
  const href = finishHandoffHref(tool, isPicture);
  let fileBytes: ArrayBuffer;
  try {
    fileBytes = await exported.blob.arrayBuffer();
  } catch (err) {
    reportError('redact', exportFailed(err, { bytes: exported.blob.size }), 'read_handoff_bytes');
    throw err;
  }
  await sendHandoff(tool, { fileName: exported.name, fileType: exported.blob.type || 'application/pdf', fileBytes, from: 'redact' }, {
    ...(href ? { href } : {}),
    proceed: () => { reportHandedOn('redact'); return true; },
  });
}

/**
 * The export Download, Share and the hand-off chips all run, and the retirement
 * of an export the document has moved on from (DEBT-18, RED-36). It owns the
 * share state and the hand-off busy flag, and reads the reducer state it exports.
 */
export default function useRedactExport({ state, dispatch, setAnnouncement, setNeedsUnlock, getFileBytes }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  setAnnouncement: (message: string) => void;
  setNeedsUnlock: (kind: NeedsUnlockKind | null) => void;
  getFileBytes: () => ArrayBuffer | null;
}) {
  const { file, status, picturesOnly } = state.document;
  // RED-77: a picture opened is a picture saved, by every exit.
  const picture = pictureTypeOf(file);
  const { parts: { fileName: outputFileName }, identityRename } = useOutputNameOverride(file, { prefix: 'redacted_', dedupePrefix: true, extension: savedExtension(picture) });
  const t = useRedactMessages();
  const words = picture ? t.picture : t;
  const { elements, documentRevision } = state.edits;
  // Draft persistence needs an editor-owned baseline, not a guess based on
  // when a File object first appeared. A load/restoration captures the current
  // revision; every real document operation advances it.
  const documentRevisionRef = useRef(documentRevision);
  documentRevisionRef.current = documentRevision;
  // DEBT-18: an export is only wanted while the document it was started from
  // is still the document on screen. Both keys are read fresh on every check,
  // so a file swap or any edit that bumps the revision - including an undo or
  // redo arriving by keyboard while `.is-processing` blocks the pointer -
  // retires the run in flight.
  const exportRun = useLatestRun(() => [file, documentRevisionRef.current]);
  // Read by the invalidation effect below, which fires after the render that
  // already moved status on (a replacement file sets 'loading' in the same
  // batch as `file`), so it must ask what the workspace is showing now.
  const statusRef = useRef(status);
  statusRef.current = status;
  const { canSharePdf, shareReady, prepare, clearPrepared, download, downloadPrepared, sharePrepared } = usePdfShare();
  const { stall, arm: armStall } = useExportStall();
  const progress = useMemo(createExportProgress, []);
  const { checkGate, reusable, downloadedAnyway, alreadyHeldFor, endedAtHoldRef, flaggedRef, answerHold } = useExportHold(state, dispatch);
  const [handoffBusy, setHandoffBusy] = useNavigatingAway();
  useEffect(() => () => {
    // An export resolving after the editor has left the tree must not fire a
    // download for a tool the person walked away from (Sign does the same
    // with its own useLatestRun).
    exportRun.invalidate();
    checkGate.decide({ kind: 'stale' });
  }, []);

  // A generated PDF must match the current source and redaction boxes - the
  // "Compress" hand-off's own prepared bytes go stale on exactly the same
  // change, so it is cleared alongside usePdfShare's own prepared file.
  useEffect(() => {
    clearPrepared();
    // PDK-179: a copy held for the document as it was is let go; Fix it has already answered by the time its edit lands.
    checkGate.decide({ kind: 'stale' });
    dispatch({ type: 'SAVED_EXPORT_DISCARDED' });
    // An export still running was started from boxes that no longer exist.
    // Retiring it here rather than in handleSavePdf's own bail is what lets
    // the workspace come back out of `.is-processing`: only this effect knows
    // the difference between "the user changed the document" and "a second
    // export superseded the first", and only the first case should hand the
    // editor back. Mirrors PdfSignTool.tsx's own invalidation effect.
    if (!exportRun.invalidate()) return;
    stall.disarm();
    // Only the export's own screen is ours to take down. A replacement file
    // invalidates the export too, and its loader has already put the
    // workspace into 'loading' - saying "editing" over that would show an
    // empty editor for the file still being read.
    if (statusRef.current !== 'redacting') return;
    dispatch({ type: 'EXPORT_CANCELLED', announcement: t.exportSuperseded });
    // Keyed on the revision, not on `elements`, so this fires on exactly what
    // `exportRun`'s own keys ([file, documentRevisionRef.current]) watch. With
    // two different notions of "the document moved", an edit that bumped the
    // revision without replacing the elements array would retire the run
    // while leaving this effect asleep, and the workspace would stay behind
    // `.is-processing` with no way out but a reload. Sign keys on the
    // revision for the same reason (PdfSignTool.tsx).
  }, [file, documentRevision, clearPrepared, exportRun, outputFileName]);

  const exportRedacted = async (exportAction: 'download' | 'share' | 'handoff' = 'download', overrides: ExportOverrides = {}, heldAs: HeldAction = exportAction, leavesPage = false): Promise<SavedExport | null> => {
    if (!file) return null;
    // A new export answers any hold still open: that copy is no longer the one being made.
    checkGate.decide({ kind: 'stale' });
    if (elements.length === 0) { setAnnouncement(words.drawFirst); return null; }

    const hasBoxes = elements.some((el) => el.type !== 'delete');
    dispatch({
      type: 'EXPORT_STARTED',
      announcement: hasBoxes ? words.exportSaving : t.exportDeleting,
    });
    progress.reset();
    countPress(overrides);
    // DEBT-18: everything this run is an export *of*, captured before the first await;
    // `sourceFile` keeps a newer file's name off the result.
    const run = exportRun.begin();
    const sourceFile = file;
    // DEBT-51: the bytes read at load time, so a file moved on disk after picking cannot fail the export.
    const sourceBytes = getFileBytes() ?? sourceFile;

    const pictures = exportsAsPictures({ asked: overrides.pictures, picturesOnly, elements });
    const { trace, releaseStall } = armStall(sourceBytes, elements.length, pictures);
    try {
      const redactedBlob = await buildRedactedFile({
        picture, source: sourceBytes, elements,
        removedPlaces: overrides.removedPlaces ?? selectRemovedPlaces(state),
        details: overrides.details ?? selectDetailEdits(state),
        pictures, trace, onColours: (colours) => { if (run.isCurrent()) dispatch({ type: 'COLOURS_READ', colours }); },
        onProgress: (fraction) => { if (run.isCurrent()) progress.set(fraction); },
      });
      if (!run.isCurrent()) return null;
      releaseStall(); // The build is done; the check has its own deadlines, and a long one is no export stall.
      // Finding #4: a successful export is what unlocks the "Compress" hand-off below. PDK-179: once checked.
      const made: SavedExport = { blob: redactedBlob, name: outputFileName, ...(overrides.cleaned ? { cleaned: overrides.cleaned } : {}) };
      dispatch({ type: 'EXPORT_SAVED', saved: made });
      const saved = await checkBeforeLeaving({ made, checkable: picture === null, leavesPage, gate: checkGate, progress, isCurrent: run.isCurrent, settle: run.settle, dispatch, heldAs,
        heldLine: formatMessage(t.finish.held, { name: made.name }), onHeld: (blob) => { endedAtHoldRef.current = true; flaggedRef.current = blob; },
        remake: overrides.cleaned ? null : (clean) => { flaggedRef.current = made.blob; return exportRedacted('handoff', withoutDetails(clean, overrides, state), heldAs, leavesPage); } });
      if (saved) deliverExport(exportAction, saved, { dispatch, prepare, download, t, words });
      return saved;
    } catch (err) {
      reportError('redact', exportFailed(err, trace.facts()), 'export');
      console.error(err);
      // ENC-02: the load gate should have caught a protected file, so this is reported above (a gate
      // miss), but the person gets the way on rather than a Try again that can never work.
      if (run.isCurrent() && isEncryptedPdfError(err)) {
        run.settle();
        setNeedsUnlock('owner-restricted');
        dispatch({ type: 'EXPORT_FAILED', detail: '', announcement: t.pdfProtected });
        return null;
      }
      // A failure nobody is waiting for any more: the invalidation effect has
      // already put the editor back, and reporting it would blame the user's
      // current boxes for a run they replaced.
      if (!run.isCurrent()) return null;
      run.settle();
      const offer = picturesOfferFor({ error: err, action: exportAction, pictures, elements });
      if (offer) { dispatch({ type: 'EXPORT_PICTURES_OFFERED', action: offer, announcement: t.picturesTitle }); return null; }
      reportToolLifecycleEvent('tool_operation_failed', 'redact');
      // Recoverable: keep the workspace mounted so the boxes that caused the
      // failure are still there to fix, instead of unmounting the editor
      // behind a dead-end error screen (status='error' is reserved for a
      // failed document load, which never gets this far).
      // A tab left open across a deploy asks for chunks the new deploy no longer serves, so a retry
      // fails the same way (seen 2026-10-22: one tab, four tries). A reload fixes it and restores the draft.
      const detail = dropCause(err) === 'module_load' ? t.exportUpdated : words.exportFailed;
      dispatch({ type: 'EXPORT_FAILED', detail, announcement: formatMessage(t.downloadStoppedDetail, { detail }) });
      return null;
    } finally {
      releaseStall();
    }
  };

  // The export Download, Share and the hand-off chips all run: makes the redacted file
  // and keeps it as exportedForHandoff. Saving it to the device is exportRedacted's
  // delivery step, chosen by exportAction, so a hand-off never triggers a download.
  const handleSavePdf = async (exportAction: 'download' | 'share' = 'download', overrides?: ExportOverrides): Promise<boolean> =>
    // Overrides are a change to the file (Remove it), so they always make a new copy.
    (overrides || !alreadyHeldFor(exportAction)) && (await exportRedacted(exportAction, overrides)) !== null;

  const handleDownloadPdf = downloadAction({
    dispatch, downloadPrepared, again: downloadedAnyway,
    onStarted: () => setAnnouncement(t.downloadStarted),
    deliver: (saved) => deliverExport('download', saved, { dispatch, prepare, download, t, words }),
    make: () => void handleSavePdf('download'), // reason: exportRedacted catches and reports its own failure
  });

  // Save to Drive: the same export Download runs (kept when it still matches the document), delivered nowhere.
  const buildForDrive = async () => {
    dispatch({ type: 'EXPORT_ERROR_CLEARED' });
    const exported = reusable ?? await exportRedacted('handoff');
    return exported ? { blob: exported.blob, fileName: exported.name } : null;
  };

  const handleSharePdf = async () => announceShareResult(await sharePrepared(), setAnnouncement, words, t);

  // Finding #4: hands the redacted bytes to the next tool (RED-79's list) without
  // re-picking, the same one-shot baton Merge's own hand-off uses
  // (draftStore.js's saveHandoff/takeHandoff, consumed on the other end by
  // useHandoffIntake.ts) - reused here rather than copied, since Redact is
  // a tool and cannot import another tool's PdfMergeTool.tsx (module
  // boundaries). The chips show whenever Download is enabled: an export that
  // still matches the document (any edit drops it) is handed on as is, else
  // the same export Download runs is made first, without saving it to the device.
  const requestHandoff = async (tool: RedactHandoffTarget) => {
    // The finish rows offer only this list: any other target is a caller's mistake and makes no export.
    if (handoffBusy || !finishHandoffs(picture !== null).includes(tool)) return;
    setHandoffBusy(true);
    endedAtHoldRef.current = false;
    dispatch({ type: 'HANDOFF_STARTED' });
    try {
      const exported = reusable ?? await exportRedacted('handoff', {}, 'handoff', true);
      if (!exported && endedAtHoldRef.current) { setHandoffBusy(false); return; }
      if (!exported) throw new Error('export');
      await handOnExport(tool, exported, picture !== null);
    } catch (err) {
      // expected: the read-back and saveHandoff report their own failures, this shows the handoff-failed state
      console.error(err);
      dispatch({ type: 'HANDOFF_FAILED' });
      setHandoffBusy(false);
    }
  };

  /** PDK-179: Fix it's own export: made and checked like any other, delivered by the export that was held. */
  const makeChecked = (overrides: ExportOverrides, heldAs: HeldAction) => exportRedacted('handoff', overrides, heldAs);

  return { checkGate, answerHold, makeChecked, ...picturesAnswers(state.finish.picturesOffer, dispatch, exportRedacted), canSharePdf, shareReady, handoffBusy, handleSavePdf, progress, handleDownloadPdf, handleSharePdf, requestHandoff, buildForDrive, outputFileName, identityRename, picture };
}
