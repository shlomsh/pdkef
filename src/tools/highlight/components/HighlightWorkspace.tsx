import type { ComponentChildren } from 'preact';
import { useCallback } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import StillOpenNote from '#editor-ui/StillOpenNote.tsx';
import ReadingCapsule from './capsule/ReadingCapsule.tsx';
import workspaceStyles from '#editor-ui/Workspace.module.css';
import type { useHighlightMarks } from '../hooks/useHighlightMarks.ts';
import type { WorkspaceZoom } from '../hooks/useWorkspaceZoom.ts';
import { useHighlightEditorMessages, useHighlightMessages, useHighlightShellMessages } from '../state/highlightMessagesContext.tsx';
import ZoomMenu from './ZoomMenu.tsx';
import HighlightPage from './HighlightPage.tsx';
import MarkerButton from './MarkerButton.tsx';
import PageHandle from './PageHandle.tsx';
import PhoneNotes from './PhoneNotes.tsx';
import type { useSaveToDrive } from '#shell/pageWorkspace/useSaveToDrive.ts';
import { useToolShell } from '#shell/ToolShell.tsx';
import PrintMenu from './PrintMenu.tsx';
import TileRow from './TileRow.tsx';
import type { useHighlightComments } from '../hooks/useHighlightComments.ts';
import type { HighlightAction } from '../lib/marks/highlightState.ts';
import { clearPageActions, rotatePageAction } from '../lib/marks/pageEditActions.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { NOTES_W } from '../lib/zoom/fit.ts';
import { markOf } from '../lib/marker/markEdit.ts';
import type { HighlightElement } from '#editor/model/editorModel.ts';
import { useMarkerArming } from '../hooks/useMarkerArming.ts';
import { useMarkPanel } from '../hooks/useMarkPanel.ts';
import type { Marker } from '../lib/marker/markerState.ts';
import { useScrollDeltas } from '../hooks/useScrollDeltas.ts';
import { usePageWindow } from '../hooks/usePageWindow.ts';
import { useWorkspacePrint } from '../hooks/useWorkspacePrint.ts';
import UndoChip from '#shell/UndoChip.tsx';
import { markCommands } from '../lib/marks/markCommands.ts';
import { withPhoneWriting } from '../lib/notes/phoneWriting.ts';
import { activeAfterPick } from '../lib/notes/notePane.ts';
import type { useHighlightShare } from '../hooks/useHighlightShare.ts';
import styles from './HighlightWorkspace.module.css';

/** What Share needs from useHighlightShare. */
type ShareProps = ReturnType<typeof useHighlightShare>;

interface HighlightWorkspaceProps {
  pdfDocument: PDFDocumentProxy;
  /** Why the file picked to replace this one did not open. */
  stillOpenLine?: string | null;
  numPages: number;
  /** The most memory drawn pages may take, in bytes (usePageLimit.ts). */
  pageLimit: number;
  /** The open file's size, for the report of a drawing that stalls. */
  fileSize?: number;
  fileName: string;
  zoom: WorkspaceZoom;
  marks: ReturnType<typeof useHighlightMarks>;
  /** Undo and redo through the notes room, so a note coming or going keeps its line in place. */
  undo(): void;
  redo(): void;
  /** Sign's comments view over these marks (R27 to R29); its container is this workspace. */
  comments: ReturnType<typeof useHighlightComments>;
  /** The marks' dispatch, as the notes room wraps it: opening the first card makes room in the same event. */
  dispatch: (action: HighlightAction) => void;
  setAnnouncement(message: string): void;
  onDownload(): void;
  /** The last Download made nothing. */
  downloadFailed?: boolean;
  /** Why, where we know it. */
  downloadFailure?: string | null;
  /** The saved file's name while the done strip stands (normal view only), else null. */
  doneName?: string | null;
  onCloseDone?(): void;
  drive?: ReturnType<typeof useSaveToDrive>;
  shareProps?: ShareProps;
  /** The card that floats over page 1 (PE-07); nothing moves when it appears. Full screen has no room for it. */
  offer?: ComponentChildren;
  /** The card that asks for feedback. It stands in the workspace, as full screen shows nothing outside it. */
  feedback?: ComponentChildren;
  workspaceRef: { current: HTMLDivElement | null };
  columnRef: { current: HTMLDivElement | null };
  fullscreen: boolean;
  /** The pseudo full screen stands in for fullscreen: iPhone Safari has none, and a wheel or a refused request gets none. */
  pseudoFullscreen: boolean;
  /** Full screen has been on since the tool opened: the tile row then fades back in as full screen goes (READ-29). */
  fullscreenSeen?: boolean;
  onToggleFullscreen(): void;
}

