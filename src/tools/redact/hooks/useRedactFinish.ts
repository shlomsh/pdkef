import { useSaveToDrive } from '#shell/pageWorkspace/useSaveToDrive.ts';
import { useTaken } from '#shell/RatingPrompt.tsx';
import { finishPhaseOf, type RedactState } from '../state/redactState.ts';
import type { FinishFacts, FinishPhase } from '../lib/finishState.ts';
import { copyOf, isSaving } from '../lib/saveStep.ts';
import { pictureTypeOf } from '../lib/pictureType.ts';
import useFinishStrip from './useFinishStrip.ts';
import type { RedactDetails } from './useRedactDetails.ts';

/** PDK-171: the facts state knows; the live percent is added by the two places that show it (useExportProgress). */
type StaticFinishFacts = Omit<FinishFacts, 'progress'>;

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
  const finishFacts: StaticFinishFacts = {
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
  const { showStrip, downloadConfirmed, closeStrip } = finishStrip;
  const handleToolbarDownload = () => {
    finishStrip.startToolbarSave();
    handleDownloadPdf();
  };
  const taken = useTaken();
  const drive = useSaveToDrive({ tool: 'redact', build: buildForDrive, generation: state.edits.documentRevision, ready: elements.length > 0 && !isSaving(state.save) && finishPhase !== 'held' });

  // The closing question is about the file just taken: whoever goes on covering is asked after the next one.
  const askHow = taken !== null && finishPhase === 'saved' && !finishFacts.waitsFor;

  return { drive, finishFacts, showStrip, downloadConfirmed, closeStrip, followFix: finishStrip.followFix, handleToolbarDownload, taken, askHow };
}

export type RedactFinishState = ReturnType<typeof useRedactFinish>;
