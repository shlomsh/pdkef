import { useEffect, useRef } from 'preact/hooks';
import { onAction } from '#lib/telemetry/actionTrail.ts';
import { reportToolLifecycleEvent, type AnalyticsTool } from '#lib/telemetry/productAnalytics.ts';
import { noteSuccess } from '#lib/telemetry/success.ts';
import { reportSavedFileChecks } from '#lib/telemetry/swFileCheckReport.ts';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { useStallWatch } from '#lib/hooks/useStallWatch.ts';

/** How big a run is, as far as its tool knows. */
export type RunSize = { bytes?: number; pages?: number; files?: number };

/** A run still processing after a minute. */
class ToolRunStalled extends DocumentError {
  declare readonly limitMs: number;

  constructor({ limitMs, size, tool, status }: { limitMs: number; size?: RunSize; tool: string; status: string }) {
    super('ToolRunStalled', 'a tool run is taking longer than expected', { bytes: 'unknown', pages: 'unknown', ...size, tool, status }, { limitMs });
  }
}

const isRunning = (status: string | undefined) => status === 'processing' || status === 'converting';

/**
 * Reports a tool's coarse run status as lifecycle events: started, ready, failed. Only the status and the
 * tool id are read, never its file, options, error or draft (see ANALYTICS.md). A run still in
 * processing/converting after a minute is reported once as a stall (PDK-146).
 *
 * It also remembers on the device that the person took a file (success.ts).
 *
 * 'done' is a result only when it ends a run. After a Download the tap stays 'done', so a failed rebuild that
 * is built again reads error, then 'done' with nothing delivered (PDK-232).
 */
export function useRunLifecycle(analyticsTool: AnalyticsTool | undefined, analyticsStatus: string | undefined, size?: RunSize): void {
  const previousStatusRef = useRef<string | undefined>(undefined);
  const runRef = useRef({ tool: '', status: '', size });
  runRef.current = { tool: analyticsTool ?? '', status: analyticsStatus ?? '', size };
  const stall = useStallWatch('pdf_tool_run', 'stall_run', () => {
    const { tool, status, size } = runRef.current;
    return new ToolRunStalled({ limitMs: 60_000, tool, status, size });
  });
  useEffect(() => {
    void reportSavedFileChecks(); // reason: evidence only, it catches its own errors and never rejects
    return onAction(noteSuccess);
  }, []);
  useEffect(() => {
    if (!analyticsTool || !analyticsStatus) return;
    const previous = previousStatusRef.current;
    if (analyticsStatus === previous) return;
    previousStatusRef.current = analyticsStatus;

    stall.disarm();
    if (isRunning(analyticsStatus)) {
      stall.arm();
      reportToolLifecycleEvent('tool_operation_started', analyticsTool);
    } else if (analyticsStatus === 'done') {
      if (isRunning(previous)) reportToolLifecycleEvent('tool_result_ready', analyticsTool);
    } else if (analyticsStatus === 'error') {
      reportToolLifecycleEvent('tool_operation_failed', analyticsTool);
    }
  }, [analyticsStatus, analyticsTool, stall]);
}
