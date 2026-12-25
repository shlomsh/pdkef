import { reportError, type ReportArea } from '../telemetry/errorReport.ts';
import type { Reportable } from '../telemetry/diagnosedError.ts';

/**
 * The `facts` and `onBuildError` a tool hands usePreparedOutput when a failed build is only reported (PDK-168): the
 * report carries the input's size, page or file count and how far the build got, under the tool's own step.
 */
export function buildFailureReport(area: ReportArea, step: string, facts: () => { bytes: number; pages?: number; files?: number }, job = 'PdfExport') {
  return { facts, job, onBuildError: (_error: unknown, reportable: Reportable) => reportError(area, reportable, step) };
}
