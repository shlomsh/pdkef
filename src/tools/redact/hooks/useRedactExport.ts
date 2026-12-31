import { useEffect, useMemo, useRef } from 'preact/hooks';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { dropCause, reportError } from '#lib/telemetry/errorReport.ts';
import { isEncryptedPdfError } from '#lib/pdf/encryptedPdfError.ts';
import { documentFailed, known } from '#lib/telemetry/failed.ts';
import { sendHandoff } from '#lib/handoff/sendHandoff.ts';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { useStallWatch } from '#lib/hooks/useStallWatch.ts';
import { reportCheckResult, reportHandedOn, reportHoldAnswer, reportToolLifecycleEvent } from '#lib/telemetry/productAnalytics.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { whenSaved, type Saving } from '#lib/output/homeScreenSave.ts';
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
import { createCheckGate, type CheckGate, type CheckVerdict, type ExportResult, type HeldDecision } from '../lib/checkGate.ts';
import { makingShare } from '../lib/saveWork.ts';
import { cameOutWrong } from '../lib/checkHold.ts';
import { cleanedKind } from '../lib/cleanDetails.ts';
import { finishCleanedText, finishStatusText, notFullyCheckedText } from '../lib/finishState.ts';
import type { SavedPlace } from '../lib/check/types.ts';
import { copyOf, type HeldAction, type SavedExport, type SaveStep } from '../lib/saveStep.ts';
import type { RedactElement } from '../lib/redactElements.ts';
import { exportTrace, type ExportTrace } from '../lib/exportTrace.ts';
import { drawnPageMs } from '../lib/pageClock.ts';
import { createPictureStore, type PictureStore } from '../lib/pictureStore.ts';
import { reportSave, reportUnfinishedSave } from '../lib/saveEvent.ts';
import { notePicturesKept, resetWorkAhead } from '../lib/workAhead.ts';
import useDrawAhead from './useDrawAhead.ts';
import { reportSlowSave } from '../lib/slowSave.ts';
import { finishHandoffHref, finishHandoffs } from '../lib/finishHandoffs.ts';
import { useOutputNameOverride } from '#shell/useOutputNameOverride.ts';
import { pictureTypeOf, savedExtension } from '../lib/pictureType.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import { isOutOfMemory, outOfMemoryLine, type OutOfMemoryWords } from '#lib/telemetry/outOfMemory.ts';
import { englishShellMessages } from '#shell/shellMessages.ts';
import type { RedactMessages } from '../messages.ts';
import { announceShareResult } from '../lib/shareResult.ts';
import { selectDetailEdits, selectRemovedPlaces, type RedactAction, type RedactState } from '../state/redactState.ts';

/** An export still running after a minute. */
class RedactExportStalled extends DocumentError {
  declare readonly limitMs: number;

  constructor({ limitMs }: { limitMs: number }) {
    // The trace's facts replace these when the time is up.
    super('RedactExportStalled', 'a redact export is taking longer than expected', { bytes: 'unknown', pages: 'unknown' }, { limitMs });
  }
}

/**
 * The export's stall watch (PDK-146) and the trace its report reads when the time is up. `arm` starts both for one run:
 * the trace's size is what the bytes read at load, or the file itself, say.
 */
function useExportStall() {
  const traceRef = useRef<ExportTrace | null>(null);
  const stall = useStallWatch('redact', 'stall_export', () => new RedactExportStalled({ limitMs: 60_000 }), () => traceRef.current?.facts() ?? {});
  const arm = (source: ArrayBuffer | File, elements: { type: string; pageIndex: number }[], pictures: boolean, pages: number, isCurrent: () => boolean) => {
    const count = (...types: string[]) => elements.filter((el) => types.includes(el.type)).length;
    const [blurs, deletions] = [count('blur', 'blurStroke'), count('delete')];
    const trace: ExportTrace = traceRef.current = exportTrace({
      onLate: () => { if (isCurrent()) reportUnfinishedSave(trace, 'late'); },
      bytes: 'byteLength' in source ? source.byteLength : source.size, pages, elements: elements.length, marked: new Set(elements.map((el) => el.pageIndex)).size, pictures, blurs, solids: elements.length - blurs - deletions, pageMs: drawnPageMs(), deleted: deletions > 0 });
    const release = stall.arm();
    // Released when the build returns, which is where its last step ends.
    return { trace, releaseStall: () => { trace.built(); release(); } };
  };
  return { stall, arm };
}

