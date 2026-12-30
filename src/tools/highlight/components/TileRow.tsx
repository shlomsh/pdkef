import type { ComponentProps } from 'preact';
import UndoRedoButtons from '#editor-ui/UndoRedoButtons.tsx';
import EditorExportActions from '#editor-ui/EditorExportActions.tsx';
import FeedbackButton from '#editor-ui/FeedbackButton.tsx';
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
import FullscreenChip from './FullscreenChip.tsx';
import PrintMenu, { PrintDropdown } from './PrintMenu.tsx';
import styles from './HighlightWorkspace.module.css';

/** What Share needs from useHighlightShare. */
type ShareProps = ReturnType<typeof useHighlightShare>;

/** Outside full screen: the editor card Sign and Redact show, with Highlight's tiles in Sign's grammar. */
export default function TileRow({ marks, undo, redo, touch, mark, printMenu, withComments, onPrintOpenChange, onToggleView, onDownload, downloadFailed, downloadFailure, doneName, onCloseDone, drive, shareProps }: {
  marks: ReturnType<typeof useHighlightMarks>;
  undo(): void;
  redo(): void;
  touch: ReturnType<typeof useMarkerArming>;
  mark: ComponentProps<typeof MarkerButton>['mark'];
  printMenu: ComponentProps<typeof PrintMenu>;
  withComments: boolean;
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
      aside={<FullscreenChip onToggle={onToggleView} labels={t.fullscreen} />}
    >
      <div className={`${toolbarStyles.toolbar} ${styles.toolRow}`} role="toolbar" aria-label={t.toolbarLabel} data-editor-toolbar data-finish="tile">
        <MarkerButton marker={marks.marker} armed={touch.armed} onTap={touch.arm} onDisarm={touch.disarm} mark={mark} buttonClass={toolbarStyles.button} />
        <UndoRedoButtons
          onUndo={undo} onRedo={redo} canUndo={marks.canUndo} canRedo={marks.canRedo}
          labels={{ undoTitle: shortcuts.undo, undoButton: t.capsule.undo, redoTitle: shortcuts.redo, redoButton: t.capsule.redo }}
        />
        <FeedbackButton tool={{ name: t.feedback.name, body: t.feedback.body }} className={toolbarStyles.button} labelClassName={toolbarStyles.label} label={t.feedback.label} title={t.feedback.title} lang={editorT.lang} dir={editorT.dir} />
        <button type="button" className={toolbarStyles.button} onClick={requestReplace} title={shellMessages.replaceTitle} aria-label={shellMessages.replaceLabel}>
          <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
            <path d={FILE_ACTIONS.replace.icon} />
          </svg>
          <span className={toolbarStyles.label}>{shellMessages.replaceShort}</span>
        </button>
        <PrintDropdown open={printMenu.open} onOpenChange={onPrintOpenChange} withComments={withComments} onChoose={printMenu.onChoose} />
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
