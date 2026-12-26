import { useRef, useState } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import BasePdfTool from '#shell/BasePdfTool.tsx';
import ErrorMessage from '#shell/ErrorMessage.tsx';
import SlowOpenCard from '#shell/SlowOpenCard.tsx';
import { editorLoadLines, englishShellMessages } from '#shell/shellMessages.ts';
import NeedsUnlock, { type NeedsUnlockKind } from '#shell/NeedsUnlock.tsx';
import { FileActions } from '#shell/ToolShell.tsx';
import { withIslandBoundary } from '#lib/telemetry/IslandErrorBoundary.tsx';
import { useEditorFileSession } from '#editor-ui/hooks/useEditorFileSession.ts';
import { readBackAnnotations } from '#editor/comments/readBack.ts';
import type { EditorElement } from '#editor/model/editorModel.ts';
import { isEditorElement } from '#editor/registry/draftValidation.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { useWorkspaceZoom } from './hooks/useWorkspaceZoom.ts';
import { useFullscreenMode } from './hooks/useFullscreenMode.ts';
import { useHighlightComments } from './hooks/useHighlightComments.ts';
import { useNoteRoom } from './hooks/useNoteRoom.ts';
import { useOpenScanOffer } from './hooks/useScanOffer.ts';
import ScanOffer from './components/ScanOffer.tsx';
import { useHighlightMarks } from './hooks/useHighlightMarks.ts';
import { useMarkerMemory } from './hooks/useMarker.ts';
import { useHistoryShortcuts } from '#lib/history/useHistoryShortcuts.js';
import { describeFile } from '#lib/text/format.js';
import HighlightVerb from './verb/HighlightVerb.tsx';
import VerbBand from '#shell/verb/VerbBand.tsx';
import type { PracticeOffer } from '#shell/practice/PracticeButton.tsx';
import { practiceSheet } from '#shell/practice/practiceSheet.tsx';
import HighlightWorkspace from './components/HighlightWorkspace.tsx';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { useHighlightOutput } from './hooks/useHighlightOutput.ts';
import { englishHighlightMessages as t } from './messages.ts';

type Status = 'idle' | 'loading' | 'editing' | 'error';