/**
 * An export resolving after the editor has left the tree must not fire a download for a tool the person walked away from
 * (Sign does the same with its own useLatestRun).
 */
function useRetireOnLeave(exportRun: { invalidate(): boolean }, checkGate: CheckGate) {
  useEffect(() => () => {
    exportRun.invalidate();
    checkGate.decide({ kind: 'stale' });
  }, []);
}

/** The part of what drawn pages may take on this device (pageLimit.ts) that the pictures of the last save may take beside them. */
const KEPT_SHARE = 1 / 8;

/** The pictures of covered pages, kept while their file is open (PDK-301), some drawn ahead of the save until `stopAhead` (PDK-300). */
function useKeptPictures(state: RedactState, getSource: () => ArrayBuffer | null, pageLimit: number): { kept: PictureStore; stopAhead: () => void } {
  const { file } = state.document;
  // A limit that went down says the device is short of room, so they go then too.
  const store = useMemo(() => createPictureStore(pageLimit * KEPT_SHARE, notePicturesKept), [file, pageLimit]);
  useEffect(resetWorkAhead, [file]);
  useEffect(() => store.close, [store]);
  return { kept: store, stopAhead: useDrawAhead({ state, kept: store, getSource }) };
}

/** The marks a save now would have to draw. One with deletions, or as pictures only, uses no earlier picture. */
const undrawnOf = (kept: PictureStore, source: object, elements: RedactElement[], pictures: boolean) =>
  (pictures || elements.some(({ type }) => type === 'delete') ? elements : kept.missing(source, elements));

/**
 * Whether a copy's own pictures may be at fault: it came out wrong, or nobody could look. Then they are drawn again next time,
 * or trying again would give the same bad copy. A word left somewhere else, or file details to take out, is not their doing.
 */
const doubtsPictures = (verdict: CheckVerdict) => verdict === 'unchecked' || (typeof verdict === 'object'
  && ('unchecked' in verdict || ('found' in verdict && !verdict.clean && (!!verdict.undeleted || cameOutWrong(verdict.found)))));

/** A call right after a dispatch passes the fresh values the closure has not seen yet (removedPlaces newest first). */
export type ExportOverrides = {
  removedPlaces?: HistoryPlace[];
  details?: DetailEdits;
  pictures?: boolean;
  /** Set on the run that makes the copy again without its file details: part of the same press, and never repeated. */
  cleaned?: SavedExport['cleaned'];
};

/** The two answers to the pictures offer: accepting redoes the export that failed, as pictures. */
function picturesAnswers(save: SaveStep, dispatch: (action: RedactAction) => void, exportRedacted: (action: 'download' | 'share', overrides: ExportOverrides) => Promise<unknown>) {
  return {
    acceptPictures: () => { if (save.at === 'pictures') void exportRedacted(save.action, { pictures: true }); /* reason: exportRedacted catches and reports its own failure */ },
    declinePictures: () => dispatch({ type: 'EXPORT_PICTURES_DECLINED' }),
  };
}

/**
 * PDK-179: the made copy is checked before it leaves the page. A clean check (or one that could not run) lets it go;
 * a finding holds it until the person answers: the way on lets this copy go, Fix it waits for the fixed copy,
 * and a document that moved on (an edit, another file, another export) lets nothing go. When only the file's own
 * details hold it, `remake` makes it again without them and that run answers instead.
 */
