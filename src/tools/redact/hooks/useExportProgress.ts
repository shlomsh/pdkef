import { useEffect, useState } from 'preact/hooks';
import type { ExportProgress } from '../lib/exportProgress.ts';

/** PDK-171: the live export fraction, re-rendering only the caller, never the island. */
export default function useExportProgress(progress: ExportProgress): number {
  const [fraction, setFraction] = useState(progress.get());
  useEffect(() => {
    // Read again: a change between render and subscribe would otherwise be missed.
    setFraction(progress.get());
    return progress.subscribe(() => setFraction(progress.get()));
  }, [progress]);
  return fraction;
}
