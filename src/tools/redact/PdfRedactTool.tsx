import useRedactState from './hooks/useRedactState.ts';
import BasePdfTool from '#shell/BasePdfTool.tsx';
import { withIslandBoundary } from '#lib/telemetry/IslandErrorBoundary.tsx';
import RedactVerb from './verb/RedactVerb.tsx';
import { useHoldUpdate } from '#lib/hooks/useHoldUpdate.ts';
import ErrorMessage from '#shell/ErrorMessage.tsx';
import SlowOpenCard from '#shell/SlowOpenCard.tsx';
import { englishShellMessages, type ShellMessages } from '#shell/shellMessages.ts';
import type { SignMessages } from '#editor/registry/messages.ts';
import { englishSignMessages } from '#editor/registry/signMessages.ts';
import { FileActions } from '#shell/ToolShell.tsx';
import { sendTogether } from '#lib/telemetry/analyticsSink.ts';
import DidYouKnow from './components/DidYouKnow.tsx';
import RatingPrompt from '#shell/RatingPrompt.tsx';
import ReviewWindow from '#shell/ReviewWindow.tsx';
import NeedsUnlock from '#shell/NeedsUnlock.tsx';
import VideoOffer, { type OfferedVideo } from '#shell/VideoOffer.tsx';
import LetterPicture from './components/LetterPicture.tsx';
import type { PracticeOffer } from '#shell/practice/PracticeButton.tsx';
import { DetailsSheet } from './components/details/DetailsSheet.tsx';
import RedactWorkspaceToolbar from './components/RedactWorkspaceToolbar.tsx';
import RedactPages from './components/RedactPages.tsx';
import RedactFinishRegion from './components/RedactFinishRegion.tsx';
import { HeldCopy } from './components/RedactHold.tsx';
import { SavedLead } from './components/RedactDone.tsx';
import LoadErrorBody from './components/LoadErrorBody.tsx';
import SaveNote from './components/SaveNote.tsx';
import useRedactPages from './hooks/useRedactPages.ts';
import useRedactExport from './hooks/useRedactExport.ts';
import useRedactFileSession from './hooks/useRedactFileSession.ts';
import useRedactEditor from './hooks/useRedactEditor.ts';
import StillOpenNote from '#editor-ui/StillOpenNote.tsx';
import PicturesOnlyNotice from '#editor-ui/PicturesOnlyNotice.tsx';
import useRedactDetails from './hooks/useRedactDetails.ts';
import useRedactFinish from './hooks/useRedactFinish.ts';
import useSaveAsk from './hooks/useSaveAsk.ts';
import workspaceStyles from '#editor-ui/Workspace.module.css';
import { describeFile } from '#lib/text/format.js';
import { pictureTypeOf } from './lib/pictureType.ts';
import { isSaving } from './lib/saveStep.ts';
import { englishRedactMessages, type RedactMessages } from './messages.ts';
import { RedactMessagesProvider, useRedactMessages } from './state/redactMessagesContext.tsx';

interface PdfRedactToolProps {
  messages?: Partial<RedactMessages>;
  editorMessages?: Partial<SignMessages>;
  shellMessages?: Partial<ShellMessages>;
  /** Offered to someone new, on the English page only. */
  video?: OfferedVideo;
  /** The letter the empty sheet draws and offers to open. It is in English on every edition. */
  practice?: PracticeOffer & { picture: string; alt: string };
  /** The page can show the `device` first screen (site-lib/firstScreenTest.ts): the logo on the screen it draws round the letter. */
  deviceLogo?: { src: string; name: string };
}

/** Merges each table over its English one, so a partial edition falls back word by word. */
export default withIslandBoundary(function PdfRedactTool({ messages, editorMessages, shellMessages, video, practice, deviceLogo }: PdfRedactToolProps = {}) {
  return (
    <RedactMessagesProvider
      messages={{ ...englishRedactMessages, ...messages }}
      editorMessages={{ ...englishSignMessages, ...editorMessages }}
      shellMessages={{ ...englishShellMessages, ...shellMessages }}
    >
      <PdfRedactToolInner shellMessages={shellMessages} video={video} practice={practice} deviceLogo={deviceLogo} />
    </RedactMessagesProvider>
  );
}, 'PdfRedactTool');

