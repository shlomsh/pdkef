import type { ComponentProps } from 'preact';
import UndoRedoButtons from '#editor-ui/UndoRedoButtons.tsx';
import EditorExportActions from '#editor-ui/EditorExportActions.tsx';
import FeedbackButton from '#editor-ui/FeedbackButton.tsx';
import FullscreenButton from '#editor-ui/FullscreenButton.tsx';
import toolbarStyles from '#editor-ui/SignToolbar.module.css';
import ErrorMessage from '#shell/ErrorMessage.tsx';
import DriveSaveMenu from '#shell/DriveSaveMenu.tsx';
import type { useSaveToDrive } from '#shell/pageWorkspace/useSaveToDrive.ts';
import ToolShell, { FILE_ACTIONS, useToolShell } from '#shell/ToolShell.tsx';
import type { useHighlightMarks } from '../hooks/useHighlightMarks.ts';
import type { useHighlightShare } from '../hooks/useHighlightShare.ts';
import { coarsePointer, type useMarkerArming } from '../hooks/useMarkerArming.ts';
import { historyShortcuts, isMacPlatform } from '../lib/marker/historyShortcuts.ts';
import { useHighlightEditorMessages, useHighlightMessages, useHighlightShellMessages } from '../state/highlightMessagesContext.tsx';
import MarkerButton from './MarkerButton.tsx';
import PenHint from './PenHint.tsx';
import DownloadDone from './DownloadDone.tsx';
import PrintMenu, { PrintDropdown } from './PrintMenu.tsx';
import styles from './HighlightWorkspace.module.css';

/** What Share needs from useHighlightShare. */
type ShareProps = ReturnType<typeof useHighlightShare>;

/**
 * Outside full screen: the editor card Sign and Redact show, in their strip and their order. The marker and its Undo and
 * Redo lead; Full screen and Replace sit past the free room, then Print, Share and Download. A phone's row has no room for
 * Print, which full screen keeps.
 */
export default function TileRow({ marks, undo, redo, touch, mark, printMenu, onPrintOpenChange, onToggleView, onDownload, downloadFailed, downloadFailure, doneName, onCloseDone, drive, shareProps }: {
  marks: ReturnType<typeof useHighlightMarks>;
  undo(): void;
  redo(): void;
  touch: ReturnType<typeof useMarkerArming>;
  mark: ComponentProps<typeof MarkerButton>['mark'];
  printMenu: ComponentProps<typeof PrintMenu>;
  onPrintOpenChange(open: boolean): void;
  onToggleView(): void;
  onDownload(): void;
  /** The last Download made nothing. */
  downloadFailed?: boolean;
  /** Why, where we know it. */
  downloadFailure?: string | null;
  doneName?: string | null;
  onCloseDone?(): void;
  drive?: ReturnType<typeof useSaveToDrive>;
  shareProps?: ShareProps;
}) {
  const t = useHighlightMessages();
  const editorT = useHighlightEditorMessages();
  const shellT = useHighlightShellMessages();
  const { requestReplace, messages: shellMessages = shellT } = useToolShell();
  const shortcuts = historyShortcuts(typeof navigator !== 'undefined' && isMacPlatform(navigator.platform));
  return (
    <ToolShell
      editor statusBeside status={touch.armed && !mark && coarsePointer() ? <PenHint marker={marks.marker} text={t.armedAction} /> : null}
      aside={<span className={styles.feedback}><FeedbackButton tool="highlight-pdf" /></span>}
    >
      <div className={`${toolbarStyles.toolbar} ${styles.toolRow}`} role="toolbar" aria-label={t.toolbarLabel} data-editor-toolbar data-finish="strip" data-labels="beside">
        <MarkerButton marker={marks.marker} armed={touch.armed} onTap={touch.arm} onDisarm={touch.disarm} mark={mark} buttonClass={toolbarStyles.button} />
        <UndoRedoButtons
          onUndo={undo} onRedo={redo} canUndo={marks.canUndo} canRedo={marks.canRedo} iconOnly groupStart
          labels={{ undoTitle: shortcuts.undo, undoButton: t.capsule.undo, redoTitle: shortcuts.redo, redoButton: t.capsule.redo }}
        />
        <FullscreenButton isFullscreen={false} toggleFullscreen={onToggleView} label={t.fullscreen.short} title={t.fullscreen.label} />
        <button type="button" className={toolbarStyles.button} data-replace onClick={requestReplace} title={shellMessages.replaceTitle} aria-label={shellMessages.replaceLabel}>
          {/* Cropped to its drawing, so the arrows are the size and weight of the icons beside them. */}
          <svg width="18" height="18" viewBox="1 1 14 14" fill="none" stroke="currentColor" stroke-width="1.46" stroke-linecap="round" stroke-linejoin="round">
            <path d={FILE_ACTIONS.replace.icon} />
          </svg>
          <span className={toolbarStyles.label}>{shellMessages.replaceShort}</span>
        </button>
        <PrintDropdown open={printMenu.open} onOpenChange={onPrintOpenChange} withComments={printMenu.withComments} onChoose={printMenu.onChoose} />
        <EditorExportActions
          variant="toolbar" canShare={!!shareProps?.canShare} shareReady={!!shareProps?.shareReady} disabled={false}
          onDownload={onDownload} onPrepareShare={() => void shareProps?.onPrepareShare()} onShare={() => void shareProps?.onShare()}
          downloadLabel={t.capsule.download} shareLabel={t.capsule.share} keepDownloadOnPhone lang={editorT.lang} dir={editorT.dir}
          downloadMenu={drive && <DriveSaveMenu drive={drive} />}
        />
      </div>
      {downloadFailed && <ErrorMessage title={t.downloadFailedTitle} fullWidth job>{downloadFailure}</ErrorMessage>}
      {doneName && <DownloadDone name={doneName} onClose={() => onCloseDone?.()} />}
    </ToolShell>
  );
}
