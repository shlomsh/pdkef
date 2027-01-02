import { useRef, useState } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import BasePdfTool from '#shell/BasePdfTool.tsx';
import ReviewWindow from '#shell/ReviewWindow.tsx';
import ErrorMessage from '#shell/ErrorMessage.tsx';
import SlowOpenCard from '#shell/SlowOpenCard.tsx';
import { editorLoadLines, englishShellMessages, type ShellMessages } from '#shell/shellMessages.ts';
import type { SignMessages } from '#editor/registry/messages.ts';
import { englishSignMessages } from '#editor/registry/signMessages.ts';
import NeedsUnlock, { type NeedsUnlockKind } from '#shell/NeedsUnlock.tsx';
import { linkInPageLanguage } from '#lib/handoff/pageLanguage.ts';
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
import { usePageOneOffer } from './hooks/usePageOneOffer.tsx';
import { useHighlightMarks } from './hooks/useHighlightMarks.ts';
import { useMarkerMemory } from './hooks/useMarker.ts';
import { useHistoryShortcuts } from '#lib/history/useHistoryShortcuts.js';
import { describeFile } from '#lib/text/format.js';
import HighlightVerb from './verb/HighlightVerb.tsx';
import VerbBand from '#shell/verb/VerbBand.tsx';
import type { PracticeOffer } from '#shell/practice/PracticeButton.tsx';
import FeedbackCard from './components/FeedbackCard.tsx';
import { highlightsMade } from './lib/marks/highlightsMade.ts';
import HighlightWorkspace from './components/HighlightWorkspace.tsx';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { useHighlightOutput } from './hooks/useHighlightOutput.ts';
import { englishHighlightMessages, type HighlightMessages } from './messages.ts';
import { HighlightMessagesProvider } from './state/highlightMessagesContext.tsx';

type Status = 'idle' | 'loading' | 'editing' | 'error';

interface PdfHighlightToolProps {
  /** The paper the empty sheet offers to try Highlight on (src/pages/highlight-pdf.astro). */
  practice?: PracticeOffer;
  messages?: Partial<HighlightMessages>;
  editorMessages?: Partial<SignMessages>;
  shellMessages?: Partial<ShellMessages>;
}

/** Merges each table over its English one, so a partial edition falls back word by word. */
export default withIslandBoundary(function PdfHighlightTool({ practice, messages, editorMessages, shellMessages }: PdfHighlightToolProps = {}) {
  const t = { ...englishHighlightMessages, ...messages };
  const shell = { ...englishShellMessages, ...shellMessages };
  const editorT = { ...englishSignMessages, ...editorMessages };
  return (
    <HighlightMessagesProvider
      messages={t}
      editorMessages={editorT}
      shellMessages={shell}
    >
      <PdfHighlightToolInner practice={practice} shellMessages={shellMessages} t={t} editorT={editorT} shell={shell} />
    </HighlightMessagesProvider>
  );
}, 'PdfHighlightTool');

