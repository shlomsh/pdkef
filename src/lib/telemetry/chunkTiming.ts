// Which of our code files failed to load (PDK-158), read from the browser's resource timing, because the
// error's message often holds no URL. Only a bare file name leaves the device. Pure.
import { ourScriptName } from './chunkFileName.ts';

export type ChunkTiming = { name: string; responseStatus?: number; contentType?: string; decodedBodySize?: number };

const looksFailed = (e: ChunkTiming) =>
  (e.responseStatus ?? 0) >= 400 || (!!e.contentType && !/javascript|ecmascript/i.test(e.contentType)) || e.decodedBodySize === 0;

/**
 * The name of the chunk that failed: `fileName` when the error gave one, else the one of our script entries that looks failed.
 * Undefined when none or two or more look failed (the other could be an unrelated earlier failure). Entries outside `/_astro/`, `/site/` and `/shared/` are ignored.
 */
export function failedChunk(entries: readonly ChunkTiming[], fileName?: string): string | undefined {
  if (fileName) return fileName;
  let found: string | undefined;
  let matches = 0;
  for (const entry of entries) {
    const chunk = ourScriptName(entry.name);
    if (chunk && looksFailed(entry)) {
      found = chunk;
      matches++;
    }
  }
  return matches === 1 ? found : undefined;
}

/** The page's resource timing entries as `ChunkTiming`; empty when the browser has none. Never throws. */
export function readChunkTimings(): ChunkTiming[] {
  try {
    if (typeof performance === 'undefined' || !performance.getEntriesByType) return [];
    return (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).map((e) => ({
      name: e.name,
      responseStatus: e.responseStatus,
      contentType: (e as { contentType?: string }).contentType,
      decodedBodySize: e.decodedBodySize,
    }));
  } catch {
    // expected: resource timing is optional, a browser without it leaves the drop with the name the error gave
    return [];
  }
}
