import { useRef, useCallback, useEffect, useMemo } from 'preact/hooks';
import { DEFAULT_COLOR_BLUE } from '#editor/model/signGeometry.js';
import StillOpenNote from '#editor-ui/StillOpenNote.tsx';
import { CommentNumbersScope } from '#editor-ui/comments/commentNumbersContext.tsx';
import { useCommentsView } from '#editor-ui/comments/useCommentsView.tsx';
import { useDocumentStyle, useSignTool } from './SignToolContext.tsx';
import { useCommentActions } from '#editor-ui/comments/useCommentActions.ts';
import { useSavedSignatures } from './SavedSignaturesContext.tsx';
import SignToolbar from './SignToolbar.tsx';
import { NOOP_FIELD_NAVIGATION } from './toolbar/toolbarStatus.ts';
import { describeFormDetectionFailure } from '../lib/formDetectionDetail.ts';
import useWorkspaceGestures from '../hooks/useWorkspaceGestures.ts';
import { useAutoFontProvisioning } from '../hooks/useAutoFontProvisioning.js';
import { getSignExportReadiness } from '../lib/signExportReadiness.ts';
import { englishSignMessages } from '../messages';
import type { SignMessages } from '#editor/registry/messages.ts';
import workspaceStyles from '#editor-ui/Workspace.module.css';
import { useTouchTapDeselect } from '../hooks/useTouchTapDeselect.ts';
import { useElementActions } from '../hooks/useElementActions.ts';
import { useFill } from './fill/FillContext.tsx';
import FocusProxy from './fill/FocusProxy.tsx';
import useFillTap from '../hooks/fill/useFillTap.ts';
import { useFillPages } from '../hooks/fill/useFillPages.ts';
import { useSlotTyping } from '../hooks/fill/useSlotTyping.ts';
import { useSolidPictures } from '../hooks/fill/useSolidPictures.ts';
import { fillToolOf } from '../lib/fill/fillTap.ts';
import { tickBoxControls } from '../lib/fill/tickBoxes.ts';
import { slotFramesShown } from '../lib/fill/fillWorkspace.ts';
import { fillKeyOf } from '../lib/fill/fillDom.ts';
import fillStyles from './fill/fill.module.css';
import type { OpeningLines, PdfWorkspaceProps } from './pdfWorkspaceProps.ts';
import WorkspacePage, { type WorkspacePageFill } from './workspace/WorkspacePage.tsx';
import type { ElementRenderContext } from './workspace/renderWorkspaceElement.tsx';
import WorkspaceCompletion from './workspace/WorkspaceCompletion.tsx';
import WorkspaceStatus from './workspace/WorkspaceStatus.tsx';

/**
 * FORM-11: every region the detector published for this file, counted. It is deliberately the same
 * set the hint overlay outlines - combs, free-text cells and checkboxes - so what the toolbar line
 * says is exactly what a person can see and tap, rather than the smaller set Next/Previous walks.
 * The toolbar gets the count, never the regions: a field's own label is content out of somebody's
 * form. `detail` is the one line the status line's report may carry. `detectionIssue` is already
 * content-free (the hook writes it itself, and it outlives a later successful run on purpose); a
 * caught error is turned into text here and nowhere else, sanitised on the way out - see
 * formDetectionDetail.ts for what may survive that and why the raw error may not.
 */
function formDetectionSummary(formRegions: NonNullable<PdfWorkspaceProps['document']['formRegions']>) {
  return {
    state: formRegions.detection,
    count: formRegions.combs.length + formRegions.cells.length + formRegions.checkboxes.length,
    detail: formRegions.detectionIssue
      ?? (formRegions.detectionError === undefined ? null : describeFormDetectionFailure(formRegions.detectionError)),
  };
}

const NO_OPENING_LINES: OpeningLines = { failureLine: null, keptLine: null, stillOpenLine: null };

