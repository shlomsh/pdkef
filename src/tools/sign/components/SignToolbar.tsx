import { documentStyleOf, useSignTool } from './SignToolContext.tsx';
import { signFeedbackUrl } from './SignFeedbackButton.tsx';
import MoreToolsMenu, { isMoreTool, moreLabelFor } from './MoreToolsMenu.tsx';
import FullscreenButton from '#editor-ui/FullscreenButton.tsx';
import { buildToolCopy, toolbarTips } from './toolCopy.ts';
import EditorToolStatus from '#editor-ui/EditorToolStatus.tsx';
import ArmHint from '#editor-ui/ArmHint.tsx';
import ExportReadinessNotice from './ExportReadinessNotice.tsx';
import EditorExportActions from '#editor-ui/EditorExportActions.tsx';
import ToolShell, { FILE_ACTIONS, useToolShell } from '#shell/ToolShell.tsx';
import IconToolButton from './IconToolButton.tsx';
import { WhiteoutIcon } from '#editor-ui/toolIcons.tsx';
import useCoarsePointer from '#editor-ui/hooks/useCoarsePointer.ts';
import { useFill } from './fill/FillContext.tsx';
import { englishSignMessages } from '../messages';
import type { SignMessages } from '#editor/registry/messages.ts';
import { englishShellMessages } from '#shell/shellMessages.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import type { ActionHistoryEntry } from '#editor/model/actionHistory.ts';
import type { FieldNavigation } from '../hooks/useFieldNavigation.ts';
import styles from '#editor-ui/SignToolbar.module.css';
import { isShapeTool } from './toolButtonProps.ts';
import UndoRedoButtons from '#editor-ui/UndoRedoButtons.tsx';
import FieldToolButtons from './toolbar/FieldToolButtons.tsx';
import SignatureToolButton from './toolbar/SignatureToolButton.tsx';
import { useToolbarArming } from './toolbar/useToolbarArming.ts';
import { NO_FORM_DETECTION, NOOP_FIELD_NAVIGATION, fieldNavOf, fieldSummaryOf, type FormDetection } from './toolbar/toolbarStatus.ts';


interface SignToolbarProps {
  setAnnouncement: (msg: string) => void;
  setDialogOpen: (open: boolean) => void;
  /** Newest-first log of the add/delete commands Undo can step back through;
   * the toolbar reads only its length, to disable Undo at the start. */
  actionHistory: ActionHistoryEntry[];
  /** One tap, one step back - the same thing Cmd/Ctrl+Z does. */
  onUndo: () => void;
  /** One tap forward again - Shift+Cmd/Ctrl+Z or Ctrl+Y. */
  onRedo: () => void;
  /** Whether anything has been undone that Redo could bring back. Required,
   * not defaulted: a caller that wired the handlers and forgot the flag would
   * typecheck and ship a Redo button that never enables. */
  canRedo: boolean;
  toggleFullscreen: () => void;
  isFullscreen: boolean;
  onSavePdf: () => void;
  onDownloadPdf: () => void;
  onSharePdf: () => void;
  canSharePdf?: boolean;
  shareReady?: boolean;
  /** True while a signed PDF is being generated - guards Save/Share/Download
   * against re-entry so a second click can't start an overlapping export. */
  exporting?: boolean;
  /** Preflight result supplied by the workspace; the toolbar never re-checks text. */
  exportBlocked?: boolean;
  exportIssueCount?: number;
  onReviewExportIssues?: () => void;
  /** Next/Previous across the document's own detected fields (MOBI-06);
   * PdfWorkspace.tsx passes the one PdfSignTool.tsx built, so its Tab shortcut
   * and this toolbar's control read the same hasNext/hasPrevious. */
  fieldNavigation?: FieldNavigation;
  /** FORM-11: the result of the one form-field detection run for this file
   * (`useFormFieldRegions`), which PdfWorkspace derives from the regions it
   * already holds. Counted, never quoted. */
  formDetection?: FormDetection;
  /** LOC-09 stage 1: the always-visible toolbar row's own catalogue - see
   * SignMessages. Optional and English-default so
   * every existing caller (this file's own tests included) is unaffected;
   * PdfSignTool.tsx is the only caller passing a Hebrew edition. */
  messages?: Partial<SignMessages>;
}

