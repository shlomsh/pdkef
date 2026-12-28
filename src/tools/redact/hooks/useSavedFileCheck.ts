import { useEffect, useRef, useState } from 'preact/hooks';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { CheckOutcome } from '../lib/check/runCheck.ts';
import type { CheckGate, CheckRun } from '../lib/checkGate.ts';
import { detailsToClean } from '../lib/cleanDetails.ts';
import { hasUndeleted, holdReasons, undecided, type Uncounted } from '../lib/checkHold.ts';
import { exportFault } from '../lib/exportWentWrong.ts';
import type { CheckBox, CheckTerm } from '../lib/check/types.ts';
import type { MeasureText } from '../lib/find/matchBoxes.ts';
import { dropCause, reportError } from '#lib/telemetry/errorReport.ts';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { documentFailed, known } from '#lib/telemetry/failed.ts';

/** A detail marked for removal was still in the saved file. */
class RedactTraceSurvivedExport extends DocumentError {
  constructor({ labels, traces, pages, picturePages, heldBytes, savedBytes, boxes }: { labels: number; traces: number; pages: number; picturePages: number; heldBytes: number; savedBytes: number; boxes: number }) {
    super('RedactTraceSurvivedExport', 'trace survived export', { bytes: savedBytes, pages, labels, traces, picture_pages: picturePages, held_bytes: heldBytes, saved_bytes: savedBytes, same_size: heldBytes === savedBytes, boxes });
  }
}

/** The check had nothing to read the copy against, so it left unchecked. */
class RedactCheckNoDocument extends DocumentError {
  constructor(facts: { bytes: number; pages: number | 'unknown'; has_document: boolean; has_bytes: boolean }) {
    super('RedactCheckNoDocument', 'a copy left unchecked: the open file was not there to check against', { stage: 'start', ...facts });
  }
}
import { changesSummary, survivedAlways, survivedDetails, survivorLabel } from '../lib/details/describeDetails.ts';
import type { DetailRow } from '../lib/details/describeDetails.ts';
import type { DetailEdits } from '../lib/detailEdits.js';
import { detailsChangedAnnouncement, detailsSurvivedAnnouncement } from '../lib/check/checkCopy.ts';

/** en-GB reads "7 Oct 09:14", the approved form for a plain English page. */
export function traceLocale(): string {
  const lang = document.documentElement.lang;
  return !lang || lang === 'en' ? 'en-GB' : lang;
}

export type SavedFileCheckState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'failed' }
  | { status: 'updated' }
  /** What the person has not decided on (`undecided`, checkHold.ts), in the copy the latest check read. */
  | { status: 'done'; outcome: CheckOutcome };

/**
 * RED-17: checks each saved export on its own and drops the result the moment the export goes stale (`saved`
 * becomes null). PDK-179: the check runs when the export asks for it through `gate`, before the copy leaves the
 * page, and its verdict says whether the copy may go.
 */
