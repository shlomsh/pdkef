import type { ComponentChildren } from 'preact';
import type { RedactState } from '../state/redactState.ts';
import type { RedactFinishState } from '../hooks/useRedactFinish.ts';
import type { RedactDetails } from '../hooks/useRedactDetails.ts';
import type useRedactExport from '../hooks/useRedactExport.ts';
import { changesPieces, detailsSummary } from '../lib/details/describeDetails.ts';
import { DetailsFooter } from './details/DetailsFooter.tsx';
import RedactPicturesDialog from './RedactPicturesDialog.tsx';
import useExportProgress from '../hooks/useExportProgress.ts';
import RedactFinish from './RedactFinish.tsx';
import SavedFileCheck from './SavedFileCheck.tsx';
import type { PlacesLeft } from '../hooks/usePlacesLeft.ts';
import ErrorMessage from '#shell/ErrorMessage.tsx';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';

/** Under the pages: the document details footer and the one finish row with the export error and saved-file check. */
export default function RedactFinishRegion({ state, exp, finish, details, hold = null, rating, left = null }: {
  state: RedactState;
  exp: ReturnType<typeof useRedactExport>;
  finish: RedactFinishState;
  details: RedactDetails;
  /** PDK-179: the copy the check held back (RedactHold's HeldCopy), or null. */
  hold?: ComponentChildren;
  rating: ComponentChildren;
  /** PDK-186: places with the same words still undecided (usePlacesLeft). */
  left?: PlacesLeft | null;
}) {
  const t = useRedactMessages();
  const { rows, savedCheck } = details;
  const { errorDetail } = state.document;
  // PDK-171: the percent lives outside the reducer; only this region re-renders on it.
  const facts = { ...finish.finishFacts, progress: useExportProgress(exp.progress) };
  return (
    <>
      <DetailsFooter summary={detailsSummary(rows, state.edits.details, t)} onReview={details.openDetails} reading={details.traces === null} unavailable={state.document.picturesOnly} />

      {/* RED-36: the one finish row - what will be saved, Download (with
          its progress while saving), what was saved, then Compress it and
          Sign it. The export error and the saved-file check sit under it,
          where the result is. */}
      <RedactFinish
        facts={facts}
        canShare={exp.canSharePdf}
        shareReady={exp.shareReady}
        onDownload={exp.handleDownloadPdf}
        onPrepareShare={() => exp.handleSavePdf('share')}
        onShare={exp.handleSharePdf}
        onHandoff={(tool) => { void exp.requestHandoff(tool); /* reason: requestHandoff catches its own failure and shows the hand-off error */ }}
        handoffBusy={exp.handoffBusy}
        handoffFailed={state.finish.handoffFailed}
        picture={exp.picture}
        rating={rating}
        hold={hold}
        left={left}
      >
        {/* Export error - recoverable, so it renders alongside the still-mounted
            workspace instead of replacing it (see handleSavePdf's catch). */}
        {errorDetail && (
          <ErrorMessage title={t.downloadStopped} fullWidth>
            {errorDetail}
          </ErrorMessage>
        )}
        <SavedFileCheck state={savedCheck.state} onSearch={savedCheck.search} onCover={details.coverFromCheck} onRemove={details.removeFromCheck} removing={state.finish.removing} note={state.finish.removedNote} detailsChanged={changesPieces(rows, state.edits.details, t)} detailsSurvived={savedCheck.detailsSurvived} onReviewDetails={details.openDetails} sectionRef={finish.checkRef} />
      </RedactFinish>
      <RedactPicturesDialog open={state.finish.picturesOffer !== null} onConfirm={exp.acceptPictures} onCancel={exp.declinePictures} />
    </>
  );
}
