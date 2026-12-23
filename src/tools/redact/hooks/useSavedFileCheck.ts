import { useEffect, useRef, useState } from 'preact/hooks';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { checkSavedFile } from '../lib/check/checkSavedFile.ts';
import type { CheckOutcome } from '../lib/check/runCheck.ts';
import type { CheckGate, CheckRun } from '../lib/checkGate.ts';
import { detailsToClean } from '../lib/cleanDetails.ts';
import { holdReasons, repeatsInSight } from '../lib/checkHold.ts';
import { exportFault } from '../lib/exportWentWrong.ts';
import type { CheckBox, CheckTerm, TermResult } from '../lib/check/types.ts';
import { termFinder } from '../lib/find/finders.ts';
import type { MeasureText } from '../lib/find/matchBoxes.ts';
import { dropCause, reportError } from '#lib/telemetry/errorReport.ts';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';

/** A detail marked for removal was still in the saved file. */
class RedactTraceSurvivedExport extends DocumentError {
  constructor({ labels, traces, picturePages, heldBytes, savedBytes, boxes }: { labels: number; traces: number; picturePages: number; heldBytes: number; savedBytes: number; boxes: number }) {
    super('RedactTraceSurvivedExport', 'trace survived export', { labels, traces, picture_pages: picturePages, held_bytes: heldBytes, saved_bytes: savedBytes, same_size: heldBytes === savedBytes, boxes });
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
  | { status: 'done'; outcome: CheckOutcome; typed: TermResult[] };

/**
 * RED-17: checks each saved export on its own and drops the result the moment the export goes stale (`saved`
 * becomes null). PDK-179: the check runs when the export asks for it through `gate`, before the copy leaves the
 * page, and its verdict says whether the copy may go. A term the person types is checked against the same reading,
 * without reading again.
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
}: {
  /** PDK-179: where the export asks for the check. */
  gate: CheckGate;
  pdfDocument: PDFDocumentProxy | null;
  /** RED-59: the bytes read when the file opened, to compare its traces. Held, never re-read from the File. */
  originalBytes: ArrayBuffer | null;
  /** The export the panel shows; when it goes (an edit, another file), so does the result. */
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
}) {
  const t = useRedactMessages();
  const [state, setState] = useState<SavedFileCheckState>({ status: 'idle' });
  const [detailsSurvived, setDetailsSurvived] = useState<string[]>([]);
  // The check reads what the export was made from when it is asked; any edit discards the export (and its run) first.
  const latest = useRef({ pdfDocument, heldBytes, boxes, deletedWords, picturePages, measure, announce, detailEdits, detailRows, t });
  latest.current = { pdfDocument, heldBytes, boxes, deletedWords, picturePages, measure, announce, detailEdits, detailRows, t };
  // Each check's ticket: a newer check, or the export going stale, makes an older one's result unwanted.
  const runRef = useRef(0);
  // The copy the latest check read, and the last copy the panel was for.
  const checkedRef = useRef<Blob | null>(null);
  const shownRef = useRef<Blob | null>(null);

  useEffect(() => {
    if (saved) { shownRef.current = saved; return; }
    // Only the check of the copy that went stale goes with it: Remove it saves again in the same render that drops
    // the old copy, and its check has already started.
    if (checkedRef.current !== null && checkedRef.current !== shownRef.current) return;
    runRef.current += 1;
    setState({ status: 'idle' });
    setDetailsSurvived([]);
  }, [saved]);

  useEffect(() => {
    const check: CheckRun = async (blob, onProgress) => {
      const { pdfDocument, heldBytes, boxes, deletedWords, picturePages, measure } = latest.current;
      if (!pdfDocument || !heldBytes) return 'unchecked';
      const mine = ++runRef.current;
      checkedRef.current = blob;
      const current = () => runRef.current === mine;
      setState({ status: 'checking' });
      setDetailsSurvived([]);
      let savedBytes: Uint8Array;
      try {
        savedBytes = new Uint8Array(await blob.arrayBuffer());
      } catch (error) {
        // expected: NotReadableError on a Blob we hold is the environment, not our code. The check did not run, so
        // say nothing and let the copy go.
        if ((error as { name?: string } | null)?.name === 'NotReadableError') {
          if (current()) setState({ status: 'idle' });
          return 'unchecked';
        }
        reportError('redact', error, 'check_saved_file');
        console.error('Redact could not read the saved file', error);
        if (current()) setState({ status: 'failed' });
        return 'unchecked';
      }
      // A view, not a copy: the check only reads it.
      const originalBytes = new Uint8Array(heldBytes);
      try {
        const { runSavedFileCheck } = await import('../lib/check/runCheck.ts');
        const outcome = await runSavedFileCheck({ originalDoc: pdfDocument, savedBytes, originalBytes, boxes, extraTerms: deletedWords, picturePages, measure, onProgress });
        if (!current()) return 'unchecked';
        setState({ status: 'done', outcome, typed: [] });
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
          reportError('redact', new RedactTraceSurvivedExport({ labels: labels.length, traces: survivedIds.length, picturePages: picturePages.length, heldBytes: heldBytes.byteLength, savedBytes: savedBytes.byteLength, boxes: boxes.length }), 'export_trace_survived');
        } else if (changes) {
          announce?.(detailsChangedAnnouncement(changes, t));
        }
        const fault = exportFault(outcome, { heldBytes: heldBytes.byteLength, savedBytes: savedBytes.byteLength, picturePages: picturePages.length, detailsSurvived: labels.length });
        if (fault) reportError('redact', fault, 'export_went_wrong');
        const found = holdReasons(outcome, labels.length);
        if (found.length > 0) {
          const clean = detailsToClean(outcome, labels.length);
          return clean ? { found, clean } : { found };
        }
        return repeatsInSight(outcome, labels.length).length > 0 ? 'repeats' : 'clean';
      } catch (error) {
        reportError('redact', error, 'check_saved_file');
        console.error('Redact could not check the saved file', error);
        // A tab left open across a deploy asks for chunks the new deploy no longer serves; a reload fixes it.
        if (current()) setState({ status: dropCause(error) === 'module_load' ? 'updated' : 'failed' });
        return 'unchecked';
      }
    };
    gate.check = check;
    return () => { if (gate.check === check) gate.check = null; };
  }, [gate]);

  const search = (text: string) => {
    const label = text.trim();
    if (!label || state.status !== 'done') return;
    const term: CheckTerm = { label, source: 'typed', finder: termFinder(label) };
    const [result] = checkSavedFile({ ...state.outcome.context, terms: [term] });
    setState({ ...state, typed: [...state.typed.filter((entry) => entry.term.label !== label), result] });
  };

  return { state, search, detailsSurvived };
}
