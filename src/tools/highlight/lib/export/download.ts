import type { EditorElement } from '#editor/model/editorModel.ts';
import type { PageTurns } from '#editor/geometry/pageTurn.ts';
import type { LatestRun } from '#lib/hooks/useLatestRun.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { reportToolLifecycleEvent } from '#lib/telemetry/productAnalytics.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed, known } from '#lib/telemetry/failed.ts';
import type { Saving } from '#lib/output/homeScreenSave.ts';
import type { ExportTrace } from './exportTrace.ts';

export interface BuildInput {
  /** The final saved name (prefix, the person's own or the source's name, extension). */
  outputName: string | undefined;
  bytes: () => ArrayBuffer | null | undefined;
  /** The document's page count, for a failure's report. */
  pages?: number;
  elements: EditorElement[];
  pageTurns: PageTurns;
  /** Filled as the export goes, so a stall or a failure says where it was. */
  trace?: ExportTrace;
  /** Told what stopped the export, before it answers null. */
  onError?(error: unknown): void;
}

/**
 * The export step Download and Save to Drive share: the bytes the session holds (the file with its old
 * highlights already read out of it), turned as the person turned the pages, with the marks written on top.
 */
export function buildHandler({ outputName, bytes, pages, elements, pageTurns, trace: shared, onError }: BuildInput) {
  return async (): Promise<{ blob: Blob; fileName: string } | null> => {
    const source = bytes();
    if (!outputName || !source) return null;
    reportToolLifecycleEvent('tool_operation_started', 'highlight-pdf');
    const trace: ExportTrace = shared ?? { stage: 'load_code' };
    Object.assign(trace, { stage: 'load_code', kind: undefined, page: undefined, progress_pct: undefined });
    try {
      // pdf-lib is 628 KiB and nothing needs it until a download (test:lazy-modules).
      const { exportHighlighted } = await import('./highlightedPdf.ts');
      const out = await exportHighlighted(source, elements, pageTurns, trace);
      return { blob: new Blob([out as BlobPart], { type: 'application/pdf' }), fileName: outputName };
    } catch (err) {
      // cleanFacts drops the ones still undefined.
      reportError('pdf_tool_run', documentFailed('HighlightExport', err, { bytes: source.byteLength, pages: known(pages), marks: elements.length, ...(trace as object) }), 'export_highlighted');
      reportToolLifecycleEvent('tool_operation_failed', 'highlight-pdf');
      onError?.(err);
      return null;
    }
  };
}

/** Download: the built file, saved to the device. A tap while an earlier one is still being made takes its place (`latest`). */
export function downloadHandler({ save, latest, onFailed, ...input }: BuildInput & { save(blob: Blob, name: string): Saving; latest?: LatestRun; onFailed?(error?: unknown): void }) {
  let error: unknown;
  const build = buildHandler({ ...input, onError: (err) => { error = err; } });
  /** The saved file name, or null when nothing was saved. */
  return async (): Promise<string | null> => {
    const ticket = latest?.begin();
    const built = await build();
    if (ticket?.isCurrent() === false) return null;
    if (!built) { onFailed?.(error); return null; }
    const declined = (await save(built.blob, built.fileName)) === false; // the save sheet was closed
    if (!declined) recordAction('download');
    reportToolLifecycleEvent('tool_result_ready', 'highlight-pdf');
    return declined ? null : built.fileName;
  };
}

/** Share: the built file, kept ready for the share sheet (`prepare` says whether the browser can share it). */
export function shareHandler({ prepare, ...input }: BuildInput & { prepare(blob: Blob, name: string): boolean }) {
  const build = buildHandler(input);
  return async (): Promise<boolean> => {
    const built = await build();
    if (!built || !prepare(built.blob, built.fileName)) return false;
    reportToolLifecycleEvent('tool_result_ready', 'highlight-pdf');
    return true;
  };
}
