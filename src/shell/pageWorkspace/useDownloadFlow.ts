import { useCallback, useEffect, useReducer, useRef } from 'preact/hooks';
import type { PreparedOutput } from '#lib/output/usePreparedOutput.ts';
import { usePdfShare } from '#lib/output/usePdfShare.js';
import { whenSaved, type Saving } from '#lib/output/homeScreenSave.ts';
import { useHoldUpdate } from '#lib/hooks/useHoldUpdate.ts';
import { useNavigatingAway } from '#lib/hooks/useNavigatingAway.ts';
import { sendHandoff } from '#lib/handoff/sendHandoff.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { workFailed } from '#lib/telemetry/failed.ts';
import { toolJobName } from '../toolJobName.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { reportHandedOn } from '#lib/telemetry/productAnalytics.ts';
import type { HandoffTargetId, ToolId } from '#lib/app/toolIds.ts';
import type { DownloadElementState } from '../DownloadElement.tsx';
import { downloadFlowReducer, initialDownloadFlow, type DownloadFlowEvent } from './downloadFlowState.ts';
import { shareOutcome } from './shareAnnouncement.ts';

/** The tool ids a finished output can be handed to (the ids draftStore keys a hand-off by). */
export type HandoffTool = HandoffTargetId;
/** @testSeam */
export interface DownloadFlowInput {
  /** The tool that owns this flow; rides on a hand-off so the receiver can say where its file came from. */
  from: ToolId;
  prepared: Pick<PreparedOutput, 'status' | 'blob' | 'url' | 'parts' | 'generation' | 'prepareNow'>;
  fileName: string;
  /** Why Download cannot run at all: too few files, or a file/build error. */
  blocked: 'one-file' | 'error' | null;
  /** The plan leaves no page to export (every page skipped). */
  nothing?: boolean;
  announce: (message: string) => void;
  messages: { ready: string; shared: string; canceled: string; shareError: string };
  /** Called when a tap delivers the result (the tool's "done" moment). */
  onDelivered?: () => void;
  /** Tests only: jsdom cannot navigate. */
  navigate?: (href: string) => void;
}

/* Pure: the state the Download element shows. A blocked tool wins, then an
   empty output ('nothing'); a ready
   output is 'saved' once delivered; otherwise a tap that beat the build is
   'preparing' and everything else keeps the ready look (quiet means quiet). */
export function decideDownloadState(
  blocked: DownloadFlowInput['blocked'],
  status: PreparedOutput['status'],
  downloadedOnce: boolean,
  pendingDownload: boolean,
  nothing = false,
): DownloadElementState {
  if (blocked) return blocked;
  if (nothing) return 'nothing';
  if (status === 'ready') return downloadedOnce ? 'saved' : 'ready';
  // Quiet means quiet: while the build waits or runs, Download keeps its ready look.
  // 'preparing' is for a tap that beat the build, or files still being read.
  return status === 'pending' && !pendingDownload ? 'ready' : 'preparing';
}

const opensStrip = () => window.matchMedia('(max-width: 1023px)').matches;

/** Once the output is ready, any later edit takes the Download element back through preparing -> ready;
 * this only has to stop "saved" from standing for a different output. A result kept from before is ready
 * again in the very commit that asks for it, so a new generation counts as well as a wait. */
function useStaleOutput({ status, generation }: DownloadFlowInput['prepared'], onStale: () => void) {
  const generationRef = useRef(generation);
  useEffect(() => {
    if (status !== 'ready' || generation !== generationRef.current) onStale();
    generationRef.current = generation;
  }, [status, generation]);
}

/** A fresh blob is what Share hands out; an invalidated one is cleared so
 * the sheet never offers a stale order. */
function useSharedOutput(
  prepared: DownloadFlowInput['prepared'],
  fileName: string,
  { prepare, prepareFiles, clearPrepared }: Pick<ReturnType<typeof usePdfShare>, 'prepare' | 'prepareFiles' | 'clearPrepared'>,
) {
  useEffect(() => {
    if (prepared.status === 'ready' && prepared.parts) {
      prepareFiles(prepared.parts.map((part) => ({ blob: part.blob, filename: part.filename, type: part.blob.type || 'application/pdf' })));
    } else if (prepared.status === 'ready' && prepared.blob) prepare(prepared.blob, fileName, prepared.blob.type || 'application/pdf');
    else clearPrepared();
  }, [prepared.status, prepared.generation, fileName]);
}