async function checkBeforeLeaving({ made, checkable, trace, gate, progress, checkFrom, isCurrent, settle, dispatch, heldAs, heldLine, remake, kept }: {
  made: SavedExport;
  /** False for a picture (RED-77): it has no check to run, so none is counted. */
  checkable: boolean;
  /** The save's step timings, reported once the check is over if the save was slow. */
  trace: ExportTrace;
  gate: CheckGate;
  progress: ExportProgress;
  /** How far the save already is, 0..1: the check has the rest of the bar. */
  checkFrom: number;
  isCurrent: () => boolean;
  settle: () => void;
  dispatch: (action: RedactAction) => void;
  heldAs: HeldAction;
  heldLine: string;
  /** The pictures the copy was made with. */
  kept: PictureStore;
  /** Makes, checks and answers for the copy without these details, while the one with them is never passed on; null on a run that already did. */
  remake: ((places: readonly SavedPlace[]) => Promise<ExportResult>) | null;
}): Promise<ExportResult> {
  dispatch({ type: 'EXPORT_MADE', copy: made });
  progress.set(checkFrom, { step: 'check' });
  const checkStarted = performance.now();
  const verdict = await gate.verify(made.blob, (fraction, detail) => { if (isCurrent()) progress.set(checkFrom + fraction * (1 - checkFrom), detail); }, trace.checked);
  const tookMs = performance.now() - checkStarted;
  if (doubtsPictures(verdict)) kept.clear();
  if (!isCurrent()) return null;
  settle();
  const timings = trace.timings();
  reportSave(timings, tookMs);
  if (checkable) reportSlowSave(timings, tookMs);
  // PDK-181: counted only here, past the isCurrent gate, so a run the document moved on from never counts.
  if (typeof verdict === 'string') {
    if (checkable) reportCheckResult('redact', verdict, { tookMs });
    return made;
  }
  if ('unread' in verdict || 'unchecked' in verdict) {
    reportCheckResult('redact', 'unread' in verdict ? 'partial' : 'unchecked', { tookMs });
    return { ...made, ...verdict };
  }
  if (verdict.clean && remake) return remake(verdict.clean);
  reportCheckResult('redact', 'held', { reasons: verdict.found, tookMs });
  // A copy made without its details that still shows a word outside its pages claims no removal.
  const unclaimed = made.cleaned !== undefined && verdict.found.some((reason) => reason === 'word' || reason === 'detail');
  const copy = unclaimed ? { blob: made.blob, name: made.name } : made;
  const answer = gate.hold();
  // Words left somewhere are a question, which speaks for itself (useSaveAsk.ts).
  dispatch({ type: 'EXPORT_HELD', copy, action: heldAs, announcement: verdict.undeleted || cameOutWrong(verdict.found) ? heldLine : '' });
  const decision = await answer;
  reportHoldAnswer('redact', decision.kind === 'stale' ? 'neither' : decision.kind, verdict.found);
  if (decision.kind === 'anyway') return copy;
  return decision.kind === 'fix' ? decision.result : 'stopped';
}

/** PDK-179: the gate the export waits at, and what the copy there is can still be used for. */
function useExportHold({ save }: RedactState, dispatch: (action: RedactAction) => void) {
  const checkGate = useMemo(createCheckGate, []);
  return {
    checkGate,
    /** Only a copy the check cleared is passed along as it is: the chips and Drive make and check any other again. */
    reusable: save.at === 'saved' && save.anyway === null ? save.copy : null,
    /** PDK-204: the copy "Download anyway" let go, which Download gives again until the document drops it. */
    downloadedAnyway: save.at === 'saved' && save.anyway === 'download' ? save.copy : null,
    /** Whether a copy is already held for this action: asking again shows that hold, and makes nothing. */
    alreadyHeldFor: (action: HeldAction) => save.at === 'held' && save.action === action,
    /** The person's answer to a held copy. */
    answerHold: (decision: HeldDecision) => {
      // PDK-185: a copy let go as it is stays held until it has left (EXPORT_DELIVERED), so it reads as saved once, when the save says so.
      if (decision.kind !== 'anyway') dispatch({ type: 'EXPORT_HOLD_RELEASED' });
      checkGate.decide(decision);
    },
  };
}

const isCopy = (result: ExportResult): result is SavedExport => result !== null && result !== 'stopped';

