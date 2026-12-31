import type { ComponentChildren, ComponentType, VNode } from 'preact';
import { Search, Eye, Trash2 } from 'lucide-preact';
import VideoOffer, { type OfferedVideo } from '#shell/VideoOffer.tsx';
import FullscreenButton from '#editor-ui/FullscreenButton.tsx';
import FeedbackButton from '#editor-ui/FeedbackButton.tsx';
import EditorToolStatus from '#editor-ui/EditorToolStatus.tsx';
import ArmHint from '#editor-ui/ArmHint.tsx';
import useBrushRowFade from '../hooks/useBrushRowFade.ts';
import useCoarsePointer from '#editor-ui/hooks/useCoarsePointer.ts';
import EditorExportActions from '#editor-ui/EditorExportActions.tsx';
import ToolShell, { FILE_ACTIONS, useToolShell } from '#shell/ToolShell.tsx';
import { useArmTool, useAutoArmHint } from '#editor-ui/hooks/toolArming.js';
import useDeletePress from '../hooks/useDeletePress.ts';
import { WhiteoutIcon, EraserIcon, BlurToolIcon, BlackoutToolIcon } from '#editor-ui/toolIcons.tsx';
import type { ActionHistoryEntry } from '#editor/model/actionHistory.ts';
import type { RedactToolType } from '#editor/model/editorModel.ts';
import styles from '#editor-ui/SignToolbar.module.css';
import UndoRedoButtons from '#editor-ui/UndoRedoButtons.tsx';
import redactStyles from '../PdfRedactTool.module.css';
import barStyles from './RedactToolbar.module.css';
import type { PlacesLeft } from '../hooks/usePlacesLeft.ts';
import { placesLeftBadge } from '../lib/placesNote.ts';
import BrushToolMenu from './BrushToolMenu.tsx';
import PeekButton from './PeekButton.tsx';
import type { RedactMessages } from '../messages.ts';
import { useRedactEditorMessages, useRedactMessages, useRedactShellMessages } from '../state/redactMessagesContext.tsx';
import { formatMessage } from '#lib/text/formatMessage.ts';

// What each tool is called in front of a user and what it is waiting for -
// the same contract SignToolbar's TOOL_COPY holds, for the same reason: every
// visible string and every announcement reads from here, so the two cannot
// drift and an internal id rename cannot rewrite the UI copy.
//
// Nothing here mentions hovering. Delete's copy used to open with "Hover to
// find...", which describes a gesture half this tool's users do not have.
//
// Delete's sentence stops at "delete it": "from the file" was the idle tip's
// job ("Delete takes text or an image out of the file"), and on a
// phone every sentence here shares one fixed-height row with the keep-on
// switch beside it, sized by the longest of them - the extra clause was a
// third line that every tool's row then paid for (e2e/tool-toolbars/
// toolbar-phone-row.spec.js).
/** The Download and Share titles: the PDF lines, or the picture ones (RED-77). */
const exportTitles = (words: Pick<RedactMessages['picture'], 'toolbarDrawFirst' | 'downloadTitle' | 'shareTitleReady' | 'toolbarPrepareShare'>, empty: boolean, shareReady: boolean) => ({
  downloadTitle: empty ? words.toolbarDrawFirst : words.downloadTitle,
  shareTitle: empty ? words.toolbarDrawFirst : (shareReady ? words.shareTitleReady : words.toolbarPrepareShare),
});

// RED-32: the same tools armed as a brush. The brush stays on until Esc or a
// second press of its tool, so it shows no keep-on switch (RED-42).
const isRedactToolType = (tool: string, toolCopy: RedactMessages['toolCopy']): tool is RedactToolType => tool in toolCopy;