export default withIslandBoundary(function PdfHighlightTool({ practice }: {
  /** The paper the empty sheet offers to try Highlight on (src/pages/highlight-pdf.astro). */
  practice?: PracticeOffer;
} = {}) {
  const [file, setFile] = useState<File | null>(null);
  const [pdfDocument, setPdfDocument] = useState<PDFDocumentProxy | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [announcement, setAnnouncement] = useState('');
  const [needsUnlock, setNeedsUnlock] = useState<NeedsUnlockKind | null>(null);

  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const columnRef = useRef<HTMLDivElement | null>(null);
  const { fullscreen, pseudoFullscreen, fullscreenSeen, toggleFullscreen } = useFullscreenMode(workspaceRef);
  const marks = useHighlightMarks();
  // R28: the first note makes room for the notes column in the event that opens its card, so the dispatches that
  // open and close cards go through here. Zoom and the comments view are created below and read when it runs.
  const room = useNoteRoom({ state: marks.state, dispatch: marks.dispatch, columnRef, makeRoom: (noted, point) => zoom.makeRoom(noted, point), isWide: () => comments.sheet === null });
  const comments = useHighlightComments({ state: marks.state, dispatch: room.dispatch, logAction: marks.logAction, announce: setAnnouncement });
  const zoom = useWorkspaceZoom({ pdfDocument, workspaceRef, columnRef, fullscreen, noted: comments.showRail, pageTurns: marks.pageTurns });
  const markerMemory = useMarkerMemory({ marker: marks.marker, rearm: marks.rearm });
  // Undo and redo can bring the first note back or take the last one away, so they go through the room too.
  const undo = () => { if (!marks.canUndo) return; room.dispatch({ type: 'UNDO' }); recordAction('undo'); };
  const redo = () => { if (!marks.canRedo) return; room.dispatch({ type: 'REDO' }); recordAction('redo'); };
  const editing = status === 'editing';
  useHistoryShortcuts(editing ? undo : undefined, editing ? redo : undefined);

  const session = useEditorFileSession<EditorElement>({
    tool: 'highlight-pdf',
    file,
    pdfDocument,
    status,
    setLoadStatus: setStatus,
    setAnnouncement,
    messages: { invalidPdf: t.invalidPdf, needsPassword: t.needsPassword, ownerRestricted: t.ownerRestricted, load: editorLoadLines(englishShellMessages) },
    onNeedsUnlock: setNeedsUnlock,
    prepareFile: readBackAnnotations,
    initialize: ({ file: selected, preset }) => {
      setNeedsUnlock(null);
      marks.dispatch({ type: 'LOAD_DOCUMENT', payload: { elements: preset.elements, actionHistory: preset.actionHistory, pageTurns: preset.pageTurns } });
      zoom.reset();
      markerMemory.restore(preset.details);
      setFile(selected);
    },
    onDocument: (doc, isCurrent) => {
      if (isCurrent()) setPdfDocument(doc);
    },
    draft: {
      elements: marks.state.elements,
      actionHistory: marks.state.actionHistory,
      pageTurns: marks.pageTurns,
      details: markerMemory.details,
      isDirty: marks.state.documentRevision !== (marks.state.draftBaselineRevision ?? marks.state.documentRevision) || markerMemory.changed,
      isElement: isEditorElement,
    },
  });

  const numPages = pdfDocument?.numPages ?? 0;
  const { parts, identityRename, done, download, downloadFailed, downloadFailure, shareProps, drive } = useHighlightOutput(file, marks.state.documentRevision, {
    bytes: () => session.fileBytesRef.current, pages: numPages, elements: marks.state.elements, pageTurns: marks.pageTurns,
  }, setAnnouncement);

  // The revision is read before the export, so marks made while it runs retire the strip.
  const handleDownload = () => {
    const revision = marks.state.documentRevision;
    const saved = file;
    void download().then((name) => { // reason: the handler catches and reports its own failure and resolves null
      if (!name) return;
      done.record(name, saved, revision);
      setAnnouncement(formatMessage(t.downloadDone, { name }));
    });
  };

  const scanOffer = useOpenScanOffer(pdfDocument, { file, bytes: () => session.fileBytesRef.current, hasMarks: marks.state.elements.length > 0, onOffer: (verdict) => setAnnouncement(t.scanOffer[verdict].title) });

  return (
    <BasePdfTool
      hasFiles={!!file}
      onFilesAdded={session.handleFilesAdded}
      intake={{ multiple: false, accept: '.pdf,application/pdf' }}
      identity={{ file, label: file ? parts.fileName : undefined, rename: identityRename, meta: describeFile(file, numPages, null) }}
      empty={practice ? practiceSheet(practice, <VerbBand reaching><HighlightVerb /></VerbBand>, session) : { art: <HighlightVerb />, message: t.emptyMessage }}
      draft={{ saveState: session.draftSaveState, checking: session.isRestoring }}
      analytics={{ tool: 'highlight-pdf' }}
      owns={{ shell: true }}
    >
      <div className="sr-only" role="status" aria-live="polite" data-scan-check={scanOffer.checked ?? undefined}>{announcement}</div>

      {needsUnlock && (
        <NeedsUnlock kind={needsUnlock} file={file} bytes={session.fileBytesRef.current} from="highlight-pdf" toolName="Highlight PDF" verb="highlight" />
      )}

      {!needsUnlock && status === 'editing' && pdfDocument && (
        <HighlightWorkspace
          stillOpenLine={session.stillOpenLine} pdfDocument={pdfDocument} numPages={numPages} fileName={file ? parts.fileName : ''} zoom={zoom}
          marks={marks} undo={undo} redo={redo} comments={comments} dispatch={room.dispatch} setAnnouncement={setAnnouncement} onDownload={handleDownload} downloadFailed={downloadFailed} downloadFailure={downloadFailure} doneName={done.name} onCloseDone={done.close} drive={drive} shareProps={shareProps}
          workspaceRef={workspaceRef} columnRef={columnRef} fullscreen={fullscreen} pseudoFullscreen={pseudoFullscreen} fullscreenSeen={fullscreenSeen}
          onToggleFullscreen={toggleFullscreen}
          offer={scanOffer.verdict && <ScanOffer verdict={scanOffer.verdict} busy={scanOffer.busy} failed={scanOffer.failed} onStraighten={scanOffer.straighten} onKeepAsIs={scanOffer.keepAsIs} />}
        />
      )}

      <SlowOpenCard why={session.slowOpen} onReload={session.reloadToRetry} />

      {status === 'error' && !needsUnlock && (
        session.loadFailureLine ? (
          <ErrorMessage title="" fullWidth>
            {session.loadFailureLine} {session.keptLine}
            <FileActions />
          </ErrorMessage>
        ) : (
          <ErrorMessage title={t.didntOpen} fullWidth>
            <LoadErrorBody keptLine={session.keptLine} />
          </ErrorMessage>
        )
      )}
    </BasePdfTool>
  );
}, 'PdfHighlightTool');

function LoadErrorBody({ keptLine }: { keptLine: string | null }) {
  return (
    <>
      {t.loadErrorLead} <a href="/unlock/">{t.loadErrorUnlock}</a> {t.loadErrorTail} {keptLine}
      <FileActions />
    </>
  );
}