export default function useSavedFileCheck({
  gate,
  pdfDocument,
  originalBytes: heldBytes,
  saved,
  boxes,
  deletedWords,
  picturePages,
  measure,
  announce,
  detailEdits,
  detailRows,
  uncounted,
  skipped,
}: {
  /** PDK-179: where the export asks for the check. */
  gate: CheckGate;
  pdfDocument: PDFDocumentProxy | null;
  /** RED-59: the bytes read when the file opened, to compare its traces. Held, never re-read from the File. */
  originalBytes: ArrayBuffer | null;
  /** The export kept for the document as it is; when it goes (an edit, another file), so does the result. */
  saved: Blob | null;
  boxes: CheckBox[];
  /** Words the person deleted, checked alongside what the boxes cover. */
  deletedWords: CheckTerm[];
  picturePages: number[];
  measure?: MeasureText;
  /** Says the traces verdict once a check finishes. */
  announce?: (message: string) => void;
  /** RED-59: what the person edited; read back against the saved file. */
  detailEdits: DetailEdits;
  detailRows: DetailRow[];
  /** PDK-186: the places in plain sight the person was not asked about before the copy was made (usePlacesLeft.ts). */
  uncounted: Uncounted;
  /** The places left as they are, by id. */
  skipped: readonly string[];
}) {
  const t = useRedactMessages();
  const [state, setState] = useState<SavedFileCheckState>({ status: 'idle' });
  const [detailsSurvived, setDetailsSurvived] = useState<string[]>([]);
  // The check reads what the export was made from when it is asked; any edit discards the export (and its run) first.
  const latest = useRef({ pdfDocument, heldBytes, boxes, deletedWords, picturePages, measure, announce, detailEdits, detailRows, uncounted, skipped, t });
  latest.current = { pdfDocument, heldBytes, boxes, deletedWords, picturePages, measure, announce, detailEdits, detailRows, uncounted, skipped, t };
  // Each check's ticket: a newer check, or the export going stale, makes an older one's result unwanted.
  const runRef = useRef(0);
  // The copy the latest check read, and the last copy kept.
  const checkedRef = useRef<Blob | null>(null);
  const shownRef = useRef<Blob | null>(null);

  useEffect(() => {
    if (saved) { shownRef.current = saved; return; }
    // Only the check of the copy that went stale goes with it: Fix it saves again in the same render that drops
    // the old copy, and its check has already started.
    if (checkedRef.current !== null && checkedRef.current !== shownRef.current) return;
    runRef.current += 1;
    setState({ status: 'idle' });
    setDetailsSurvived([]);
  }, [saved]);

  useEffect(() => {
    const check: CheckRun = async (blob, onProgress, onPart) => {
      const { pdfDocument, heldBytes, boxes, deletedWords, picturePages, measure, uncounted, skipped } = latest.current;
      if (!pdfDocument || !heldBytes) {
        // A picture holds no PDF bytes and has no check to run.
        if (!blob.type.startsWith('image/')) reportError('redact', new RedactCheckNoDocument({ bytes: blob.size, pages: known(pdfDocument?.numPages), has_document: !!pdfDocument, has_bytes: !!heldBytes }), 'check_no_document');
        return 'unchecked';
      }
      const mine = ++runRef.current;
      checkedRef.current = blob;
      const current = () => runRef.current === mine;
      setState({ status: 'checking' });
      setDetailsSurvived([]);
      let savedBytes: Uint8Array;
      try {
        savedBytes = new Uint8Array(await blob.arrayBuffer());
      } catch (error) {
        reportError('redact', documentFailed('RedactCheckReadCopy', error, { bytes: blob.size, pages: pdfDocument.numPages, stage: 'read_copy' }), 'check_saved_file');
        // NotReadableError on a Blob we hold is the environment: the check did not run, so say nothing and let the copy go.
        const gone = (error as { name?: string } | null)?.name === 'NotReadableError';
        if (!gone) console.error('Redact could not read the saved file', error);
        if (current()) setState({ status: gone ? 'idle' : 'failed' });
        return gone ? 'unchecked' : { unchecked: 'failed' };
      }
      // A view, not a copy: the check only reads it.
      const originalBytes = new Uint8Array(heldBytes);
      let stage = 'load_code';
      try {
        const { runSavedFileCheck } = await import('../lib/check/runCheck.ts');
        stage = 'run';
        const outcome = await runSavedFileCheck({ originalDoc: pdfDocument, savedBytes, originalBytes, boxes, extraTerms: deletedWords, picturePages, measure, onProgress, onPart });
        if (!current()) return 'unchecked';
        stage = 'verdict';
        const asks = undecided(outcome, uncounted, skipped);
        setState({ status: 'done', outcome: asks });
        const { detailEdits, detailRows, announce, t } = latest.current;
        const survivedIds = survivedDetails(detailEdits, outcome.traces.saved);
        const labels = [
          ...survivedIds.map((id) => survivorLabel(id, detailRows, t)),
          ...survivedAlways(outcome.traces.saved, t),
        ];
        setDetailsSurvived(labels);
        const changes = changesSummary(detailRows, detailEdits, t);
        if (labels.length > 0) {
          announce?.(detailsSurvivedAnnouncement(labels.join(', '), t));
          reportError('redact', new RedactTraceSurvivedExport({ labels: labels.length, traces: survivedIds.length, pages: outcome.context.saved.pages.length, picturePages: picturePages.length, heldBytes: heldBytes.byteLength, savedBytes: savedBytes.byteLength, boxes: boxes.length }), 'export_trace_survived');
        } else if (changes) {
          announce?.(detailsChangedAnnouncement(changes, t));
        }
        const fault = exportFault(outcome, { heldBytes: heldBytes.byteLength, savedBytes: savedBytes.byteLength, picturePages: picturePages.length, detailsSurvived: labels.length });
        if (fault) reportError('redact', fault, 'export_went_wrong');
        const found = holdReasons(asks, labels.length);
        if (found.length > 0) {
          const clean = detailsToClean(asks, labels.length);
          if (clean) return { found, clean };
          return hasUndeleted(asks) ? { found, undeleted: true } : { found };
        }
        return outcome.unread ? { unread: outcome.unread } : 'clean';
      } catch (error) {
        // runCheck names its own failures and its stage wins; this covers loading it and reading its answer.
        reportError('redact', documentFailed('RedactCheck', error, { bytes: savedBytes.byteLength, pages: pdfDocument.numPages, stage, original_bytes: heldBytes.byteLength, boxes: boxes.length }), 'check_saved_file');
        console.error('Redact could not check the saved file', error);
        // A tab left open across a deploy asks for chunks the new deploy no longer serves; a reload fixes it.
        const notLoaded = [error, (error as Error | null)?.cause].some((e) => dropCause(e) === 'module_load');
        const unchecked = notLoaded ? 'updated' : 'failed';
        if (current()) setState({ status: unchecked });
        return { unchecked };
      }
    };
    gate.check = check;
    return () => { if (gate.check === check) gate.check = null; };
  }, [gate]);

  return { state, detailsSurvived };
}
