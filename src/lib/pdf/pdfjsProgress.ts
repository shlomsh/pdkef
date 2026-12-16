import type { Facts } from '../telemetry/diagnosedError.ts';

type Progress = { loaded: number; total: number };

/**
 * The `progress` option of `withDeadline` for a pdf.js loading task: each progress call restarts the time limit
 * and carries how far loading got as a percentage (never the exact size), so a timeout says whether it stalled at the start or near the end. Chains any
 * handler already on the task.
 */
// pdf.js types `onProgress` as a bare Function, so the task's own handler is only called when it is one.
export function pdfjsProgress(task: { onProgress?: unknown }) {
  return (restart: (facts?: Facts) => void): void => {
    const earlier = task.onProgress;
    task.onProgress = (progress?: Progress) => {
      if (typeof earlier === 'function') earlier(progress);
      restart(progress && progress.total > 0 ? { loaded_pct: Math.round((progress.loaded / progress.total) * 100) } : {});
    };
  };
}
