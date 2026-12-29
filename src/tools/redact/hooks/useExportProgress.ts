import { useEffect, useState } from 'preact/hooks';
import type { ExportProgress, SaveProgressNow } from '../lib/exportProgress.ts';

/** PDK-171: where the running save is, re-rendering only the caller, never the island. */
export default function useExportProgress(progress: ExportProgress): SaveProgressNow {
  const [now, setNow] = useState(progress.get());
  useEffect(() => {
    // Read again: a change between render and subscribe would otherwise be missed.
    setNow(progress.get());
    return progress.subscribe(() => setNow(progress.get()));
  }, [progress]);
  return now;
}