function PdfHighlightToolInner({ practice, shellMessages, t, editorT, shell }: Pick<PdfHighlightToolProps, 'practice' | 'shellMessages'> & { t: HighlightMessages; editorT: SignMessages; shell: ShellMessages }) {
  const [{ file, savedWork }, setOpened] = useState<{ file: File | null; savedWork: boolean }>({ file: null, savedWork: false });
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

  const edited = marks.state.documentRevision !== (marks.state.draftBaselineRevision ?? marks.state.documentRevision);
  const session = useEditorFileSession<EditorElement>({
    tool: 'highlight-pdf',
    file,
    pdfDocument,
    status,
    setLoadStatus: setStatus,
    setAnnouncement,
    messages: {
      invalidPdf: t.invalidPdf, needsPassword: t.needsPassword, ownerRestricted: t.ownerRestricted,
      load: { ...editorLoadLines(shell), loadFailed: editorT.pdfLoadFailedGeneric, restoredTemplate: editorT.pdfRestoredTemplate, loadedTemplate: editorT.pdfLoadedTemplate },
    },
    onNeedsUnlock: setNeedsUnlock,
    prepareFile: readBackAnnotations,
    initialize: ({ file: selected, preset }) => {
      setNeedsUnlock(null);
      marks.dispatch({ type: 'LOAD_DOCUMENT', payload: { elements: preset.elements, actionHistory: preset.actionHistory, pageTurns: preset.pageTurns } });
      zoom.reset();
      markerMemory.restore(preset.details);
      setOpened({ file: selected, savedWork: !!preset.saved });
    },
    onDocument: (doc, isCurrent) => {
      if (isCurrent()) setPdfDocument(doc);
    },
    draft: {
      elements: marks.state.elements,
      actionHistory: marks.state.actionHistory,
      pageTurns: marks.pageTurns,
      details: markerMemory.details,
      isDirty: edited || markerMemory.changed,
      isElement: isEditorElement,
    },
  });

  const numPages = pdfDocument?.numPages ?? 0;
  const { parts, identityRename, done, download, downloadFailed, downloadFailure, shareProps, drive } = useHighlightOutput(file, marks.state.documentRevision, {
    bytes: () => session.editBytesRef.current, pages: numPages, elements: marks.state.elements, pageTurns: marks.pageTurns,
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

  const { pageLimit, offer, checked } = usePageOneOffer({
    pdfDocument, file, bytes: () => session.fileBytesRef.current, pages: numPages, opening: status === 'loading', savedWork, edited, hasMarks: marks.state.elements.length > 0, setAnnouncement, t,
  });

  return (
    <BasePdfTool
      hasFiles={!!file}
      onFilesAdded={session.handleFilesAdded}
      intake={{ multiple: false, accept: '.pdf,application/pdf' }}
      identity={{ file, label: file ? parts.fileName : undefined, rename: identityRename, meta: describeFile(file, numPages, null, shell) }}
      empty={{ art: <HighlightVerb />, message: t.emptyMessage, practice, band: practice && <VerbBand reaching><HighlightVerb /></VerbBand> }}
      draft={{ saveState: session.draftSaveState, checking: session.isRestoring }}
      analytics={{ tool: 'highlight-pdf' }}
      owns={{ shell: true, review: ReviewWindow }}
      shellMessages={shellMessages}
    >
      <div className="sr-only" role="status" aria-live="polite" data-scan-check={checked ?? undefined}>{announcement}</div>

      {needsUnlock && (
        <NeedsUnlock kind={needsUnlock} file={file} bytes={session.fileBytesRef.current} from="highlight-pdf" toolName="Highlight PDF" verb="highlight" messages={t.needsUnlock[needsUnlock]} />
      )}

      {!needsUnlock && status === 'editing' && pdfDocument && (
        <HighlightWorkspace
          stillOpenLine={session.stillOpenLine} pdfDocument={pdfDocument} numPages={numPages} pageLimit={pageLimit} fileSize={file?.size} fileName={file ? parts.fileName : ''} zoom={zoom}
          marks={marks} undo={undo} redo={redo} comments={comments} dispatch={room.dispatch} setAnnouncement={setAnnouncement} onDownload={handleDownload} downloadFailed={downloadFailed} downloadFailure={downloadFailure} doneName={done.name} onCloseDone={done.close} drive={drive} shareProps={shareProps}
          workspaceRef={workspaceRef} columnRef={columnRef} fullscreen={fullscreen} pseudoFullscreen={pseudoFullscreen} fullscreenSeen={fullscreenSeen}
          onToggleFullscreen={toggleFullscreen}
          offer={offer}
          feedback={<FeedbackCard file={file} made={highlightsMade(marks.state.actionHistory)} announce={setAnnouncement} />}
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
            <LoadErrorBody t={t} keptLine={session.keptLine} />
          </ErrorMessage>
        )
      )}
    </BasePdfTool>
  );
}

function LoadErrorBody({ t, keptLine }: { t: HighlightMessages; keptLine: string | null }) {
  return (
    <>
      {t.loadErrorLead} <a href={linkInPageLanguage('/unlock/')}>{t.loadErrorUnlock}</a> {t.loadErrorTail} {keptLine}
      <FileActions />
    </>
  );
}