/** The answer to a waiting tap's download. A save sheet ends the tap when it opens, and counts only once the file was taken. */
function deliverWaiting(saving: Saving, openStrip: boolean, dispatch: (event: DownloadFlowEvent) => void, delivered: () => void, declined: () => void) {
  if (saving !== true) dispatch({ type: 'SHEET_OPENED' });
  whenSaved(saving, (saved) => {
    if (!saved) { declined(); return; }
    dispatch({ type: 'OUTPUT_DELIVERED', openStrip });
    delivered();
  });
}

/** The finish flow both page tools share: Download (prepared in the
 * background), the phone's done strip, hand-offs to Compress/Sign, Share. */
export function useDownloadFlow(input: DownloadFlowInput) {
  const { prepared, from, fileName, blocked, nothing, announce, messages, onDelivered } = input;
  const { navigate } = input;
  /* MERGE-12 analytics: the person's intent is the Download tap; the
     speculative background build is not counted. See ANALYTICS.md. */
  // MERGE-24 (2026-10-23): the phone done strip under the sticky bar. Only the
  // quiet Download opens it; a quiet tap that beat the build is remembered in
  // `waiting.openStrip` until the pending download is delivered.
  const [flow, dispatch] = useReducer(downloadFlowReducer, initialDownloadFlow);
  const { tap, stripOpen, downloadedOnce, handoffFailed } = flow;
  const pendingDownload = flow.tap === 'processing' && flow.waiting !== null;
  // Only the person's Download tap, not the speculative background build.
  useHoldUpdate(tap === 'processing');
  const { shareReady, canSharePdf, prepare, prepareFiles, clearPrepared, sharePrepared, download } = usePdfShare();
  /* MERGE-14: hand the result to Compress or Sign without re-picking. */
  const [handoffBusy, setHandoffBusy] = useNavigatingAway();
  // DEBT-19: reset() (a new file was picked) bumps this so a hand-off still saving never navigates.
  const handoffRunRef = useRef(0);

  useStaleOutput(prepared, () => dispatch({ type: 'OUTPUT_STALE' }));

  useSharedOutput(prepared, fileName, { prepare, prepareFiles, clearPrepared });

  // Whichever way the file reached the person, it counts as a download (the rating ask waits on this).
  const delivered = () => { onDelivered?.(); announce(messages.ready); recordAction('download'); };

  // The tap arrived while the background build was still running: deliver the blob the moment it
  // exists. One file per tap, always: a browser may hold back a second download (zipParts.ts).
  useEffect(() => {
    if (!pendingDownload || prepared.status !== 'ready' || !prepared.blob) return;
    const openStrip = flow.tap === 'processing' && !!flow.waiting?.openStrip;
    deliverWaiting(download(prepared.blob, fileName), openStrip, dispatch, delivered, () => announce(messages.canceled));
  }, [pendingDownload, prepared.status, prepared.generation]);

  // A tap goes stale when the plan changes mid-build: the build is aborted and, with
  // autoBuild off, nothing re-arms. While a tap waits on a 'pending' output, ask for
  // the build every render (prepareNow is a no-op while one runs), so it is delivered
  // with the current plan.
  useEffect(() => {
    if (pendingDownload && prepared.status === 'pending') prepared.prepareNow();
  });

  // MERGE-14: park the output bytes for the target tool and navigate. The
  // draft stays (MERGE-13), so Back returns to the same set.
  //
  // MEM-01/02: this used to ask first and, on confirmation, delete Sign's
  // existing draft before handing off - a holdover from the old one-slot-per-tool
  // model, where opening a second file in Sign meant overwriting the only
  // draft it could hold. Under the entry model every source PDF (content hash)
  // keeps its own `work` map, so claiming this hand-off in Sign
  // (useEditorDraftPersistence's beforeRestore -> cacheRecentFile) just moves
  // Sign's pointer to the output's own entry; whatever Sign was
  // previously pointed at, and its work, is untouched. Nothing here needs to
  // discard anything, so there is nothing left to confirm.
  const performHandoff = useCallback(async (tool: HandoffTool) => {
    if (!prepared.blob || prepared.parts) return; // a zip is not a document another tool can open
    const run = ++handoffRunRef.current;
    setHandoffBusy(true);
    dispatch({ type: 'HANDOFF_STARTED' });
    try {
      const sent = await sendHandoff(
        tool,
        { fileName, fileType: 'application/pdf', fileBytes: await prepared.blob.arrayBuffer(), from },
        { navigate, proceed: () => run === handoffRunRef.current && (reportHandedOn(from), true) },
      );
      if (!sent && run === handoffRunRef.current) setHandoffBusy(false);
    } catch (err) {
      // The store reports its own failure; reading the output or loading the store's code would otherwise say nothing.
      reportError('handoff', workFailed(`${toolJobName(from)}HandoffOutput`, err, { op: 'write', bytes: prepared.blob.size, target: tool }), 'handoff_output');
      if (run === handoffRunRef.current) {
        dispatch({ type: 'HANDOFF_FAILED' });
        setHandoffBusy(false);
      }
    }
  }, [prepared.blob, prepared.parts, fileName, from, navigate]);

  const requestHandoff = useCallback(async (tool: HandoffTool) => {
    if (handoffBusy) return;
    await performHandoff(tool);
  }, [handoffBusy, performHandoff]);

  const downloadTapped = useCallback((openStrip: boolean) => {
    dispatch({ type: 'DOWNLOAD_TAPPED', openStrip });
    delivered();
  }, [messages.ready, onDelivered, announce]);
  const onDownloadTap = useCallback(() => downloadTapped(false), [downloadTapped]);

  // One page's image saved from its own cell: counted like a Download tap, but
  // the Download element stays as it was (it did not save the whole output).
  const onPartSaved = useCallback(() => {
    dispatch({ type: 'PART_SAVED' });
    recordAction('download');
  }, []);

  // The tap beat the quiet-time build: show 'preparing', build now, deliver on ready.
  const onPreparingTap = useCallback((openStrip: boolean) => {
    dispatch({ type: 'PREPARING_TAPPED', openStrip });
    prepared.prepareNow();
  }, [prepared.prepareNow]);

  // The quiet Download's taps, which also open the done strip below 1024px.
  const onQuietDownloadTap = useCallback(() => downloadTapped(opensStrip()), [downloadTapped]);
  // The completion row's own preparing tap never opens the strip, whatever an earlier quiet tap left.
  const onRowPreparingTap = useCallback(() => onPreparingTap(false), [onPreparingTap]);
  const onQuietPreparingTap = useCallback(() => onPreparingTap(opensStrip()), [onPreparingTap]);

  // A tap on a ready Download: 'processing' renders once so BasePdfTool reports
  // tool_operation_started, then 'done' reports tool_result_ready.
  useEffect(() => {
    if (tap === 'processing' && !pendingDownload && prepared.status === 'ready') dispatch({ type: 'SETTLED' });
  }, [tap, pendingDownload, prepared.status]);

  const handleShare = async () => {
    // A completed Share counts like a Download tap (ANALYTICS.md); the effect above settles it to 'done'.
    const { counted, announcement } = shareOutcome((await sharePrepared()).status, messages);
    if (counted) {
      dispatch({ type: 'SHARED' });
      recordAction('share');
    }
    if (announcement !== null) announce(announcement);
  };

  const downloadState = decideDownloadState(blocked, prepared.status, downloadedOnce, pendingDownload, nothing);
  // The strip belongs to the saved output; any change or clear closes it.
  const showStrip = stripOpen && downloadState === 'saved';
  // Only leaving 'saved' closes it: a tap that beat the build opens the strip in the very commit
  // that moves 'ready' to 'saved', and that commit must not close it again.
  const prevDownloadStateRef = useRef(downloadState);
  useEffect(() => {
    if (prevDownloadStateRef.current === 'saved' && downloadState !== 'saved') dispatch({ type: 'STRIP_CLOSED' });
    prevDownloadStateRef.current = downloadState;
  }, [downloadState]);
  // The sticky bar (and the strip in it) is hidden from 1024px: close the strip when the window widens past it.
  useEffect(() => {
    if (!showStrip) return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const onChange = () => { if (!mq.matches) dispatch({ type: 'STRIP_CLOSED' }); };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [showStrip]);
  // The same condition DownloadElement uses for its link (`isLink`).
  const downloadLinkReady = (downloadState === 'ready' || downloadState === 'saved') && prepared.status === 'ready' && !!prepared.url;

  // What Clear all clears: the shared finish-flow state and the Share blob.
  const reset = useCallback(() => {
    clearPrepared();
    handoffRunRef.current += 1;
    setHandoffBusy(false);
    dispatch({ type: 'RESET' });
  }, [clearPrepared]);

  return {
    tap,
    downloadState,
    downloadedOnce,
    downloadLinkReady,
    showStrip,
    shareReady, canSharePdf, // canSharePdf is known up front; shareReady waits for the built file
    handoffBusy,
    handoffFailed,
    requestHandoff,
    onDownloadTap,
    onPartSaved,
    onQuietDownloadTap,
    onQuietPreparingTap,
    onRowPreparingTap,
    handleShare,
    closeStrip: () => dispatch({ type: 'STRIP_CLOSED' }),
    reset,
  };
}
