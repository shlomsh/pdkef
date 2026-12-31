import type { ComponentChildren } from 'preact';
import type { RedactState } from '../state/redactState.ts';
import type { RedactFinishState } from '../hooks/useRedactFinish.ts';
import type { RedactDetails } from '../hooks/useRedactDetails.ts';
import type useRedactExport from '../hooks/useRedactExport.ts';
import type { RedactHandoffTarget } from '#lib/app/toolIds.ts';
import { detailsSummary } from '../lib/details/describeDetails.ts';
import { DetailsFooter } from './details/DetailsFooter.tsx';
import RedactPicturesDialog from './RedactPicturesDialog.tsx';
import RedactFinish from './RedactFinish.tsx';
import SaveProgress from './SaveProgress.tsx';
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
  /** PDK-186: where the words still are, for a save pressed here (SaveNote), or null; `first` asks it. */
  ask?: ComponentChildren;
  first: SaveAskState['first'];
}) {
  const t = useRedactMessages();
  const { rows } = details;
  const { save } = state;
  const facts = finish.finishFacts;
  /** A save pressed here shows its bar here. */
  const here = <A extends unknown[]>(save: (...args: A) => void) => (...args: A) => { finish.startedIn('page'); save(...args); };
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
        onDownload={first({ action: 'download', at: 'page' }, here(exp.handleDownloadPdf))}
        onPrepareShare={first({ action: 'share', at: 'page' }, here(() => void exp.handleSavePdf('share') /* reason: exportRedacted catches and reports its own failure */))}
        onShare={exp.handleSharePdf}
        onHandoff={first({ action: 'handoff', at: 'page' }, here((tool: RedactHandoffTarget) => void exp.requestHandoff(tool) /* reason: requestHandoff catches its own failure and shows the hand-off error */))}
        handoffBusy={exp.handoffBusy}
        handoffFailed={state.handoffFailed}
        picture={exp.picture}
        rating={rating}
        hold={hold}
        ask={ask}
        saving={!finish.showSaving && <SaveProgress progress={exp.progress} fileName={facts.fileName} />}
      >
        {/* Export error - recoverable, so it renders alongside the still-mounted
            workspace instead of replacing it (see handleSavePdf's catch). */}
        {save.at === 'failed' && save.detail && (
          <ErrorMessage title={t.downloadStopped} fullWidth job>
            {save.detail}
          </ErrorMessage>
        )}
      </RedactFinish>
      <RedactPicturesDialog open={save.at === 'pictures'} onConfirm={exp.acceptPictures} onCancel={exp.declinePictures} />
    </>
  );
}
