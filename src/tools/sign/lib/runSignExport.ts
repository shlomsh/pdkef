import type { EditorElement } from '#editor/model/editorModel.ts';
import type { PageTurns } from '#editor/geometry/pageTurn.ts';
import type { SignMessages } from '#editor/registry/messages.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { isEncryptedPdfError } from '#lib/pdf/encryptedPdfError.ts';
import { isPdfLibParseError } from '#lib/pdf/pdfErrors.ts';
import { documentFailed, known } from '#lib/telemetry/failed.ts';
import { placeOf } from '#editor/export/exportPlace.ts';
import type { Facts } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { isOutOfMemory, outOfMemoryLine, type OutOfMemoryWords } from '#lib/telemetry/outOfMemory.ts';
import { englishShellMessages } from '#shell/shellMessages.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import {
  beaconMaintenanceTransport,
  reportMaintenanceEvent,
  signExportFailed,
  signExportSucceeded,
} from '#lib/telemetry/maintenanceTelemetry.ts';
import { reportToolLifecycleEvent } from '#lib/telemetry/productAnalytics.ts';
import type { LatestRun } from '#lib/hooks/useLatestRun.ts';
import { describeUnrepresentableText } from '../components/textMessages.ts';
import type { SignLifecycleAction } from '../state/signState.ts';

// Recoverable export failures keep the editor open. Name unsupported text
// precisely; other failures explain that the user can retry without losing
// their edits. Document-load errors use the workspace's separate default copy.
// Something inside the file stopped the export, so every try ends the same way (PDK-297).
const FILE_FAILURES = new Set(['FormFlattenError', 'UnexpectedObjectTypeError', 'MissingPDFHeaderError', 'PdfParseFailed', 'PdfPageListLost']);
const isFileFailure = (err: unknown) => err instanceof Error && (FILE_FAILURES.has(err.name) || isPdfLibParseError(err));

/** @testSeam */
export function describeSignFailure(err: unknown, t: SignMessages, bytes = 0, outOfMemory = englishShellMessages.outOfMemory): string {
  if (err instanceof Error && err.name === 'UnrepresentableTextError') {
    // Worded by src/tools/sign/components/textMessages.ts, the same UI message module the
    // while-typing warning
    // reads from, so the heads-up and the refusal can never name different
    // characters or point at different pages.
    const coverageError = err as Error & { characters: string[]; pageNumbers?: number[] };
    return describeUnrepresentableText(coverageError.characters, coverageError.pageNumbers ?? [], { saving: true }, t);
  }
  if (err instanceof Error && err.name === 'FontUnavailableError') {
    const family = (err as Error & { family?: string }).family;
    return family && family !== 'Arimo'
      ? formatMessage(t.fontNotReadyTemplate, { family })
      : t.defaultFontUnavailable;
  }
  if (isOutOfMemory(err)) return outOfMemoryLine(outOfMemory, bytes);
  return isFileFailure(err) ? t.exportFileFailure : t.exportGenericFailure;
}

/** @testSeam */
export interface RunSignExportDeps {
  file: File;
  /** The name the signed copy is saved under (the typed name, else `signed_<source>`). */
  outputName: string;
  /** DEBT-51: the bytes read at load time, so a file moved on disk after picking cannot fail the export. */
  fileBytes: ArrayBuffer | null;
  /** A picture-only rebuild of the file, when pdf-lib cannot read it: what is signed instead of `fileBytes`. A rejection is an export failure. */
  exportBytes?: (bytes: ArrayBuffer) => Promise<ArrayBuffer | null>;
  elements: EditorElement[];
  /** The document's page count, for a failure's report. */
  pages?: number;
  /** Extra clockwise quarter turns per page index (SIGN-43); defaults to none. */
  pageTurns?: PageTurns;
  exportRun: LatestRun;
  /** Whether the export `exportRun` tracks is a background speculative one (see useExportRun). */
  activeExportSpeculativeRef: { current: boolean };
  lifecycleDispatch: (action: SignLifecycleAction) => void;
  messages: SignMessages;
  /** PDK-163: the shell's line for a save that ran out of memory. */
  outOfMemory?: OutOfMemoryWords;
  /** Kept up to date with where the run is and how far, for a stall report. */
  whereRef?: { current: Facts };
}