/** The page column: the card at its own width, or in full screen a board the reader pans and zooms. */
export default function HighlightWorkspace({ pdfDocument, stillOpenLine = null, numPages, pageLimit, fileSize, fileName, zoom, marks, undo, redo, comments, dispatch, setAnnouncement, onDownload, downloadFailed, downloadFailure, doneName, onCloseDone, drive, shareProps, workspaceRef, columnRef, fullscreen, pseudoFullscreen, fullscreenSeen = false, onToggleFullscreen, offer, feedback }: HighlightWorkspaceProps) {
  const t = useHighlightMessages();
  const editorT = useHighlightEditorMessages();
  const shellT = useHighlightShellMessages();
  const { pageRefs, currentPage, drawing, wrapperRef } = usePageWindow({ pdfDocument, zoom, limit: pageLimit, bytes: fileSize, numPages, workspaceRef, fullscreen });
  const { scrollEvents, pagePressEvents } = useScrollDeltas(workspaceRef, fullscreen);

  // The comments view measures the workspace's width to choose the margin rail or the bottom note pane.
  const commentsContainer = comments.containerRef;
  const setWorkspace = useCallback((node: HTMLDivElement | null) => {
    workspaceRef.current = node;
    commentsContainer(node);
  }, [workspaceRef, commentsContainer]);
  // R29: the column grows by the notes column while the rail shows; it scales with the page only in full screen (chrome).
  const notesW = comments.showRail ? NOTES_W * zoom.chrome : 0;

  const widest = zoom.pages.reduce((w, p) => Math.max(w, p.width), 0);
  const columnW = widest * zoom.zoom + notesW;
  const menu = (onOpenChange?: (open: boolean) => void) => (
    <ZoomMenu
      zoom={zoom.zoom} setting={zoom.setting} labels={t} onOpenChange={onOpenChange}
      onSetting={(mode) => zoom.apply(mode)} onStep={(dir) => zoom.step(dir)} onActual={() => zoom.actual()}
    />
  );
  // R15: in full screen, More holds Replace, the shell's own action (it asks before it costs anything, then opens the picker).
  const { requestReplace, messages: shellMessages = shellT } = useToolShell();
  const moreItems = [{ label: shellMessages.replaceLabel, onSelect: requestReplace }];
  const print = useWorkspacePrint({ pdfDocument, elements: marks.state.elements, pageTurns: marks.pageTurns, workspaceRef, printLabel: t.capsule.print });
  const { withComments, printNow, menu: printMenu } = print;
  // One menu at a time: it belongs to the row or to the capsule, so changing view puts it away.
  const toggleView = () => { print.setOpen(false); onToggleFullscreen(); };
  const touch = useMarkerArming();
  // A tapped highlight: the Marker panel shows and edits its look until the panel is dismissed.
  const elements = marks.state.elements;
  const panel = useMarkPanel(elements, workspaceRef);
  // READ-13: the open mark wears the pencil outline, and the other marks step back while one is open.
  // READ-24: Delete offers its Undo, where the row stood on a fine pointer, at the foot of the screen on touch.
  const { openMarks, removal } = panel;
  const pickMark = (id: string) => {
    panel.pick(id);
    const next = activeAfterPick(elements, marks.state.activeElementId, id);
    if (next !== marks.state.activeElementId) dispatch({ type: 'SET_ACTIVE_ELEMENT_ID', payload: next });
  };
  const picked = panel.markId ? elements.find((el) => el.id === panel.markId) as HighlightElement | undefined : undefined;
  const commands = withPhoneWriting(markCommands({ elements, dispatch, logAction: marks.logAction, rearm: marks.rearm, setAnnouncement, messages: editorT }), elements, comments);
  const mark = picked && pickedMark(picked, commands, () => removal.show(null), panel.release);

  return (
    <>
    {/* Stays mounted in full screen, hidden: the page's restore veil lifts only while a [data-tool-shell] exists. Once full screen has
        been on, the row fades back in as it shows again (READ-29); on the tool's first showing it does not. */}
    <div hidden={fullscreen} style={fullscreen ? undefined : { display: 'contents' }} class={styles.site} data-fullscreen-site data-fullscreen-returned={fullscreenSeen || undefined}>
      <TileRow
        marks={marks} undo={undo} redo={redo} touch={touch} mark={fullscreen ? undefined : mark} printMenu={{ ...printMenu, open: printMenu.open && !fullscreen }} withComments={withComments}
        onPrintOpenChange={print.setOpen} onToggleView={toggleView} onDownload={onDownload} downloadFailed={downloadFailed} downloadFailure={downloadFailure} doneName={doneName} onCloseDone={onCloseDone} drive={drive} shareProps={shareProps}
      />
      <StillOpenNote line={stillOpenLine} />
    </div>
    <div
      className={`${workspaceStyles.workspace} ${styles.workspace}${pseudoFullscreen ? ` ${workspaceStyles['pseudo-fullscreen']}` : ''}`}
      ref={setWorkspace} role="region" aria-label={fileName} data-workspace data-mark-open={openMarks.openId ? '' : undefined} data-fullscreen={fullscreen || undefined} data-pseudo-fullscreen={pseudoFullscreen || undefined}
    >
      {fullscreen && (
        <div class={styles.floating}>
          <ReadingCapsule
            fileName={fileName} page={currentPage} pageCount={numPages}
            onJumpToPage={(n) => pageRefs.current[n - 1]?.scrollIntoView()}
            zoomSlot={menu}
            markerSlot={(onOpenChange) => <MarkerButton marker={marks.marker} armed={touch.armed} onTap={touch.arm} onDisarm={touch.disarm} mark={mark} onOpenChange={onOpenChange} />}
            onUndo={undo} onRedo={redo} canUndo={marks.canUndo} canRedo={marks.canRedo}
            onPrint={withComments ? print.openUnderButton : printNow}
            onDownload={onDownload} moreItems={moreItems} onExit={toggleView}
            scrollEvents={scrollEvents} pagePressEvents={pagePressEvents} labels={t.capsule}
          />
        </div>
      )}
      {fullscreen && <PrintMenu {...printMenu} />}
      <PageHandle pageRefs={pageRefs} numPages={zoom.pages.length} workspaceRef={workspaceRef} fullscreen={fullscreen} elements={elements} />
      {print.sheets}
      <div className={fullscreen ? `${styles.board} ${styles.fullscreenBoard}` : styles.board} data-fullscreen-part="board" style={{ width: `${fullscreen ? zoom.board.boardWidth : columnW}px` }}>
      <div
        className={styles.column} ref={columnRef} data-page-column
        style={{ width: `${columnW}px`, marginLeft: `${zoom.board.slack}px`, ...(zoom.chrome !== 1 ? { '--chrome': zoom.chrome } : {}) }}
        onPointerDown={() => pagePressEvents.emit()}
      >
        {!fullscreen && offer}
        {zoom.pages.map((box, i) => (
          <HighlightPage
            key={i} pdfDocument={pdfDocument} pageIndex={i} widthPx={box.width * zoom.zoom}
            elements={marks.state.elements} marker={marks.marker} rearm={marks.rearm} dispatch={dispatch} logAction={marks.logAction}
            setAnnouncement={setAnnouncement} armed={touch.armed} pickedId={panel.markId} openMarks={openMarks} onPickMark={pickMark} cardRef={(el) => { pageRefs.current[i] = el; }} wrapperRef={wrapperRef(i)} drawing={drawing} chrome={zoom.chrome} rail={comments.rail(i, (box.height * zoom.zoom) / zoom.chrome)}
            pageTurns={marks.pageTurns} onComment={commands.comment} onRemoved={removal.show} onRotate={(geometry) => { dispatch(rotatePageAction(i, geometry, editorT)); recordAction('rotate'); }}
            onClear={() => { const actions = clearPageActions(marks.state.elements, i, editorT); actions.forEach((a) => dispatch(a)); if (actions.length) recordAction('delete_mark'); }}
          />
        ))}
      </div>
      </div>
      {removal.removed && <UndoChip message={t.markRemoved} undoLabel={t.capsule.undo} onUndo={undo} style={chipAt(removal.removed.at)} />}
      <PhoneNotes wide={comments.wide} elements={marks.state.elements} activeElementId={marks.state.activeElementId} messages={editorT} labels={t.notes} writer={comments.writer} onEdit={commands.editNote} onRewrite={commands.rewrite}
          onSelect={(id) => dispatch({ type: 'SET_ACTIVE_ELEMENT_ID', payload: id })} {...comments.actions} onUndo={undo} onReturnFocus={comments.returnFocus} />
      {feedback}
    </div>
    </>
  );
}

/** What the panel shows and does for the picked mark. */
const pickedMark = (picked: HighlightElement, commands: ReturnType<typeof markCommands>, onRemoved: () => void, onRelease: () => void) => ({
  id: picked.id, look: markOf(picked), onChange: (change: Partial<Marker>) => commands.change(picked, change),
  onComment: () => commands.comment(picked), onDelete: () => { commands.remove(picked); onRemoved(); }, onRelease,
});

/** The chip stands where the row stood, or keeps its own place at the foot of the screen. */
const chipAt = (at: { x: number; y: number } | null) => (at ? { left: `${at.x}px`, top: `${at.y}px`, right: 'auto', bottom: 'auto' } : undefined);
