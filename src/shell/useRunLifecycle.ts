import { useEffect, useRef } from 'preact/hooks';
import { reportToolLifecycleEvent, type AnalyticsTool } from '#lib/telemetry/productAnalytics.ts';
import { reportSavedFileChecks } from '#lib/telemetry/swFileCheckReport.ts';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { useStallWatch } from '#lib/hooks/useStallWatch.ts';

/** A run still processing after a minute. */
class ToolRunStalled extends DocumentError {
  declare readonly limitMs: number;

  constructor({ limitMs }: { limitMs: number }) {
    super('ToolRunStalled', 'a tool run is taking longer than expected', {}, { limitMs });
  }
}

const isRunning = (status: string | undefined) => status === 'processing' || status === 'converting';

/**
 * Reports a tool's coarse run status as lifecycle events: started, ready, failed. Only the status and the
 * tool id are read, never its file, options, error or draft (see ANALYTICS.md). A run still in
 * processing/converting after a minute is reported once as a stall (PDK-146).
 *
 * 'done' is a result only when it ends a run. After a Download the tap stays 'done', so a failed rebuild that
 * is built again reads error, then 'done' with nothing delivered (PDK-232).
 */
export function useRunLifecycle(analyticsTool: AnalyticsTool | undefined, analyticsStatus: string | undefined): void {
  const previousStatusRef = useRef<string | undefined>(undefined);
  const stall = useStallWatch('pdf_tool_run', 'stall_run', () => new ToolRunStalled({ limitMs: 60_000 }));
  useEffect(() => {
    void reportSavedFileChecks(); // reason: evidence only, it catches its own errors and never rejects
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
