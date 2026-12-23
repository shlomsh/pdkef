import type { ComponentChildren } from 'preact';
import type { RedactState } from '../state/redactState.ts';
import type { RedactFinishState } from '../hooks/useRedactFinish.ts';
import type { RedactDetails } from '../hooks/useRedactDetails.ts';
import type useRedactExport from '../hooks/useRedactExport.ts';
import type { RedactHandoffTarget } from '#lib/app/toolIds.ts';
import { detailsSummary } from '../lib/details/describeDetails.ts';
import { DetailsFooter } from './details/DetailsFooter.tsx';
import RedactPicturesDialog from './RedactPicturesDialog.tsx';
import useExportProgress from '../hooks/useExportProgress.ts';
import RedactFinish from './RedactFinish.tsx';
import type { SaveAskState } from '../hooks/useSaveAsk.ts';
import ErrorMessage from '#shell/ErrorMessage.tsx';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';

/** Under the pages: the document details footer and the one finish row with the export error. */
export default function RedactFinishRegion({ state, exp, finish, details, hold = null, rating, ask = null, first }: {
  state: RedactState;
  exp: ReturnType<typeof useRedactExport>;
  finish: RedactFinishState;
  details: RedactDetails;
  /** PDK-179: the copy the check held back (RedactHold's HeldCopy), or null. */
  hold?: ComponentChildren;
  rating: ComponentChildren;
  /** PDK-186: the question before a save pressed here (SaveNote), or null; `first` asks it. */
  ask?: ComponentChildren;
  first: SaveAskState['first'];
}) {
  const t = useRedactMessages();
  const { rows } = details;
  const { errorDetail } = state.document;
  // PDK-171: the percent lives outside the reducer; only this region re-renders on it.
  const facts = { ...finish.finishFacts, progress: useExportProgress(exp.progress) };
  return (
    <>
      <DetailsFooter summary={detailsSummary(rows, state.edits.details, t)} onReview={details.openDetails} reading={details.traces === null} unavailable={state.document.picturesOnly} />

      {/* RED-36: the one finish row - what will be saved, Download (with
          its progress while saving), what was saved, then Compress it and
          Sign it. The export error sits under it. */}
      <RedactFinish
        facts={facts}
        canShare={exp.canSharePdf}
        shareReady={exp.shareReady}
        onDownload={first({ action: 'download', at: 'page' }, exp.handleDownloadPdf)}
        onPrepareShare={first({ action: 'share', at: 'page' }, () => void exp.handleSavePdf('share') /* reason: exportRedacted catches and reports its own failure */)}
        onShare={exp.handleSharePdf}
        onHandoff={first({ action: 'handoff', at: 'page' }, (tool: RedactHandoffTarget) => void exp.requestHandoff(tool) /* reason: requestHandoff catches its own failure and shows the hand-off error */)}
        handoffBusy={exp.handoffBusy}
        handoffFailed={state.finish.handoffFailed}
        picture={exp.picture}
        rating={rating}
        hold={hold}
        ask={ask}
      >
        {/* Export error - recoverable, so it renders alongside the still-mounted
            workspace instead of replacing it (see handleSavePdf's catch). */}
        {errorDetail && (
          <ErrorMessage title={t.downloadStopped} fullWidth>
            {errorDetail}
          </ErrorMessage>
        )}
      </RedactFinish>
      <RedactPicturesDialog open={state.finish.picturesOffer !== null} onConfirm={exp.acceptPictures} onCancel={exp.declinePictures} />
    </>
  );
}