export default function PdfWorkspace({
  status,
  errorDetail = null,
  opening = NO_OPENING_LINES,
  fieldNavigation = NOOP_FIELD_NAVIGATION,
  messages,
  document: documentProps,
  turned: { pageSizeOf, directionOfPage, rotateProps }, // SIGN-43
  refs,
  fullscreen,
  history,
  output,
  handoff,
  signature,
  announce: setAnnouncement,
}: PdfWorkspaceProps) {
  const { numPages, pageSizes, pdfDocument } = documentProps;
  const formRegions = documentProps.formRegions ?? { detection: 'pending', combs: [], checkboxes: [], cells: [], pageDirections: [] };
  const { workspace: workspaceRef, pageWrappers: pageWrapperRefs } = refs;
  const { isPseudo: isPseudoFullscreen, active: isFullscreen, toggle: toggleFullscreen } = fullscreen;
  const { log: logAction, undo: onUndo, redo: onRedo } = history;
  const { save: handleSavePdf, download: handleDownloadPdf, share: handleSharePdf, canShare: canSharePdf = false, shareReady = false } = output;
  const { hold: setTempPlacement, showDialog: setDialogOpen, placeAt: placeSignatureAt } = signature;
  const t: SignMessages = { ...englishSignMessages, ...messages };
  const placementGestureRef = useRef<(() => void) | null>(null);
  useEffect(() => () => placementGestureRef.current?.(), []);
  const { state: { selectedTool, elements, activeElementId, editingElementId, actionHistory, redoHistory }, dispatch } = useSignTool();
  // SIGN-35: the document's resolved style - its own carried keys over the
  // app-wide style (the person's latest choice in any document) - is what
  // every placement below starts from, never `carried` alone.
  const style = useDocumentStyle();
  useAutoFontProvisioning(elements);
  const { activeSignature } = useSavedSignatures();
  const activeElement = elements.find((el) => el.id === activeElementId);
  const activeTextElement = activeElement?.type === 'text' ? activeElement : null;
  // One preflight projection feeds every export affordance. It is intentionally
  // derived here, where the top toolbar, bottom actions, and review navigation
  // meet, rather than recreated in each of those presentation components.
  const exportReadiness = useMemo(() => getSignExportReadiness(elements), [elements]);

  // --- Gesture handlers (extracted) ---
  const gestures = useWorkspaceGestures({
    formRegions,
    elements,
    selectedTool,
    dispatch,
    activeSignature,
    setTempPlacement,
    setDialogOpen,
    placeSignatureAt,
    logAction,
    setAnnouncement,
    initialColor: activeTextElement?.color || style.color,
    initialWhiteoutColor: style.whiteoutColor, initialHighlightColor: style.highlightColor,
    initialStrokeWidth: style.strokeWidth,
    // The document's resolved style (SIGN-35: its own carried keys over the
    // app-wide style), never the currently selected element's own - a comb
    // shrunk to fit its own cell must not leak that shrink into the next,
    // unrelated placement. See useWorkspaceGestures.ts's fieldFontSize-backed
    // resolution. A key neither the document nor the app-wide style has yet
    // falls back to auto-detecting direction from what is typed (as before);
    // once typing or an explicit toggle has set it, every field placed after
    // takes it, the same "whatever it ends up in carries" rule every carried
    // key follows.
    carried: style,
    initialDateFormat: style.dateFormat,
    initialMarkWidth: style.symbolWidth,
    initialMarkGlyph: style.symbolMark,
    pageSizes,
    nextElementIndex: elements.length,
    gestureCancelRef: placementGestureRef,
    messages,
  });

  const { handlePageClick } = gestures;

  // --- Fill mode (SNG-15, docs/sign-fill-mode.md). Inert unless ?next=1. ---
  // Slots take the document's resolved font and size (SIGN-35), never the
  // selected element's, so empty fields never re-layout as focus moves between
  // filled ones; a commit places exactly what a tap would.
  const fill = useFill();
  const fillTool = fillToolOf(selectedTool);
  const slotTyping = useSlotTyping({
    elements,
    dispatch,
    baseOf: (slot, id) => {
      const { width: pageWidthPoints, height: pageHeightPoints } = pageSizeOf(slot.pageIndex);
      return { id, color: style.color ?? DEFAULT_COLOR_BLUE, carried: style, pageDirection: directionOfPage(slot.pageIndex), pageWidthPoints, pageHeightPoints };
    },
    seedsSize: style.fontSize === undefined,
    textArmed: fillTool === 'text',
    messages: t,
  });
  const fillPagesState = useFillPages({
    enabled: fill.enabled, tool: fillTool, freeAt: fill.freeAt, live: slotTyping.live, elements, formRegions, style, numPages, pageSizeOf, directionOfPage,
  });
  const solidPictures = useSolidPictures(elements, fill.enabled);

  const elementActions = useElementActions({ elements, editingElementId, dispatch, t, pageSizeOf, logAction, setAnnouncement });
  const { deleteElement, makeOnChange, clearPage } = elementActions;

  const commentActions = useCommentActions({ elements, dispatch, logAction, messages: t, deleteElement, makeOnChange });
  const comments = useCommentsView({ elements, activeElementId, messages: t, onSelect: (id) => dispatch({ type: 'SET_ACTIVE_ELEMENT_ID', payload: id }), ...commentActions });

  const { deactivateAll, ...touchTap } = useTouchTapDeselect({ workspaceRef, selectedTool, dispatch });

  const tickBoxes = tickBoxControls({ enabled: fill.enabled, checkboxes: formRegions.checkboxes, elements, dispatch, tapAt: handlePageClick });
  // Fill mode: the page overlay's taps and hover (useFillTap decides nothing itself).
  const fillTap = useFillTap({
    tool: fillTool, tickBoxToggle: tickBoxes.toggle,
    targetsOf: (pageIndex) => fillPagesState.reachTargetsByPage.get(pageIndex) ?? [],
    pageGeometryOf: (pageIndex) => pageSizes[pageIndex],
    engaged: () => fillKeyOf(document.activeElement) !== null,
    selected: () => activeElementId !== null,
    delegate: (event, pageIndex, at, tool) => handlePageClick(event, pageIndex, at, tool),
    dismiss: deactivateAll,
  });

  const elementContext: ElementRenderContext = {
    selection: { activeElementId, editingElementId },
    actions: elementActions,
    tickBoxes, fillEnabled: fill.enabled, fieldNavigation, messages,
  };
  const pageFill: WorkspacePageFill = {
    enabled: fill.enabled, aimedKey: fill.aimedKey, tool: fillTool, tap: fillTap,
    pages: fillPagesState, typing: slotTyping, solidPictures,
  };

  const reviewExportIssues = useCallback(() => {
    const firstIssueId = exportReadiness.blockingElementIds[0];
    if (!firstIssueId) return;
    dispatch({ type: 'SET_ACTIVE_ELEMENT_ID', payload: firstIssueId });
    // The in-place notice then expands from its existing marker and exposes the
    // font suggestions, rather than sending the user to a selected-but-silent box.
    dispatch({ type: 'SET_EDITING_ELEMENT_ID', payload: firstIssueId });
    setAnnouncement(t.reviewingFirstIssueAnnouncement);
    const target = Array.from(document.querySelectorAll('[data-editor-element-id]'))
      .find((node) => node.getAttribute('data-editor-element-id') === firstIssueId) as HTMLElement | undefined;
    if (typeof target?.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [dispatch, exportReadiness.blockingElementIds, setAnnouncement]);

  return (
    <CommentNumbersScope elements={elements} directionOfPage={directionOfPage}><div
      className={`${workspaceStyles.workspace}${isPseudoFullscreen ? ` ${workspaceStyles['pseudo-fullscreen']}` : ''}${status === 'signing' ? ` ${workspaceStyles['is-processing']}` : ''}`}
      ref={workspaceRef}
      aria-busy={status === 'signing'}
      data-workspace
      data-processing={status === 'signing' || undefined}
      data-fullscreen={isPseudoFullscreen ? 'pseudo' : undefined}
    >
      {(status === 'editing' || status === 'signing') && (
        <>
          <SignToolbar
            setAnnouncement={setAnnouncement}
            setDialogOpen={setDialogOpen}
            actionHistory={actionHistory}
            onUndo={onUndo}
            onRedo={onRedo}
            canRedo={redoHistory.length > 0}
            toggleFullscreen={toggleFullscreen}
            isFullscreen={isFullscreen || isPseudoFullscreen}
            onSavePdf={handleSavePdf}
            onDownloadPdf={handleDownloadPdf}
            onSharePdf={handleSharePdf}
            canSharePdf={canSharePdf}
            shareReady={shareReady}
            exporting={status === 'signing'}
            exportBlocked={exportReadiness.blocked}
            exportIssueCount={exportReadiness.blockingFieldCount}
            onReviewExportIssues={reviewExportIssues}
            fieldNavigation={fieldNavigation}
            formDetection={formDetectionSummary(formRegions)}
            messages={messages}
          />

          <StillOpenNote line={opening.stillOpenLine} />
          {fill.enabled && <FocusProxy />}

          {/* PDF Pages rendering container */}
          <div
            ref={comments.containerRef}
            className={`${workspaceStyles['pages-container']}${fill.enabled && !slotFramesShown(fillTool) ? ` ${fillStyles['slots-quiet']}` : ''}`}
            onClick={(e) => {
              // Fill mode: a click on a fill input is that input's own focus.
              if (fillKeyOf(e.target as Element | null) !== null) return;
              deactivateAll();
            }}
            onTouchStart={touchTap.onTouchStart}
            onTouchEnd={touchTap.onTouchEnd}
            onTouchCancel={touchTap.onTouchCancel}
          >
            {Array.from({ length: numPages }).map((_, pageIdx) => (
              <WorkspacePage
                key={pageIdx}
                pageIndex={pageIdx}
                geometry={pageSizes[pageIdx]}
                pdfDocument={pdfDocument}
                pageWrappers={pageWrapperRefs}
                rotateProps={rotateProps}
                elements={elements}
                formRegions={formRegions}
                selectedTool={selectedTool}
                elementContext={elementContext}
                fill={pageFill}
                gestures={gestures}
                comments={comments}
                onClearPage={clearPage}
                t={t}
              />
            ))}
          </div>
          {comments.sheet}

          <WorkspaceCompletion status={status} output={output} handoff={handoff} exportBlocked={exportReadiness.blocked} t={t} />
        </>
      )}

      <WorkspaceStatus status={status} errorDetail={errorDetail} opening={opening} t={t} />
    </div></CommentNumbersScope>
  );
}
