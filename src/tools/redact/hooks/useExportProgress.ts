import { useEffect, useState } from 'preact/hooks';
import type { ExportProgress, SaveProgressNow } from '../lib/exportProgress.ts';

/**
 * How often a running save is drawn. The bar floats on frosted glass, so each drawing of it draws the page behind it
 * again: on one slow core, drawing every step cost more than making the file (PDK-249).
 * @testSeam
 */
export const SHOW_EVERY_MS = 250;

/** PDK-171: where the running save is, re-rendering only the caller, never the island. */
export default function useExportProgress(progress: ExportProgress): SaveProgressNow {
  const [now, setNow] = useState(progress.get());
  useEffect(() => {
    let next: ReturnType<typeof setTimeout> | undefined;
    const show = () => { next = undefined; setNow(progress.get()); };
    // Read again: a change between render and subscribe would otherwise be missed.
    show();
    const stop = progress.subscribe(() => { next ??= setTimeout(show, SHOW_EVERY_MS); });
    return () => { stop(); clearTimeout(next); };
  }, [progress]);
  return now;
}