/** What the person did, for the action log alone (plainActions.ts). A copy only made or checked is no file yet. */
const pressed = (to: HeldAction | 'drive'): RedactAction => ({ type: 'NOTED', did: { action: 'press_download', to } });
const got = (to: HeldAction | 'drive'): RedactAction => ({ type: 'NOTED', did: { action: 'get_file', to } });
const noFile = (why: 'closed' | 'error'): RedactAction => ({ type: 'NOTED', did: { action: 'no_file', why } });

/** The copy Save to Drive takes; whether the upload then works is Drive's part to say. */
async function driveCopy(dispatch: (action: RedactAction) => void, make: () => Promise<ExportResult>) {
  dispatch(pressed('drive'));
  dispatch({ type: 'EXPORT_ERROR_CLEARED' });
  const exported = await make();
  if (!isCopy(exported)) return exported;
  dispatch(got('drive'));
  return { blob: exported.blob, fileName: exported.name };
}

/** Passes on what became of the share sheet. */
async function noteShared<T extends { status: string }>(sharing: Promise<T>, dispatch: (action: RedactAction) => void): Promise<T> {
  const result = await sharing;
  if (result.status === 'shared') dispatch(got('share'));
  if (result.status === 'canceled') dispatch(noFile('closed'));
  if (result.status === 'error') dispatch(noFile('error'));
  return result;
}

/** The copy leaves the page, as the person asked: downloaded, ready to share, or kept for the chips. */
function deliverExport(exportAction: 'download' | 'share' | 'handoff', saved: SavedExport, { dispatch, prepare, download, t, words }: {
  dispatch: (action: RedactAction) => void;
  prepare: (blob: Blob, name: string) => boolean;
  download: (blob: Blob, name: string) => Saving;
  t: RedactMessages;
  words: Pick<RedactMessages, 'readyShare'>;
}): void {
  if (exportAction === 'handoff') {
    // The chips want the file, not a download: make it, keep it, deliver nothing.
    dispatch({ type: 'EXPORT_DELIVERED', announcement: t.readyHandoff });
    return;
  }
  const said = (...lines: (string | null)[]) => [...lines, notFullyCheckedText(saved, t)].filter(Boolean).join(' ');
  if (exportAction === 'share' && prepare(saved.blob, saved.name)) {
    dispatch({ type: 'EXPORT_DELIVERED', announcement: said(words.readyShare) });
  } else {
    whenSaved(download(saved.blob, saved.name), (taken) => {
      if (!taken) { dispatch({ type: 'EXPORT_DECLINED', announcement: t.downloadDeclined }); return; }
      recordAction('download');
      dispatch(got('download'));
      dispatch({ type: 'EXPORT_DELIVERED', announcement: said(t.savedStarted, finishCleanedText({ phase: 'saved', cleaned: saved.cleaned }, t)) });
    });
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
  downloadPrepared: () => Saving;
  again: SavedExport | null;
  onStarted: () => void;
  deliver: (saved: SavedExport) => void;
  make: () => void;
}) {
  return () => {
    dispatch(pressed('download'));
    dispatch({ type: 'EXPORT_ERROR_CLEARED' });
    const prepared = downloadPrepared();
    if (prepared) {
      whenSaved(prepared, (saved) => {
        dispatch(saved ? got('download') : noFile('closed'));
        if (!saved) return;
        onStarted();
        recordAction('download');
      });
      return;
    }
    if (!again) { make(); return; }
    reportToolLifecycleEvent('tool_operation_started', 'redact');
    deliver(again);
  };
}

/** The bar starts over for each copy made. The copy made again without its file details is the same press, so it is counted once. */
function startPress({ cleaned }: ExportOverrides, progress: ExportProgress, stopAhead: () => void) {
  stopAhead();
  progress.reset(cleaned !== undefined);
  if (cleaned) return;
  recordAction('export');
  reportToolLifecycleEvent('tool_operation_started', 'redact');
}

