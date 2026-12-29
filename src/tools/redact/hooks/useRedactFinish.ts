import { useSaveToDrive } from '#shell/pageWorkspace/useSaveToDrive.ts';
import { useTaken } from '#shell/RatingPrompt.tsx';
import { finishPhaseOf, type RedactState } from '../state/redactState.ts';
import { isBusy, type FinishFacts, type FinishPhase } from '../lib/finishState.ts';
import { copyOf, isSaving } from '../lib/saveStep.ts';
import { pictureTypeOf } from '../lib/pictureType.ts';
import useFinishStrip from './useFinishStrip.ts';
import type { RedactDetails } from './useRedactDetails.ts';

/** RED-36: everything the finish row and the status line say, from state that already exists. */
export default function useRedactFinish({ state, handleDownloadPdf, buildForDrive, outputFileName, savedCheck, held }: {
  state: RedactState;
  outputFileName: string;
  handleDownloadPdf: () => void;
  savedCheck: Pick<RedactDetails['savedCheck'], 'state'>;
  held: RedactDetails['held'];
  buildForDrive: () => Promise<{ blob: Blob; fileName: string } | 'stopped' | null>;
}) {
  const { elements } = state.edits;
  const { file, numPages } = state.document;
  const copy = copyOf(state.save);
  const finishPhase: FinishPhase = finishPhaseOf(state);
  const { status } = savedCheck.state;
  const finishFacts: FinishFacts = {
    // Words left somewhere are a question over a page that is ready to save (useSaveAsk.ts), not a copy held back.
    phase: finishPhase === 'held' && !held?.wrong ? 'ready' : finishPhase,
    fileName: copy?.name ?? (file ? outputFileName : ''),
    pageCount: numPages,
    boxCount: elements.filter((el) => el.type !== 'delete').length,
    deletionCount: elements.filter((el) => el.type === 'delete').length,
    fileSize: copy?.blob.size ?? null,
    picture: pictureTypeOf(file) !== null,
    cleaned: copy?.cleaned,
    waitsFor: state.save.at === 'saved' ? state.save.waitsFor : undefined,
    attachedFile: savedCheck.state.status === 'done' && savedCheck.state.outcome.traces.saved.attachments.length > 0,
    unread: savedCheck.state.status === 'done' ? savedCheck.state.outcome.unread : null,
    unchecked: status === 'failed' || status === 'updated' ? status : undefined,
  };

  const finishStrip = useFinishStrip(finishPhase, state.edits.documentRevision);
  const { showStrip, downloadConfirmed, closeStrip, startedInToolbar } = finishStrip;
  const handleToolbarDownload = () => {
    finishStrip.startToolbarSave();
    handleDownloadPdf();
  };
  const taken = useTaken();
  const drive = useSaveToDrive({ tool: 'redact', build: buildForDrive, generation: state.edits.documentRevision, ready: elements.length > 0 && !isSaving(state.save) && finishPhase !== 'held' });

  // The closing question is about the file just taken: whoever goes on covering is asked after the next one.
  const askHow = taken !== null && finishPhase === 'saved' && !finishFacts.waitsFor;

  // The save's bar hangs where its result will: under the toolbar, for a save started there.
  const showSaving = isBusy(finishFacts) && finishStrip.underToolbar;

  return { drive, finishFacts, showSaving, startedInToolbar, showStrip, downloadConfirmed, closeStrip, followFix: finishStrip.followFix, handleToolbarDownload, taken, askHow };
}

export type RedactFinishState = ReturnType<typeof useRedactFinish>;
