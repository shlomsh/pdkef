import { useEffect, useMemo, useState } from 'preact/hooks';
import { useSaveToDrive } from '#shell/pageWorkspace/useSaveToDrive.ts';
import { useDownloaded } from '#shell/RatingPrompt.tsx';
import { finishPhaseOf, type RedactState } from '../state/redactState.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import { checkResult, leftToTell } from '../lib/checkResult.ts';
import { finishCleanedText, type FinishFacts, type FinishPhase } from '../lib/finishState.ts';
import type { SeenPlaces } from '../lib/checkHold.ts';
import { pictureTypeOf } from '../lib/pictureType.ts';
import useCheckInView from './useCheckInView.ts';
import useFinishStrip from './useFinishStrip.ts';
import useTellRepeats from './useTellRepeats.ts';
import type { RedactDetails } from './useRedactDetails.ts';

/** PDK-171: the facts state knows; the live percent is added by the two places that show it (useExportProgress). */
type StaticFinishFacts = Omit<FinishFacts, 'progress'>;

/**
 * RED-36: everything the finish row and the status line say, from state that
 * already exists. A page with any box is saved as a picture; a page with only
 * deletions keeps its text (applyPageEdits.js).
 */
export default function useRedactFinish({ state, handleDownloadPdf, buildForDrive, outputFileName, repeats, savedCheck, seen, setAnnouncement }: {
  state: RedactState;
  outputFileName: string;
  handleDownloadPdf: () => void;
  repeats: RedactDetails['repeats'];
  savedCheck: Pick<RedactDetails['savedCheck'], 'state' | 'detailsSurvived'>;
  /** PDK-186: the places the note could tell about (usePlacesLeft.ts). */
  seen: SeenPlaces;
  setAnnouncement: (message: string) => void;
  buildForDrive: () => Promise<{ blob: Blob; fileName: string } | null>;
}) {
  const t = useRedactMessages();
  const { elements } = state.edits;
  const { file, numPages } = state.document;
  const { exportedForHandoff } = state.finish;
  const finishPhase: FinishPhase = finishPhaseOf(state);
  const finishFacts: StaticFinishFacts = {
    phase: finishPhase,
    fileName: exportedForHandoff?.name ?? (file ? outputFileName : ''),
    pageCount: numPages,
    picturePages: new Set(elements.filter((el) => el.type !== 'delete').map((el) => el.pageIndex)).size,
    boxCount: elements.filter((el) => el.type !== 'delete').length,
    deletionCount: elements.filter((el) => el.type === 'delete').length,
    fileSize: exportedForHandoff?.blob.size ?? null,
    picture: pictureTypeOf(file) !== null,
    cleaned: exportedForHandoff?.cleaned,
  };

  const finishStrip = useFinishStrip(finishPhase, exportedForHandoff);
  const { showStrip, downloadConfirmed, closeStrip } = finishStrip;
  // PDK-185: the check's result for the message, for the copy that is saved and no other.
  const saved = finishPhase === 'saved';
  const survived = savedCheck.detailsSurvived.length;
  const result = useMemo(() => (saved ? checkResult(savedCheck.state, survived, t) : null), [saved, savedCheck.state, survived, t]);
  const check = useCheckInView();
  useTellRepeats({ saved, cleaned: finishCleanedText(finishFacts, t), repeats, result, announcement: state.view.announcement, setAnnouncement, openStrip: finishStrip.openStrip });
  const handleToolbarDownload = () => {
    finishStrip.startToolbarSave();
    handleDownloadPdf();
  };
  // PDK-186: "How did we do?" opens over the page, so it waits while the message has something left to say. An edit
  // closes the message too, but then the person is acting on it: what comes next is the word of the next saved copy.
  const cleaned = finishFacts.cleaned !== undefined;
  const hasMore = useMemo(() => leftToTell(savedCheck.state, survived, cleaned, seen), [savedCheck.state, survived, cleaned, seen]);
  const telling = showStrip && hasMore;
  const [unread, setUnread] = useState(false);
  useEffect(() => { if (saved) setUnread(telling); }, [saved, telling]);
  const askRating = useDownloaded() && !unread;
  const drive = useSaveToDrive({ tool: 'redact', build: buildForDrive, generation: state.edits.documentRevision, ready: elements.length > 0 && finishPhase !== 'exporting' && finishPhase !== 'checking' && finishPhase !== 'held' });

  return {
    drive, finishFacts, showStrip, downloadConfirmed, closeStrip, followFix: finishStrip.followFix, handleToolbarDownload, askRating,
    result, checkRef: check.ref, checkInView: check.inView, showCheck: check.show,
  };
}

export type RedactFinishState = ReturnType<typeof useRedactFinish>;