interface RedactToolbarProps {
  tool: {
    active: RedactToolType | null;
    locked: boolean;
    set: (tool: RedactToolType | null, locked?: boolean) => void;
    /** Blur or Whiteout is armed as a brush: the status line says how to paint. */
    brushMode?: boolean;
    /** Present while a box is selected: Delete removes it. */
    removeSelected?: () => void;
  };
  announce: (msg: string) => void;
  /** Asks whether to take the open file out of this browser. */
  onClear: () => void;
  fullscreen: { active: boolean; toggle: () => void };
  output: {
    download: () => void;
    prepareShare: () => void;
    share: () => void;
    canShare?: boolean;
    shareReady?: boolean;
    /** True while a redacted PDF is being generated - guards Download/Share
     * against re-entry so a second click can't start an overlapping export. */
    exporting?: boolean;
    /** RED-66: the toolbar Download says "Saved" for a moment after it saved. */
    downloadConfirmed?: boolean;
    downloadMenu?: ComponentChildren;
    /** PDK-186: places with the same words nobody has decided on; Download carries the count. */
    left?: PlacesLeft | null;
  };
  history: {
    /** Newest-first log of the add/delete commands Undo can step back through;
     * the toolbar reads only its length, to disable Undo at the start. */
    entries: ActionHistoryEntry[];
    /** One tap, one step back - the same thing Cmd/Ctrl+Z does. The toolbar's
     * Undo used to open a change-history dialog instead, which meant a phone
     * had no single-step undo at all and no way to reach Redo, since the dialog
     * was the only place it lived and reverting closed it. */
    undo: () => void;
    redo: () => void;
    /** Whether anything has been undone that Redo could bring back. Required,
     * not defaulted: a caller that wired the handlers and forgot the flag would
     * typecheck and ship a Redo button that never enables. */
    canRedo: boolean;
  };
  /** Finding #3: a pending short-lived undo (a box removed, or a page
   * cleared). Present, this wins the status line's slot over the armed-tool
   * hint, the same way Merge's own undo chip wins its header slot. */
  undoChip?: {
    action?: { message: string; extra?: { label: string; onSelect: () => void } } | null;
    run?: () => void;
  };
  elementsCount: number;
  /** RED-77: a picture is open. It has no text layer, so Delete and Find are not offered, and the copy says picture. */
  picture?: boolean;
  /** pdf-lib cannot parse this file: Delete has nothing to offer, and says so where it would say what to click. */
  picturesOnly?: boolean;
  status?: {
    /** A message from the island (export progress, done, an export cancelled by
     * an edit) for the status slot. The undo chip wins the slot when both exist. */
    message?: ComponentChildren;
    /** A restored document is already in progress, so omit the newcomer-only
     * idle tip until the person selects a tool. */
    welcomeTip?: boolean;
    video?: OfferedVideo;
    /** RED-45: true while a reopened document's work is untouched. */
    restoredNote?: boolean;
  };
  /** RED-02: whether the find row is open, and the row itself. It renders
   * inside this sticky card, under the buttons, so it stays in reach while
   * the pages scroll. */
  find?: {
    open?: boolean;
    toggle?: () => void;
    bar?: ComponentChildren;
  };
  slots?: {
    /** RED-32: the Box / Brush row for Blur or Whiteout: the tool's submenu with
     * a mouse, hung under the card on touch while armed (RED-70). */
    brushControls?: (tool: 'blur' | 'whiteout', hung: boolean, faded?: boolean) => ComponentChildren;
    /** RED-66: the done strip, hung under this sticky card so it stays where the person clicked. */
    doneStrip?: ComponentChildren;
    /** The strip asks something of the person, so it stays over a hung brush row until it is closed. */
    stripFirst?: boolean;
  };
  peek?: {
    /** RED-31: Peek is switched on or held (or Space is). View state only. */
    active?: boolean;
    onChange?: (on: boolean) => void;
  };
}

/** On a file saved only as pictures Delete has nothing to offer: the status line says so where it would say what to click. */
function saysUnavailable<C extends { action: string; actionTouch: string }>(copy: C | null, message: string): C | null {
  return copy && { ...copy, action: message, actionTouch: message };
}

/** The first-use tip with the video's link after it. The link shows only where the row holds both. */
function TipWithVideo({ tip, video }: { tip: string; video: OfferedVideo }) {
  return (
    <>
      {tip}
      <span className={barStyles['tip-video']}><VideoOffer video={video} place="tip" tool="redact" /></span>
    </>
  );
}

