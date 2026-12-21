import { reportError, type ErrorArea } from '../telemetry/errorReport.ts';

/**
 * The `facts` and `onBuildError` a tool hands usePreparedOutput when a failed build is only reported (PDK-168): the
 * report carries the input's size, page or file count and how far the build got, under the tool's own step.
 */
export function buildFailureReport(area: ErrorArea, step: string, facts: () => { bytes: number; pages?: number; files?: number }) {
  return { facts, onBuildError: (_error: unknown, reportable: unknown) => reportError(area, reportable, step) };
}