function PdfRedactToolInner({ shellMessages, video, practice, deviceLogo }: Pick<PdfRedactToolProps, 'shellMessages' | 'video' | 'practice' | 'deviceLogo'>) {
  const t = useRedactMessages();
  const shell: ShellMessages = { ...englishShellMessages, ...shellMessages };
  // SNG-08: the island's state lives in redactState.ts; the preferences it
  // starts from are read once, here.
  const { state, dispatch, log } = useRedactState();
  const { announcement, isPseudoFullscreen } = state.view;
  const { file, numPages, pdfDocument, status } = state.document;
  const setAnnouncement = (message: string) => dispatch({ type: 'ANNOUNCED', message });
  const saving = isSaving(state.save);
  useHoldUpdate(saving);

  const pages = useRedactPages({ state, dispatch });
  const { workspaceRef, needsUnlock, setNeedsUnlock, isFullscreenActive, currentPage } = pages;

  const exp = useRedactExport({
    state, dispatch, setAnnouncement, setNeedsUnlock, getFileBytes: () => fileBytesRef.current, pageLimit: pages.pageLimit, outOfMemory: shell.outOfMemory,
  });

  const { handleFilesAdded, fileBytesRef, draftSaveState, isRestoring, loadFailureLine, stillOpenLine, keptLine, slowOpen, reloadToRetry, onRead, version } = useRedactFileSession({
    state, dispatch, setAnnouncement, setNeedsUnlock,
    resetForNewFile: () => editor.resetForNewFile(), shellLines: shell, log,
  });

  // RED-77: a picture's bytes are not a PDF, so the Delete and Find machinery gets none.
  const isPicture = pictureTypeOf(file) !== null;
  const textBytes = isPicture ? null : fileBytesRef.current;
  const editor = useRedactEditor({ state, dispatch, setAnnouncement, fileBytes: textBytes, pages, onRead });
  const { arming, editing, findKit, places, placesLeft: { left, uncounted } } = editor;
  const details = useRedactDetails({
    state, dispatch, setAnnouncement, fileBytes: textBytes, findKit, deleteTool: editing.deleteTool, uncounted, handleSavePdf: exp.handleSavePdf,
    checkGate: exp.checkGate, makeChecked: exp.makeChecked,
  });
  const finish = useRedactFinish({ state, handleDownloadPdf: exp.handleDownloadPdf, buildForDrive: exp.buildForDrive, outputFileName: exp.outputFileName, savedCheck: details.savedCheck, held: details.held });
  const { ask, first } = useSaveAsk({ state, dispatch, setAnnouncement, left, exp, finish, details });
  const note = ask && <SaveNote ask={ask} />;
  // SEO-46's ask, mounted once, last in the bottom row: it opens as a dialog over the page wherever the person is.
  // PDK-186: it covers the Saved message, so after a download it says it too, under the stars.
  const lead = finish.taken === 'download' ? <SavedLead facts={finish.finishFacts} /> : undefined;
  const rating = <RatingPrompt tool="redact" downloaded={finish.askHow} lead={lead} messages={shell} review={ReviewWindow} onReview={(did) => dispatch({ type: 'NOTED', did })} />;
  // PDK-179: a copy that came out wrong, shown in the strip (toolbar Download) and in the finish row.
  const hold = details.held?.wrong && <HeldCopy held={details.held} exp={exp} fixHeld={details.fixHeld} followFix={finish.followFix} />;

  return (
    <BasePdfTool
      hasFiles={!!file}
      onFilesAdded={handleFilesAdded}
      intake={{ multiple: false, accept: '.pdf,application/pdf,.png,image/png,.jpg,.jpeg,image/jpeg' }}
      identity={{
        file,
        label: file?.name, rename: exp.identityRename,
        // RED-77: a picture is one page by nature, so its line is the size alone.
        meta: describeFile(file, isPicture ? 0 : numPages, isFullscreenActive ? currentPage : null, shell),
      }}
      empty={{ art: <RedactVerb />, message: t.emptyMessage, practice, band: practice && <LetterPicture picture={practice.picture} alt={practice.alt} deviceLogo={deviceLogo} />, action: deviceLogo && video && <VideoOffer video={video} place="start" tool="redact" /> }}
      draft={{ saveState: draftSaveState, checking: isRestoring }}
      analytics={{ tool: 'redact' }}
      owns={{ shell: true, rating: true }}
      shellMessages={shellMessages}
    >
      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>

      {/* No message for an ordinary load: pdf.js parses fast enough that one only flickered. The
          card speaks when an open takes long (PDK-144). */}
      <SlowOpenCard why={slowOpen} onReload={reloadToRetry} />

      {needsUnlock && <NeedsUnlock kind={needsUnlock} file={file} bytes={fileBytesRef.current} from="redact" toolName="Redact" verb="redact" messages={t.needsUnlock[needsUnlock]} />}

      {!needsUnlock && status === 'editing' && pdfDocument && (
        <div
          className={`${workspaceStyles.workspace}${isPseudoFullscreen ? ` ${workspaceStyles['pseudo-fullscreen']}` : ''}${saving ? ` ${workspaceStyles['is-processing']}` : ''}`}
          ref={workspaceRef}
          data-workspace
          data-processing={saving || undefined}
          data-pseudo-fullscreen={isPseudoFullscreen || undefined}
          aria-busy={saving}
          data-redact-workspace-ready={numPages > 0 && pages.pageSizesPt.length === numPages ? 'true' : 'false'}
        >
          <RedactWorkspaceToolbar
            state={state} dispatch={dispatch} setAnnouncement={setAnnouncement} pages={pages} arming={arming}
            editing={editing} findKit={findKit} exp={exp} finish={finish} video={video} hold={hold} ask={ask?.at === 'toolbar' ? note : null} first={first} left={left}
            leaving={{ version, getFileBytes: () => fileBytesRef.current, sendNow: () => sendTogether(() => log.flush(true)) }}
          />
          <StillOpenNote line={stillOpenLine} />
          <RedactPages state={state} dispatch={dispatch} pages={pages} arming={arming} editing={editing} findKit={findKit} places={places} />
          <RedactFinishRegion state={state} exp={exp} finish={finish} details={details} hold={hold} rating={rating} ask={ask?.at === 'page' ? note : null} first={first} />
        </div>
      )}

      <DidYouKnow file={file} marks={state.edits.elements.length} busy={saving || !!ask || isFullscreenActive} announce={setAnnouncement}
        onDid={(did) => (file ? dispatch({ type: 'NOTED', did }) : void log.noteWithoutFile(did)) /* reason: it catches everything itself */} />

      <DetailsSheet
        open={details.detailsOpen}
        rows={details.rows}
        edits={state.edits.details}
        onEdit={(id, edit) => dispatch({ type: 'DETAIL_EDITED', id, edit })}
        onRestore={(id) => dispatch({ type: 'DETAIL_RESTORED', id })}
        onClose={details.closeDetails}
        unavailable={state.document.picturesOnly}
      />

      <PicturesOnlyNotice
        titleId="redact-pictures-only-title"
        title={t.picturesOnlyTitle}
        body={t.picturesOnlyBody}
        continueLabel={t.picturesOnlyContinue}
        chooseLabel={t.picturesOnlyChoose}
        open={state.document.picturesOnly && !state.document.picturesOnlyAccepted && !needsUnlock}
        onContinue={() => dispatch({ type: 'PICTURES_ONLY_ACCEPTED' })}
      />

      {/* Error */}
      {status === 'error' && !needsUnlock && (
        loadFailureLine ? (
          <ErrorMessage title="" fullWidth>
            {loadFailureLine} {keptLine}
            <FileActions />
          </ErrorMessage>
        ) : (
          <ErrorMessage title={t.didntOpen} fullWidth>
            <LoadErrorBody keptLine={keptLine} />
          </ErrorMessage>
        )
      )}

    </BasePdfTool>
  );
}