export default function SignToolbar({
  setAnnouncement,
  setDialogOpen,
  actionHistory,
  onUndo,
  onRedo,
  canRedo,
  toggleFullscreen,
  isFullscreen,
  onSavePdf,
  onDownloadPdf,
  onSharePdf,
  canSharePdf = false,
  shareReady = false,
  exporting = false,
  exportBlocked = false,
  exportIssueCount = 0,
  onReviewExportIssues = () => {},
  fieldNavigation = NOOP_FIELD_NAVIGATION,
  formDetection = NO_FORM_DETECTION,
  messages,
}: SignToolbarProps) {
  const { state } = useSignTool();
  const nextMark = documentStyleOf(state).symbolMark ?? 'check'; // what the next placement draws
  const selectedTool = state.selectedTool;
  const toolLocked = state.toolLocked;
  const { requestReplace, messages: shellMessages = englishShellMessages } = useToolShell();
  const exportDisabled = exporting || exportBlocked;

  const t: SignMessages = { ...englishSignMessages, ...messages };

  // TOOL_COPY owns every tool-facing string (see toolCopy.ts).
  const TOOL_COPY = buildToolCopy(t);

  const blockedExportTitle = formatMessage(exportIssueCount === 1 ? t.exportBlockedTitleOne : t.exportBlockedTitleOther, { count: exportIssueCount });

  // MOBI-16 follow-up: while a text box is actually in an edit session on a
  // touch device, `DraggableWrapper.tsx` grows its own Previous/Next beside
  // the element - this status-line pair would then be a second, redundant
  // copy sitting over the identity row for no reason (Shlomi, on the shipped
  // MOBI-16: "those buttons and the real estate they consume should have
  // been gone"). The pointer question is asked in one place for both this and
  // DraggableWrapper's side of the same hand-off - see editor-ui/hooks/useCoarsePointer.ts.
  const isCoarsePointer = useCoarsePointer();
  // Fill mode (SNG-15), off (FILL_OFF) unless PdfSignTool.tsx provided a real
  // value - see docs/sign-fill-mode.md, "The toolbar".
  const { enabled } = useFill();

  // What the tip line says, at rest and with a tool armed (toolCopy.ts).
  const tips = toolbarTips({
    t, armed: selectedTool, hasTextElement: state.elements.some((el) => el.type === 'text'),
    fields: enabled && !isCoarsePointer ? fieldNavigation : null,
  });

  const { autoShowTool, armTool, lockTool, unlockTool, chooseShape, rearmSignature } = useToolbarArming({ t, toolCopy: TOOL_COPY, setAnnouncement });

  // The status line's field arrows and detector report (toolbar/toolbarStatus.ts).
  const activeElement = state.activeElementId
    ? state.elements.find((element) => element.id === state.activeElementId) ?? null
    : null;
  const elementNavTakesOver = isCoarsePointer && state.editingElementId !== null;
  const fieldNav = fieldNavOf({ enabled, fieldNavigation, selectedTool, activeType: activeElement?.type, elementNavTakesOver, t });
  const fieldSummary = fieldSummaryOf(formDetection, t);

  // The hint line, handed to the shell so it rides in the file row instead of
  // taking a line of its own directly above the document. EditorToolStatus owns
  // the shape of it, and the Keep adding / Stop chip that is the only exit from
  // a locked tool a phone actually has.
  const statusLine = (
    <EditorToolStatus
      copy={tips.copy}
      locked={toolLocked}
      onToggleKeepOn={() => selectedTool && (toolLocked ? unlockTool(selectedTool) : lockTool(selectedTool))}
      idle={tips.idle}
      reserveCopies={Object.values(TOOL_COPY)}
      fieldSummary={fieldSummary}
      fieldNav={fieldNav}
      reserveFieldNav={fieldNavigation.hasFields}
      keepOnLabel={t.keepOn}
      keepOnShort={t.keepOnShort}
      keepOnTitleOn={t.keepOnTitleOn}
      keepOnTitleOff={t.keepOnTitleOff}
      hintEsc={t.hintEsc}
      hintDoubleClick={t.hintDoubleClick}
      lang={t.lang}
      dir={t.dir}
    />
  );

  return (
    <>
      <ToolShell editor status={statusLine}>
        <div
          className={styles.toolbar}
          role="toolbar"
          aria-label={t.toolbarLabel}
          dir={t.dir}
          lang={t.lang}
          // ToolHero.astro folds the hero on desktop while this exists.
          data-editor-toolbar
          data-finish="strip"
        >
          {/* Order (2026-09-18, revised the same day as SIGN-29): the row
              reads in the order a form gets done. Text, Date, Mark
              and Whiteout come first - you fill the fields, tick the boxes,
              cover what is wrong - and Sign comes after them, the last thing
              you do to a filled form, even though it is the tool the page is
              named for (Redact's own order still leads with Blur, its named
              tool, since f48fcbd8). Undo and Redo sit beside the work they
              act on; the
              chrome - More, full screen - groups together
              next; Replace sits with the other finishing action; export
              (Share/Download) stays at the far edge. One kind of thing per
              group; the two-anchor comment at the end of
              SignToolbar.module.css says where labels show. */}
          <FieldToolButtons
            t={t}
            toolCopy={TOOL_COPY}
            selectedTool={selectedTool}
            toolLocked={toolLocked}
            nextMark={nextMark}
            autoShowTool={autoShowTool}
            armTool={armTool}
          />

          <IconToolButton tool="whiteout" label={t.whiteoutButton} action={TOOL_COPY.whiteout.action} selectedTool={selectedTool} toolLocked={toolLocked} autoShowTool={autoShowTool} hintTemplate={t.armHint} touchHintTemplate={t.armHintTouch} onArm={armTool('whiteout')}>
            <WhiteoutIcon strokeWidth={2.5} />
          </IconToolButton>

          <SignatureToolButton
            t={t}
            action={TOOL_COPY.signature.action}
            selectedTool={selectedTool}
            toolLocked={toolLocked}
            isCoarsePointer={isCoarsePointer}
            autoShowTool={autoShowTool}
            setDialogOpen={setDialogOpen}
            lockTool={lockTool}
            rearmSignature={rearmSignature}
          />

          {/* More holds what is used less often: Highlight, Comment, the shapes
              and Feedback (SIGN-49). ArmHint wraps the dropdown div, as with
              Sign (toolbar/SignatureToolButton.tsx), so its tooltip and the menu open opposite ways. */}
          <ArmHint tool="more" label={moreLabelFor(isMoreTool(selectedTool) ? selectedTool : null, t)} action={isMoreTool(selectedTool) ? TOOL_COPY[selectedTool].action : t.moreTitle} locked={isMoreTool(selectedTool) && toolLocked} autoShowTool={autoShowTool} hintTemplate={t.armHint} touchHintTemplate={t.armHintTouch}>
            <MoreToolsMenu
              t={t}
              selectedTool={selectedTool}
              toolLocked={toolLocked}
              onPick={(tool, event) => (isShapeTool(tool) ? chooseShape(tool) : armTool(tool)(event))}
              onLock={lockTool}
              feedbackHref={signFeedbackUrl(formDetection.detail ?? null)}
            />
          </ArmHint>

          {/* Undo and Redo are the whole history model, the same pair
              RedactToolbar.tsx carries and in the same order: one tap each,
              and the keyboard shortcuts beside them
              (src/lib/history/useHistoryShortcuts.js). A third "History"
              control used to sit here and open a change-history dialog whose
              checklist could revert an arbitrary set; it was removed because
              a real Undo/Redo pair makes the timeline redundant and its
              selective revert fought linear redo. Do not bring it back. Both
              are `data-icon-only`: an arrow is a convention, neither is a
              tool, and the labelled desktop row has no width to spare (see the
              1300px block in SignToolbar.module.css). */}
          <UndoRedoButtons
            onUndo={onUndo}
            onRedo={onRedo}
            canUndo={actionHistory.length > 0}
            canRedo={canRedo}
            iconOnly groupStart
            labels={{ undoTitle: t.undoTitle, undoButton: t.undoButton, redoTitle: t.redoTitle, redoButton: t.redoButton }}
          />

          <FullscreenButton isFullscreen={isFullscreen} toggleFullscreen={toggleFullscreen} label={t.viewFullscreen} exitLabel={t.viewExitFullscreen} />

          {/* The united file action, in the exact slot Start over used to hold.
              Both meant "I want a different file"; this one says it once and
              actually gets you there. BasePdfTool decides whether swapping the
              file needs confirming - see requestReplace. The label/title text
              reads from the shell's own catalogue (fix from LOC-09 stage 1's
              inventory), the same way ToolShell.tsx's own FileActions() does -
              only the icon stays FILE_ACTIONS.replace's, since that is not text.
              Sits with export, labelled on desktop (data-replace: the finish's hook). */}
          <button
            type="button"
            className={styles.button}
            onClick={requestReplace}
            title={shellMessages.replaceTitle}
            aria-label={shellMessages.replaceLabel} data-replace
          >
            <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
              <path d={FILE_ACTIONS.replace.icon} />
            </svg>
            <span className={styles.label}>{shellMessages.replaceShort}</span>
          </button>

          <EditorExportActions
            variant="toolbar"
            canShare={canSharePdf}
            shareReady={shareReady}
            disabled={exportDisabled}
            onDownload={onDownloadPdf}
            onPrepareShare={onSavePdf}
            onShare={onSharePdf}
            shareLabel={t.shareButton}
            downloadLabel={t.downloadButton}
            dir={t.dir}
            lang={t.lang}
            downloadTitle={exportBlocked ? blockedExportTitle : t.downloadTitle}
            shareTitle={exportBlocked ? blockedExportTitle : (shareReady ? t.shareTitleReady : t.shareTitleUnsaved)}
            describedBy={exportBlocked ? 'sign-export-readiness' : undefined}
            keepDownloadOnPhone
          />
        </div>
        {exportBlocked && <ExportReadinessNotice fieldCount={exportIssueCount} onReview={onReviewExportIssues} messages={messages} />}
      </ToolShell>
    </>
  );
}