/** The same export without `details`. Not an edit: no history entry and no new revision, so Undo is untouched and each later export cleans again. */
const withoutDetails = (details: readonly SavedPlace[], overrides: ExportOverrides, state: RedactState): ExportOverrides => ({
  ...overrides, removedPlaces: [...details, ...(overrides.removedPlaces ?? selectRemovedPlaces(state))], cleaned: cleanedKind(details),
});

/**
 * A copy just made for the next tool stops here when the check could not run or read all of it, so the person can read why. The
 * same press again hands on the copy that was kept. False when there is nothing to read.
 */
function waitsToBeRead(tool: RedactHandoffTarget, copy: SavedExport, t: RedactMessages, dispatch: (action: RedactAction) => void) {
  const why = notFullyCheckedText(copy, t);
  if (!why) return false;
  const said = { phase: 'saved', waitsFor: tool, fileName: copy.name, pageCount: 0, boxCount: 0, deletionCount: 0, fileSize: null } as const;
  dispatch({ type: 'HANDOFF_WAITS', tool, announcement: `${finishStatusText(said, t)} ${why}` });
  return true;
}

/** Hands the made file to the next tool. RED-77: the result keeps its input's kind; a picture's Compress lands on Compress Image (same key). */
async function handOnExport(tool: RedactHandoffTarget, exported: SavedExport, isPicture: boolean, pages: number, onHandedOn: () => void) {
  const href = finishHandoffHref(tool, isPicture);
  let fileBytes: ArrayBuffer;
  try {
    fileBytes = await exported.blob.arrayBuffer();
  } catch (err) {
    reportError('redact', documentFailed('RedactReadSavedCopy', err, { bytes: exported.blob.size, pages: known(pages), stage: 'handoff' }), 'read_handoff_bytes');
    throw err;
  }
  await sendHandoff(tool, { fileName: exported.name, fileType: exported.blob.type || 'application/pdf', fileBytes, from: 'redact' }, {
    ...(href ? { href } : {}),
    proceed: () => { reportHandedOn('redact'); onHandedOn(); return true; },
  });
}

/** A failed export, named for its report. Beside it goes where the save's time went until then. */
function failedExport(err: unknown, trace: ExportTrace) {
  reportUnfinishedSave(trace, 'failed');
  return documentFailed('RedactExport', err, trace.facts());
}

/**
 * Why a save failed, for the person. A tab left open across a deploy asks for chunks the new deploy no longer serves, so
 * a retry fails the same way (seen 2026-10-22: one tab, four tries). A reload fixes it and restores the draft.
 */
const failureDetail = (err: unknown, lines: { updated: string; outOfMemory: string; other: string }) =>
  dropCause(err) === 'module_load' ? lines.updated : isOutOfMemory(err) ? lines.outOfMemory : lines.other;

/**
 * The export Download, Share and the hand-off chips all run, and the retirement
 * of an export the document has moved on from (DEBT-18, RED-36). It owns the
 * share state and the hand-off busy flag, and reads the reducer state it exports.
 */