/**
 * Signs the PDF and hands the result to `onSigned`, which decides what to do
 * with it (share vs. plain download). Status/progress/error handling lives here
 * once so the export actions can't drift on how a failure recovers.
 *
 * `speculative` (MOBI-07) drives a background pre-generation run: it must
 * never surface as the "signing" UI, never emit signExportSucceeded/
 * signExportFailed maintenance telemetry (SIGN-13's export-duration signal
 * is a real-export-only measurement), and a failure stays silent since the
 * user never asked for this run - they'll get the honest error if they
 * later tap an export button themselves.
 */
export async function runSignExport(
  deps: RunSignExportDeps,
  onSigned: (signedBlob: Blob, filename: string) => void,
  { speculative = false }: { speculative?: boolean } = {},
): Promise<void> {
  const { file, outputName, elements, pageTurns = {}, exportRun, activeExportSpeculativeRef, lifecycleDispatch, messages: t } = deps;
  const sourceBytes = deps.fileBytes ?? file;
  const ticket = exportRun.begin();
  activeExportSpeculativeRef.current = speculative;
  if (!speculative) {
    lifecycleDispatch({ type: 'EXPORT_STARTED', announcement: t.writingSignaturesIntoPdf });
    reportToolLifecycleEvent('tool_operation_started', 'sign');
    recordAction('export');
  }
  const exportStartedAt = performance.now();
  const whereRef = deps.whereRef ?? { current: {} };
  let progressPct = 0;
  const where = (place: Facts) => { whereRef.current = { ...place, progress_pct: progressPct }; };
  where({ stage: 'load_code' });
  // beaconMaintenanceTransport sends only in production builds (the gate is in sendBeacon).
  const telemetryTransport = beaconMaintenanceTransport;

  try {
    const { signPdf } = await import('./sign.js');
    where({ stage: 'picture_copy' });
    const source = (deps.fileBytes ? await deps.exportBytes?.(deps.fileBytes) : null) ?? sourceBytes;
    const signedBlob = await signPdf(source, elements, (p: number) => {
      progressPct = Math.round(p * 100);
      whereRef.current = { ...whereRef.current, progress_pct: progressPct };
      if (!speculative && ticket.isCurrent()) lifecycleDispatch({ type: 'EXPORT_PROGRESSED', progress: p });
    }, { pageTurns, onStage: where });
    if (!ticket.isCurrent()) return;
    ticket.settle();
    if (!speculative) {
      reportMaintenanceEvent(signExportSucceeded(performance.now() - exportStartedAt), telemetryTransport);
      reportToolLifecycleEvent('tool_result_ready', 'sign');
    }
    onSigned(signedBlob, outputName);
  } catch (err) {
    if (!ticket.isCurrent()) return;
    ticket.settle();
    if (speculative) {
      console.error(err);
      return;
    }
    const bytes = deps.fileBytes?.byteLength ?? file.size;
    reportError('sign_export', documentFailed('SignExport', err, {
      bytes, pages: known(deps.pages), marks: elements.length, ...whereRef.current, ...placeOf(err),
    }), 'export');
    reportMaintenanceEvent(signExportFailed(performance.now() - exportStartedAt, err), telemetryTransport);
    reportToolLifecycleEvent('tool_operation_failed', 'sign');
    console.error(err);
    // ENC-07: the load gate should have caught a protected file, so this is reported above (a gate
    // miss), but the person gets the way on rather than a retry that can never work.
    if (isEncryptedPdfError(err)) {
      lifecycleDispatch({ type: 'EXPORT_NEEDS_UNLOCK', announcement: t.protectedOwnerOnlyTitle });
      return;
    }
    const detail = describeSignFailure(err, t, file?.size, deps.outOfMemory);
    lifecycleDispatch({ type: 'EXPORT_FAILED', detail, announcement: `${t.signingStoppedLabel} ${detail}` });
  }
}