export default function RedactToolbar({
  tool,
  announce: setAnnouncement,
  onClear,
  fullscreen,
  output,
  history,
  undoChip = {},
  elementsCount,
  picture = false,
  picturesOnly = false,
  status = {},
  find = {},
  slots = {},
  peek = {},
}: RedactToolbarProps) {
  const [t, editorText, shellText] = [useRedactMessages(), useRedactEditorMessages(), useRedactShellMessages()];
  const { toolCopy: TOOL_COPY, brushCopy: BRUSH_COPY } = t; // brush copy: RED-32, no keep-on switch (RED-42)
  const { active: activeStyle, locked: toolLocked, set: setTool, brushMode = false } = tool;
  const { active: isFullscreen, toggle: toggleFullscreen } = fullscreen;
  const {
    download: handleDownloadPdf,
    prepareShare: handlePrepareShare,
    share: handleSharePdf,
    canShare: canSharePdf = false,
    shareReady = false,
    exporting = false,
    downloadConfirmed = false,
    downloadMenu,
  } = output;
  const { entries: actionHistory, undo: onUndo, redo: onRedo, canRedo } = history, { action: undoAction = null, run: onUndoAction } = undoChip;
  const { message: statusMessage, welcomeTip: showWelcomeTip = true, restoredNote = false, video } = status;
  const { open: findOpen = false, toggle: onToggleFind, bar: findBar = null } = find;
  const { brushControls, doneStrip = null, stripFirst = false } = slots, { active: peeking = false, onChange: onPeekChange } = peek;
  const { requestReplace } = useToolShell();
  const words = picture ? t.picture : t;
  // One-shot arming, double-click to lock - the same gesture the Sign toolbar
  // uses, from the same module. This tool used to have no such model at all:
  // a style stayed selected forever, which on a phone meant every drag on the
  // document drew a box and the page could not be scrolled at all.
  const { autoShowTool, noteArmed } = useAutoArmHint();
  const armTool = useDeletePress(tool.removeSelected, useArmTool({
    selectedTool: activeStyle,
    arm: (next: string | null) => {
      if (next !== null && !isRedactToolType(next, TOOL_COPY)) return;
      setTool(next);
      if (next) {
        setAnnouncement(formatMessage(t.toolActive, { tool: TOOL_COPY[next].button, action: TOOL_COPY[next].action }));
        noteArmed(next);
      }
    },
    lock: (tool: string) => {
      if (isRedactToolType(tool, TOOL_COPY)) keepTool(tool, true);
    },
  }));
  // Off lands back on armed for one, never on `setTool(null)`: that made the old chip a one-way door.
  const keepTool = (tool: RedactToolType, on: boolean) => {
    setTool(tool, on);
    setAnnouncement(formatMessage(on ? t.toolStaysOn : t.toolBackToOne, { tool: TOOL_COPY[tool].button }));
  };

  // Absent when no tool is armed, which is also what a tool missing from
  // TOOL_COPY looks like: the status line falls back to the idle tip rather
  // than rendering a half-built sentence.
  const brushArmed = brushMode && (activeStyle === 'blur' || activeStyle === 'whiteout');
  const armedCopy = activeStyle ? (brushArmed ? BRUSH_COPY[activeStyle] : TOOL_COPY[activeStyle]) : null;
  const activeToolCopy = picturesOnly && activeStyle === 'delete' ? saysUnavailable(armedCopy, t.picturesOnlyUnavailable) : armedCopy;

  // RED-70: touch has no hover, so there the row stays while the tool is armed,
  // and the done strip, which hangs in the same place, steps aside for it.
  const coarsePointer = useCoarsePointer();
  const rowShown = coarsePointer && (activeStyle === 'blur' || activeStyle === 'whiteout');
  const rowFaded = useBrushRowFade(rowShown, activeStyle);
  const hungBrushRow = rowShown && !stripFirst ? brushControls?.(activeStyle as 'blur' | 'whiteout', true, rowFaded) : null;
  const withBrushMenu = (tool: 'blur' | 'whiteout', button: VNode) => (
    coarsePointer || !brushControls
      ? button
      : <BrushToolMenu controls={() => brushControls(tool, false)}>{button}</BrushToolMenu>
  );

  const armableTool = (tool: RedactToolType, Icon: ComponentType<{ size?: number }>) => (
    <ArmHint tool={tool} label={TOOL_COPY[tool].button} action={TOOL_COPY[tool].action} locked={activeStyle === tool && (toolLocked || brushArmed)} autoShowTool={autoShowTool} hintTemplate={editorText.armHint} touchHintTemplate={editorText.armHintTouch}>
      <button
        type="button"
        className={`${styles.button}${activeStyle === tool ? ` ${styles.active}` : ''}${activeStyle === tool && toolLocked ? ` ${styles.locked}` : ''}`}
        aria-pressed={activeStyle === tool}
        data-locked={(activeStyle === tool && toolLocked) || undefined}
        onClick={armTool(tool)}
      >
        <Icon />
        <span className={styles.label}>{TOOL_COPY[tool].button}</span>
      </button>
    </ArmHint>
  );

  return (
    // No inline margin here any more. This file used to add one and SignToolbar
    // did not, which is the entire reason the two tools disagreed about the gap
    // above their toolbars; spacing belongs to the shared shell.
    <ToolShell
      editor
      inlineStatus
      aside={<FeedbackButton tool="redact" />}
      status={
        <EditorToolStatus
          copy={activeToolCopy}
          locked={toolLocked}
          onToggleKeepOn={() => activeStyle && keepTool(activeStyle, !toolLocked)}
          showKeepOn={!brushArmed}
          keepOnLabel={editorText.keepOn} keepOnShort={editorText.keepOnShort} keepOnTitleOn={editorText.keepOnTitleOn} keepOnTitleOff={editorText.keepOnTitleOff}
          hintEsc={editorText.hintEsc} hintDoubleClick={editorText.hintDoubleClick} lang={editorText.lang} dir={editorText.dir}
          // QUAL-10: restored work is not a newcomer's first visit, so it gets
          // no tip; the empty idle row still holds the stack's reserved height.
          idle={showWelcomeTip
            ? (video ? <TipWithVideo tip={words.idleTip} video={video} /> : words.idleTip)
            : restoredNote ? t.restoredNote : ''}
          reserveCopies={[...Object.entries(TOOL_COPY).filter(([name]) => !(picture && name === 'delete')).map(([, copy]) => copy), ...Object.values(BRUSH_COPY)]}
          // Finding #3: one slot, and the undo chip wins it - matching
          // PdfMergeTool.tsx's own `undoAction ? <chip/> : <otherHint/>`. While
          // it is showing, the armed-tool hint is not lost, just deferred: it
          // comes back the moment the chip's 5s timer clears or Undo is
          // pressed. It rides inside EditorToolStatus's stack rather than
          // replacing it so the slot keeps its reserved height while the chip
          // comes and goes (see that component's `override`). Nothing reserves
          // height for the chip itself, so it must never be taller than the
          // rows that are reserved: one line, ellipsised, never wrapped
          // (`.undo-chip-text`). A running save has the slot: nothing can be undone then.
          override={undoAction && !exporting ? (
            <span className={redactStyles['undo-chip']}>
              <span className={redactStyles['undo-chip-text']}>{undoAction.message}</span>
              {undoAction.extra && (
                <button type="button" className={`${redactStyles['undo-chip-btn']} ${barStyles['chip-hit']}`} onClick={undoAction.extra.onSelect}>{undoAction.extra.label}</button>
              )}
              <button type="button" className={`${redactStyles['undo-chip-btn']} ${barStyles['chip-hit']}`} onClick={onUndoAction}>{t.undo}</button>
            </span>
          ) : (statusMessage ?? undefined)}
        />
      }
    >
      <div className={`${styles.toolbar} ${barStyles.bar}`} role="toolbar" aria-label={t.toolbarLabel} dir={editorText.dir} data-editor-toolbar data-finish="strip" data-labels="stack">
        {withBrushMenu('blur', armableTool('blur', BlurToolIcon))}
        {armableTool('blackout', BlackoutToolIcon)}
        {withBrushMenu('whiteout', armableTool('whiteout', WhiteoutIcon))}
        {!picture && armableTool('delete', EraserIcon)}

        {/* RED-02: Find is an action, not a tool to arm - it opens a row of
            its own under these buttons and never draws on a page. */}
        {onToggleFind && !picture && (
          <button
            type="button"
            className={styles.button}
            onClick={onToggleFind}
            aria-pressed={findOpen}
            title={t.findTitle}
            data-redact-find-toggle data-group-start
          >
            <Search size={18} aria-hidden="true" />
            <span className={styles.label}>{t.find}</span>
          </button>
        )}

        {/* RED-31: hold to see what is under every box; release covers it again. */}
        {onPeekChange && (
          <PeekButton className={styles.button} active={peeking} onChange={onPeekChange} title={t.peekTitle} data-redact-peek>
            <Eye size={18} aria-hidden="true" />
            <span className={styles.label}>{t.peek}</span>
          </PeekButton>
        )}

        {/* Undo and Redo are the whole history model, one tap each, plus the
            keyboard shortcuts (src/lib/history/useHistoryShortcuts.js). A
            third "History" control used to sit beside them and open a
            change-history dialog whose checklist could revert an arbitrary
            set; it was removed because a real Undo/Redo pair makes the
            timeline redundant and its selective revert fought linear redo. Do
            not bring it back. Folding undo and redo into one button is what
            once left a phone unable to redo at all - keep them as two. */}
        <UndoRedoButtons onUndo={onUndo} onRedo={onRedo} canUndo={actionHistory.length > 0} canRedo={canRedo} iconOnly groupStart labels={{ undoTitle: editorText.undoButton, undoButton: editorText.undoButton, redoTitle: editorText.redoButton, redoButton: editorText.redoButton }} />

        {/* The two that are about the whole file, apart from Undo and Redo, which are about one step (Shlomi, 2026-12-31).
            Never beside Download: it empties the work. It asks first. */}
        <button type="button" className={styles.button} onClick={onClear} disabled={exporting} title={t.clearFile.title} data-clear-file data-group-start>
          <Trash2 size={17} aria-hidden="true" />
          <span className={styles.label}>{t.clearFile.button}</span>
        </button>

        {/* The united file action, in the exact slot Start over used to hold.
            Both meant "I want a different file"; this one says it once. */}
        <button
          type="button"
          className={styles.button} data-replace
          onClick={requestReplace}
          title={shellText.replaceTitle}
          aria-label={shellText.replaceLabel}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
            <path d={FILE_ACTIONS.replace.icon} />
          </svg>
          <span className={styles.label}>{shellText.replaceShort}</span>
        </button>

        <FullscreenButton isFullscreen={isFullscreen} toggleFullscreen={toggleFullscreen} label={editorText.viewFullscreen} exitLabel={editorText.viewExitFullscreen} />

        <EditorExportActions
          variant="toolbar" lang={editorText.lang} dir={editorText.dir} keepDownloadOnPhone
          canShare={canSharePdf} shareReady={shareReady}
          disabled={elementsCount === 0 || exporting}
          onDownload={handleDownloadPdf}
          confirmed={downloadConfirmed} downloadMenu={downloadMenu}
          {...placesLeftBadge(output.left?.count, t)}
          onPrepareShare={handlePrepareShare} onShare={handleSharePdf} shareLabel={editorText.shareButton} downloadLabel={editorText.downloadButton} confirmedLabel={t.downloadSaved}
          {...exportTitles(words, elementsCount === 0, shareReady)}
        />

      </div>
      {hungBrushRow}
      {findBar}
      {!hungBrushRow && doneStrip}
    </ToolShell>
  );
}