export default function useRedactExport({ state, dispatch, setAnnouncement, setNeedsUnlock, getFileBytes, pageLimit, outOfMemory = englishShellMessages.outOfMemory }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  setAnnouncement: (message: string) => void;
  setNeedsUnlock: (kind: NeedsUnlockKind | null) => void;
  getFileBytes: () => ArrayBuffer | null;
  /** The most memory drawn pages may take, in bytes (usePageLimit.ts). */
  pageLimit: number;
  /** PDK-163: the shell's line for a save that ran out of memory. */
  outOfMemory?: OutOfMemoryWords;
}) {
  const { file, picturesOnly } = state.document;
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
  const { canSharePdf, shareReady, prepare, clearPrepared, download, downloadPrepared, sharePrepared } = usePdfShare();
  const { stall, arm: armStall } = useExportStall();
  const progress = useMemo(createExportProgress, []);
  const { kept, stopAhead } = useKeptPictures(state, getFileBytes, pageLimit);
  const { checkGate, reusable, downloadedAnyway, alreadyHeldFor, answerHold } = useExportHold(state, dispatch);
  const [handoffBusy, setHandoffBusy] = useNavigatingAway();
  useRetireOnLeave(exportRun, checkGate);

  // A generated PDF must match the current source and redaction boxes - the
  // "Compress" hand-off's own prepared bytes go stale on exactly the same
  // change, so it is cleared alongside usePdfShare's own prepared file.
  useEffect(() => {
    clearPrepared();
    // PDK-179: a copy held for the document as it was is let go; Fix it has already answered by the time its edit lands.
    checkGate.decide({ kind: 'stale' });
    // An export still running was started from boxes that no longer exist.
    // Retiring it here rather than in handleSavePdf's own bail is what lets
    // the workspace come back out of `.is-processing`: only this effect knows
    // the difference between "the user changed the document" and "a second
    // export superseded the first", and only the first case should hand the
    // editor back. Mirrors PdfSignTool.tsx's own invalidation effect.
    if (exportRun.invalidate()) stall.disarm();
    dispatch({ type: 'EXPORT_OUTDATED', announcement: t.exportSuperseded });
    // Keyed on the revision, not on `elements`, so this fires on exactly what
    // `exportRun`'s own keys ([file, documentRevisionRef.current]) watch. With
    // two different notions of "the document moved", an edit that bumped the
    // revision without replacing the elements array would retire the run
    // while leaving this effect asleep, and the workspace would stay behind
    // `.is-processing` with no way out but a reload. Sign keys on the
    // revision for the same reason (PdfSignTool.tsx).
  }, [file, documentRevision, clearPrepared, exportRun, outputFileName]);

  const exportRedacted = async (exportAction: 'download' | 'share' | 'handoff' = 'download', overrides: ExportOverrides = {}, heldAs: HeldAction = exportAction): Promise<ExportResult> => {
    if (!file) return null;
    // A new export answers any hold still open: that copy is no longer the one being made.
    checkGate.decide({ kind: 'stale' });
    if (elements.length === 0) { setAnnouncement(words.drawFirst); return null; }

    const hasBoxes = elements.some((el) => el.type !== 'delete');
    dispatch({
      type: 'EXPORT_STARTED',
      announcement: hasBoxes ? words.exportSaving : t.exportDeleting,
    });
    startPress(overrides, progress, stopAhead);
    // DEBT-18: everything this run is an export *of*, captured before the first await;
    // `sourceFile` keeps a newer file's name off the result.
    const run = exportRun.begin();
    const sourceFile = file;
    // DEBT-51: the bytes read at load time, so a file moved on disk after picking cannot fail the export.
    const sourceBytes = getFileBytes() ?? sourceFile;

    const pictures = exportsAsPictures({ asked: overrides.pictures, picturesOnly, elements });
    const share = makingShare({ elements, undrawn: undrawnOf(kept, sourceBytes, elements, pictures), pages: state.document.numPages, pictures, picture: picture !== null });
    const { trace, releaseStall } = armStall(sourceBytes, elements, pictures, state.document.numPages, run.isCurrent);
    try {
      const redactedBlob = await buildRedactedFile({
        picture, source: sourceBytes, elements,
        removedPlaces: overrides.removedPlaces ?? selectRemovedPlaces(state),
        details: overrides.details ?? selectDetailEdits(state),
        pictures, trace, store: kept, onColours: (colours) => { if (run.isCurrent()) dispatch({ type: 'COLOURS_READ', colours }); },
        onProgress: (fraction, detail) => { if (run.isCurrent()) progress.set(fraction * share, detail); },
      });
      if (!run.isCurrent()) return null;
      releaseStall(); // The build is done; the check has its own deadlines, and a long one is no export stall.
      // Finding #4: a successful export is what unlocks the "Compress" hand-off below. PDK-179: once checked.
      const made: SavedExport = { blob: redactedBlob, name: outputFileName, ...(overrides.cleaned ? { cleaned: overrides.cleaned } : {}) };
      const saved = await checkBeforeLeaving({ made, checkable: picture === null, trace, gate: checkGate, progress, checkFrom: share, isCurrent: run.isCurrent, settle: run.settle, dispatch, heldAs, kept,
        heldLine: formatMessage(t.finish.held, { name: made.name }),
        remake: overrides.cleaned ? null : (clean) => exportRedacted('handoff', withoutDetails(clean, overrides, state), heldAs) });
      if (isCopy(saved)) deliverExport(exportAction, saved, { dispatch, prepare, download, t, words });
      return saved;
    } catch (err) {
      kept.clear();
      reportError('redact', failedExport(err, trace), 'export');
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
      const detail = failureDetail(err, { updated: t.exportUpdated, outOfMemory: outOfMemoryLine(outOfMemory, file?.size ?? 0), other: words.exportFailed });
      dispatch({ type: 'EXPORT_FAILED', detail, announcement: formatMessage(t.downloadStoppedDetail, { detail }) });
      return null;
    } finally {
      releaseStall(); trace.close();
    }
  };

  // The export Download, Share and the hand-off chips all run. Saving the copy to the device is
  // exportRedacted's delivery step, chosen by exportAction, so a hand-off never triggers a download.
  const handleSavePdf = async (exportAction: 'download' | 'share' = 'download', overrides?: ExportOverrides): Promise<void> => {
    // Overrides are a change to the file (Remove it), so they always make a new copy.
    if (exportAction === 'share' && !overrides) dispatch(pressed('share'));
    if (overrides || !alreadyHeldFor(exportAction)) await exportRedacted(exportAction, overrides);
  };

  const handleDownloadPdf = downloadAction({
    dispatch, downloadPrepared, again: downloadedAnyway,
    onStarted: () => setAnnouncement(t.downloadStarted),
    deliver: (saved) => deliverExport('download', saved, { dispatch, prepare, download, t, words }),
    make: () => void handleSavePdf('download'), // reason: exportRedacted catches and reports its own failure
  });

  // Save to Drive: the same export Download runs (kept when it still matches the document), delivered nowhere.
  const buildForDrive = () => driveCopy(dispatch, async () => reusable ?? exportRedacted('handoff'));

  const handleSharePdf = async () => announceShareResult(await noteShared(sharePrepared(), dispatch), setAnnouncement, words, t, copyOf(state.save)?.blob.size);

  // Hands the redacted bytes to the next tool (RED-79's list) without re-picking, the same one-shot baton Merge's own
  // hand-off uses (sendHandoff.ts, taken by useHandoffIntake.ts). The chips show whenever Download is enabled: an export
  // that still matches the document (any edit drops it) is handed on as is, else the same export Download runs is made
  // first, without saving it to the device.
  const requestHandoff = async (tool: RedactHandoffTarget) => {
    // The finish rows offer only this list: any other target is a caller's mistake and makes no export.
    if (handoffBusy || !finishHandoffs(picture !== null).includes(tool)) return;
    setHandoffBusy(true);
    dispatch(pressed('handoff')); dispatch({ type: 'HANDOFF_STARTED' });
    try {
      const exported = reusable ?? await exportRedacted('handoff');
      if (exported === 'stopped' || (exported && !reusable && waitsToBeRead(tool, exported, t, dispatch))) { setHandoffBusy(false); return; }
      if (!exported) throw new Error('export');
      await handOnExport(tool, exported, picture !== null, state.document.numPages, () => dispatch(got('handoff')));
    } catch (err) {
      // expected: the read-back and saveHandoff report their own failures, this shows the handoff-failed state
      console.error(err);
      dispatch({ type: 'HANDOFF_FAILED' });
      setHandoffBusy(false);
    }
  };

  /** PDK-179: Fix it's own export: made and checked like any other, delivered by the export that was held. */
  const makeChecked = (overrides: ExportOverrides, heldAs: HeldAction) => exportRedacted('handoff', overrides, heldAs);

  return { checkGate, answerHold, makeChecked, ...picturesAnswers(state.save, dispatch, exportRedacted), canSharePdf, shareReady, handoffBusy, handleSavePdf, progress, handleDownloadPdf, handleSharePdf, requestHandoff, buildForDrive, outputFileName, identityRename, picture };
}
