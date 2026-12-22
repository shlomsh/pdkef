import { useSaveToDrive } from '#shell/pageWorkspace/useSaveToDrive.ts';
import { useDownloaded } from '#shell/RatingPrompt.tsx';
import { finishPhaseOf, type RedactState } from '../state/redactState.ts';
import type { FinishFacts, FinishPhase } from '../lib/finishState.ts';
import { pictureTypeOf } from '../lib/pictureType.ts';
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
export default function useRedactFinish({ state, handleDownloadPdf, buildForDrive, outputFileName, repeats, setAnnouncement }: {
  state: RedactState;
  outputFileName: string;
  handleDownloadPdf: () => void;
  repeats: RedactDetails['repeats'];
  setAnnouncement: (message: string) => void;
  buildForDrive: () => Promise<{ blob: Blob; fileName: string } | null>;
}) {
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
  };

  const finishStrip = useFinishStrip(finishPhase, exportedForHandoff);
  const { showStrip, downloadConfirmed, closeStrip } = finishStrip;
  useTellRepeats({ repeats, announcement: state.view.announcement, setAnnouncement, openStrip: finishStrip.openStrip });
  const handleToolbarDownload = () => {
    finishStrip.startToolbarSave();
    handleDownloadPdf();
  };
  // SEO-46's ask is mounted once by the island: in the strip while it is open, else last in the
  // bottom row. Two mounted copies would race for the one device-wide ask.
  const downloaded = useDownloaded();
  const drive = useSaveToDrive({ tool: 'redact', build: buildForDrive, generation: state.edits.documentRevision, ready: elements.length > 0 && finishPhase !== 'exporting' && finishPhase !== 'checking' && finishPhase !== 'held' });

  return { drive, finishFacts, showStrip, downloadConfirmed, closeStrip, followFix: finishStrip.followFix, handleToolbarDownload, downloaded };
}

export type RedactFinishState = ReturnType<typeof useRedactFinish>;
